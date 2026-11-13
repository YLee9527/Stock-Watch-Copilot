use super::err;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Scope {
    #[serde(default)]
    pub plans: bool,
    #[serde(default)]
    pub position: bool,
    pub trades_from: Option<String>,
    pub trades_to: Option<String>,
}
impl Scope {
    pub fn private(&self) -> bool {
        self.plans || self.position || self.trades_from.is_some()
    }
    pub fn validate(&self, db: &Connection) -> Result<(), String> {
        match (&self.trades_from, &self.trades_to) {
            (None, None) => Ok(()),
            (Some(a), Some(b)) if a.len() == 10 && b.len() == 10 && a <= b => {
                let valid: bool = db
                    .query_row(
                        "SELECT coalesce(date(?1,'+0 days')=?1 AND date(?2,'+0 days')=?2,0)",
                        params![a, b],
                        |r| r.get(0),
                    )
                    .map_err(err)?;
                if valid {
                    Ok(())
                } else {
                    Err("Invalid trade dates".into())
                }
            }
            _ => Err("Select both transaction dates".into()),
        }
    }
}
pub fn snapshot(
    db: &Connection,
    instrument: &str,
    card: &str,
    scope: &Scope,
) -> Result<Value, String> {
    let parts: Vec<_> = instrument.split(':').collect();
    if parts.len() != 3 {
        return Err("Invalid security identity".into());
    }
    let quote=db.query_row("SELECT provider_id,price,change_percent,quote_updated_at,stale FROM quote_cache WHERE market=? AND symbol=? ORDER BY cached_at DESC LIMIT 1",params![parts[1],parts[2]],|r|Ok(json!({"source":r.get::<_,String>(0)?,"price":r.get::<_,Option<f64>>(1)?,"changePercent":r.get::<_,Option<f64>>(2)?,"asOf":r.get::<_,String>(3)?,"stale":r.get::<_,bool>(4)?}))).optional().map_err(err)?;
    let mut data = json!({"quote":quote});
    if scope.private() {
        let plans=db.query_row("SELECT planned_buy_price,planned_sell_price FROM stock_cards WHERE id=? AND market=? AND symbol=?",params![card,parts[1],parts[2]],|r|Ok(json!({"buy":r.get::<_,Option<f64>>(0)?,"sell":r.get::<_,Option<f64>>(1)?}))).optional().map_err(err)?;
        if let Some(plans) = plans {
            if scope.plans {
                data["plans"] = plans;
            }
            if scope.position {
                data["position"] =
                    serde_json::to_value(crate::trading::research_position(db, card)?)
                        .map_err(err)?;
            }
            if let (Some(from), Some(to)) = (&scope.trades_from, &scope.trades_to) {
                let mut stmt=db.prepare("SELECT side,quantity,unit_price,amount,executed_at FROM stock_trades WHERE stock_card_id=? AND date(executed_at,'+8 hours') BETWEEN ? AND ? ORDER BY executed_at,id LIMIT 501").map_err(err)?;
                let rows=stmt.query_map(params![card,from,to],|r|Ok(json!({"side":r.get::<_,String>(0)?,"quantity":r.get::<_,String>(1)?,"unitPrice":r.get::<_,String>(2)?,"amount":r.get::<_,String>(3)?,"time":r.get::<_,String>(4)?}))).map_err(err)?.collect::<Result<Vec<_>,_>>().map_err(err)?;
                data["tradesTruncated"] = json!(rows.len() > 500);
                data["trades"] = json!(rows.into_iter().take(500).collect::<Vec<_>>());
            }
        } else {
            data["privateDataUnavailable"] = json!(true);
        }
    }
    Ok(data)
}
