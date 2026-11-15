use super::repository;
use crate::storage::{AppStorage, StockCardPayload, StorageDb};
use rusqlite::params;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExistingCard {
    pub card_id: String,
    pub lane_id: String,
    pub lane_name: String,
}
#[derive(Debug, Serialize)]
pub struct Lane {
    pub id: String,
    pub name: String,
}
#[derive(Debug, Serialize)]
pub struct Targets {
    pub lanes: Vec<Lane>,
    pub existing: Vec<ExistingCard>,
}
#[derive(Debug, Serialize)]
pub struct Added {
    pub created: bool,
    pub targets: Targets,
}

fn existing(db: &StorageDb, market: &str, symbol: &str) -> Result<Vec<ExistingCard>, String> {
    let mut query=db.connection.prepare("SELECT c.id,c.lane_id,l.name FROM stock_cards c JOIN stock_lanes l ON l.id=c.lane_id WHERE c.market=?1 AND c.symbol=?2 ORDER BY l.sort_order,c.sort_order,c.id").map_err(err)?;
    let rows = query
        .query_map(params![market, symbol], |r| {
            Ok(ExistingCard {
                card_id: r.get(0)?,
                lane_id: r.get(1)?,
                lane_name: r.get(2)?,
            })
        })
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    Ok(rows)
}
fn targets(db: &StorageDb, run_id: &str, instrument_id: &str) -> Result<Targets, String> {
    let run = repository::get(&db.connection, run_id)?;
    let candidate = run
        .result
        .candidates
        .iter()
        .find(|c| c.instrument_id == instrument_id)
        .ok_or("selection_candidate_not_found")?;
    if !(candidate.formal || candidate.preview_eligible) {
        return Err("selection_candidate_not_eligible".into());
    }
    let mut query = db
        .connection
        .prepare("SELECT id,name FROM stock_lanes ORDER BY sort_order,id")
        .map_err(err)?;
    let lanes = query
        .query_map([], |r| {
            Ok(Lane {
                id: r.get(0)?,
                name: r.get(1)?,
            })
        })
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    Ok(Targets {
        lanes,
        existing: existing(db, &candidate.market, &candidate.symbol)?,
    })
}

fn add(
    db: &mut StorageDb,
    run_id: &str,
    instrument_id: &str,
    lane_id: &str,
) -> Result<(Added, Option<StockCardPayload>), String> {
    let found = targets(db, run_id, instrument_id)?;
    // The AppStorage mutex serializes lookup and insertion with every other app mutation.
    // Existing cards are returned unchanged, including legacy cards without instrument_id.
    if !found.existing.is_empty() {
        return Ok((
            Added {
                created: false,
                targets: found,
            },
            None,
        ));
    }
    if !found.lanes.iter().any(|lane| lane.id == lane_id) {
        return Err("lane_not_found".into());
    }
    let run = repository::get(&db.connection, run_id)?;
    let row = run
        .input
        .rows
        .iter()
        .find(|r| r.quote.instrument_id == instrument_id)
        .ok_or("selection_candidate_not_found")?;
    // A restored frozen run may outlive the disposable market-universe database.
    db.connection.execute("INSERT INTO market_instruments(instrument_id,market,symbol,name,security_type,listing_status,first_seen_at,last_seen_at)
        VALUES(?1,?2,?3,?4,'equity','unknown',?5,?5) ON CONFLICT(instrument_id) DO NOTHING",
        params![instrument_id,row.quote.market,row.quote.symbol,row.quote.name,run.created_at_ms.to_string()]).map_err(err)?;
    let card = db.add_market_stock_to_lane(lane_id, instrument_id)?;
    let result = Added {
        created: true,
        targets: targets(db, run_id, instrument_id)?,
    };
    Ok((result, Some(card)))
}

#[tauri::command]
pub fn selection_board_targets(
    storage: State<'_, AppStorage>,
    run_id: String,
    instrument_id: String,
) -> Result<Targets, String> {
    storage.with_db(|db| targets(db, &run_id, &instrument_id))
}
#[tauri::command]
pub fn selection_add_to_board(
    app: AppHandle,
    storage: State<'_, AppStorage>,
    run_id: String,
    instrument_id: String,
    lane_id: String,
) -> Result<Added, String> {
    let (result, card) = storage.with_db(|db| add(db, &run_id, &instrument_id, &lane_id))?;
    if let Some(card) = card {
        app.emit("stock-card-created", &card).map_err(err)?;
    }
    Ok(result)
}
#[tauri::command]
pub fn selection_locate_card(
    app: AppHandle,
    storage: State<'_, AppStorage>,
    card_id: String,
) -> Result<(), String> {
    let exists = storage.with_db(|db| {
        db.connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM stock_cards WHERE id=?)",
                [&card_id],
                |r| r.get::<_, bool>(0),
            )
            .map_err(err)
    })?;
    if !exists {
        return Err("stock_card_not_found".into());
    }
    let window = app
        .get_webview_window("main")
        .ok_or("Main window unavailable")?;
    window.unminimize().map_err(err)?;
    window.show().map_err(err)?;
    window.set_focus().map_err(err)?;
    window.emit("selection-locate-card", &card_id).map_err(err)
}
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn duplicate_lookup_is_global_and_preserves_private_card_fields() {
        let path = std::env::temp_dir().join(format!(
            "selection-board-{}.sqlite",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let mut db = StorageDb::open(&path).unwrap();
        for lane in ["first", "second"] {
            db.connection.execute("INSERT INTO stock_lanes(id,name,sort_order,created_at,updated_at,row_version) VALUES(?1,?1,0,'1','1',1)",[lane]).unwrap();
        }
        let (input, request) = super::super::engine::tests::fixture();
        let run = repository::save(&mut db.connection, "board-test", input, request).unwrap();
        let (_, card) = add(&mut db, &run.id, "CN:SH:600000", "first").unwrap();
        let card = card.unwrap();
        db.connection.execute("UPDATE stock_cards SET planned_buy_price=9,planned_sell_price=15,pinned=1,instrument_id=NULL WHERE id=?",[&card.id]).unwrap();
        let (result, new_card) = add(&mut db, &run.id, "CN:SH:600000", "second").unwrap();
        assert!(!result.created);
        assert!(new_card.is_none());
        assert_eq!(result.targets.existing[0].card_id, card.id);
        let fields: (f64, f64, bool) = db
            .connection
            .query_row(
                "SELECT planned_buy_price,planned_sell_price,pinned FROM stock_cards WHERE id=?",
                [&card.id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(fields, (9., 15., true));
        // The existing manual cross-lane API remains available.
        db.add_market_stock_to_lane("second", "CN:SH:600000")
            .unwrap();
        assert_eq!(
            targets(&db, &run.id, "CN:SH:600000")
                .unwrap()
                .existing
                .len(),
            2
        );
        drop(db);
        let _ = std::fs::remove_file(path);
    }
}
