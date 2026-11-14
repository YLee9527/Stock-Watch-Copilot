use super::err;
use crate::storage::AppStorage;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, State};

pub const SCHEMA: &str = "CREATE TABLE IF NOT EXISTS removed_card_archives(
    id TEXT PRIMARY KEY, market TEXT NOT NULL,symbol TEXT NOT NULL,name TEXT NOT NULL,
    removed INTEGER NOT NULL, card_json TEXT NOT NULL,trades_json TEXT NOT NULL
);";

/// Called inside the same transaction as card removal. A failure prevents deletion.
pub(crate) fn preserve(db: &Connection, card: &str) -> Result<(), String> {
    db.execute_batch(SCHEMA).map_err(err)?;
    let record=db.query_row("SELECT market,symbol,name,json_object('plannedBuyPrice',planned_buy_price,'plannedSellPrice',planned_sell_price,'laneId',lane_id,'sortOrder',sort_order,'createdAt',created_at) FROM stock_cards WHERE id=?", [card],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?))).optional().map_err(err)?;
    if let Some((market, symbol, name, original)) = record {
        let trades:String=db.query_row("SELECT json_group_array(json_object('id',id,'side',side,'quantity',quantity,'unitPrice',unit_price,'amount',amount,'executedAt',executed_at,'note',note,'createdAt',created_at,'updatedAt',updated_at)) FROM stock_trades WHERE stock_card_id=?", [card],|r|r.get(0)).map_err(err)?;
        db.execute("INSERT INTO removed_card_archives VALUES(?1,?2,?3,?4,unixepoch(),?5,?6) ON CONFLICT(id) DO UPDATE SET removed=excluded.removed,card_json=excluded.card_json,trades_json=excluded.trades_json",params![card,market,symbol,name,original,trades]).map_err(err)?;
        db.execute(
            "UPDATE research_tasks SET cadence_hours=0,next_due=NULL,schedule_enabled=0,schedule_error='Stock card removed' WHERE card=?",
            [card],
        )
        .map_err(err)?;
        db.execute("UPDATE research_runs SET status='cancelled',error='Card removed' WHERE status IN ('queued','running') AND task_id IN(SELECT id FROM research_tasks WHERE card=?)",[card]).map_err(err)?;
    }
    Ok(())
}
#[tauri::command]
pub fn research_archives(
    storage: State<'_, AppStorage>,
    market: String,
    symbol: String,
) -> Result<Vec<Value>, String> {
    storage.with_db(|db|{
        let mut s=db.connection.prepare("SELECT id,name,removed,json_array_length(trades_json) FROM removed_card_archives WHERE market=? AND symbol=? ORDER BY removed DESC,id").map_err(err)?;
        let rows=s.query_map(params![market,symbol],|r|Ok(json!({"id":r.get::<_,String>(0)?,"name":r.get::<_,String>(1)?,"removed":r.get::<_,i64>(2)?,"trades":r.get::<_,i64>(3)?}))).map_err(err)?;
        rows.collect::<Result<Vec<_>,_>>().map_err(err)
    })
}
#[tauri::command]
pub fn research_restore_archive(
    app: AppHandle,
    storage: State<'_, AppStorage>,
    archive: String,
    card: String,
) -> Result<(), String> {
    restore(storage.inner(), &archive, &card)?;
    let _ = app.emit("stock-trades-updated", json!({"stockCardId":card}));
    Ok(())
}

fn restore(storage: &AppStorage, archive: &str, card: &str) -> Result<(), String> {
    storage.with_db(|db| restore_connection(&mut db.connection, archive, card))
}
fn restore_connection(db: &mut Connection, archive: &str, card: &str) -> Result<(), String> {
    let tx = db.transaction().map_err(err)?;
    let matched:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM removed_card_archives a JOIN stock_cards c ON a.market=c.market AND a.symbol=c.symbol WHERE a.id=? AND c.id=?)",params![archive,card],|r|r.get(0)).map_err(err)?;
    if !matched {
        return Err("Archive does not match this card".into());
    }
    let occupied: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM stock_trades WHERE stock_card_id=?)",
            [&card],
            |r| r.get(0),
        )
        .map_err(err)?;
    if occupied {
        return Err("Card already has trades; automatic merging is not supported".into());
    }
    tx.execute("INSERT INTO stock_trades(id,stock_card_id,side,quantity,unit_price,amount,executed_at,note,created_at,updated_at) SELECT json_extract(j.value,'$.id'),?2,json_extract(j.value,'$.side'),json_extract(j.value,'$.quantity'),json_extract(j.value,'$.unitPrice'),json_extract(j.value,'$.amount'),json_extract(j.value,'$.executedAt'),json_extract(j.value,'$.note'),json_extract(j.value,'$.createdAt'),json_extract(j.value,'$.updatedAt') FROM removed_card_archives a,json_each(a.trades_json) j WHERE a.id=?1",params![archive,card]).map_err(err)?;
    tx.execute(
        "UPDATE research_tasks SET card=?2 WHERE card=?1",
        params![archive, card],
    )
    .map_err(err)?;
    tx.execute("DELETE FROM removed_card_archives WHERE id=?", [archive])
        .map_err(err)?;
    tx.commit().map_err(err)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn removed_trade_values_round_trip_and_restore_does_not_merge() {
        let mut db = Connection::open_in_memory().unwrap();
        db.execute_batch(SCHEMA).unwrap();
        db.execute_batch(include_str!("schema.sql")).unwrap();
        db.execute_batch("CREATE TABLE stock_cards(id TEXT PRIMARY KEY,market TEXT,symbol TEXT,name TEXT,planned_buy_price REAL,planned_sell_price REAL,lane_id TEXT,sort_order INTEGER,created_at TEXT);
          CREATE TABLE stock_trades(id TEXT PRIMARY KEY,stock_card_id TEXT,side TEXT,quantity TEXT,unit_price TEXT,amount TEXT,executed_at TEXT,note TEXT,created_at TEXT,updated_at TEXT);
          INSERT INTO stock_cards VALUES('old','SZ','002463','test',100,NULL,'lane',1,'date');
          INSERT INTO stock_trades VALUES('trade','old','buy','100','101.1234','10112.34','2026-11-12T00:00:00Z','note','date','date');").unwrap();
        {
            let tx = db.transaction().unwrap();
            preserve(&tx, "old").unwrap();
            tx.execute("DELETE FROM stock_trades", []).unwrap();
            tx.execute("DELETE FROM stock_cards", []).unwrap();
            tx.commit().unwrap();
        }
        db.execute(
            "INSERT INTO stock_cards VALUES('new','SZ','002463','test',NULL,NULL,'lane',1,'date')",
            [],
        )
        .unwrap();
        restore_connection(&mut db, "old", "new").unwrap();
        let values: (String, String, String) = db
            .query_row(
                "SELECT stock_card_id,unit_price,amount FROM stock_trades",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(values, ("new".into(), "101.1234".into(), "10112.34".into()));
        preserve(&db, "new").unwrap();
        assert!(restore_connection(&mut db, "new", "new").is_err());
        assert_eq!(
            db.query_row("SELECT count(*) FROM stock_trades", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            1
        );
    }
}
