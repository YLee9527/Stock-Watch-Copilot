use std::collections::BTreeMap;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::{analysis::InformationSentiment, storage::AppStorage};

#[derive(Deserialize, Serialize)]
pub(crate) struct CachedMark {
    label: InformationSentiment,
    reason: String,
}

pub(crate) fn initialize(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "CREATE TABLE IF NOT EXISTS company_information_marks (
            market TEXT NOT NULL,
            symbol TEXT NOT NULL,
            item_key TEXT NOT NULL,
            payload TEXT NOT NULL,
            PRIMARY KEY (market, symbol, item_key)
        );",
        )
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) fn sync_company_information_marks(
    storage: tauri::State<'_, AppStorage>,
    market: String,
    symbol: String,
    marks: BTreeMap<String, CachedMark>,
) -> Result<BTreeMap<String, CachedMark>, String> {
    storage.with_db(|db| sync(&mut db.connection, &market, &symbol, marks))
}

fn sync(
    connection: &mut Connection,
    market: &str,
    symbol: &str,
    marks: BTreeMap<String, CachedMark>,
) -> Result<BTreeMap<String, CachedMark>, String> {
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    {
        let mut insert = transaction
            .prepare(
                "INSERT INTO company_information_marks (market, symbol, item_key, payload)
             VALUES (?1, ?2, ?3, ?4) ON CONFLICT (market, symbol, item_key) DO NOTHING",
            )
            .map_err(|error| error.to_string())?;
        for (id, mark) in marks {
            let payload = serde_json::to_string(&mark).map_err(|error| error.to_string())?;
            insert
                .execute(params![market, symbol, id, payload])
                .map_err(|error| error.to_string())?;
        }
    }
    let saved = {
        let mut select = transaction.prepare(
            "SELECT item_key, payload FROM company_information_marks WHERE market = ?1 AND symbol = ?2",
        ).map_err(|error| error.to_string())?;
        let rows = select
            .query_map(params![market, symbol], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|error| error.to_string())?;
        rows.map(|row| {
            let (id, payload) = row.map_err(|error| error.to_string())?;
            let mark = serde_json::from_str(&payload).map_err(|error| error.to_string())?;
            Ok((id, mark))
        })
        .collect::<Result<BTreeMap<_, _>, String>>()?
    };
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(saved)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merges_marks_by_stock_and_reuses_the_first_saved_label() {
        let mut connection = Connection::open_in_memory().unwrap();
        initialize(&connection).unwrap();
        let marks = |json| serde_json::from_str::<BTreeMap<String, CachedMark>>(json).unwrap();
        sync(
            &mut connection,
            "SZ",
            "002463",
            marks(r#"{"a":{"label":"positive","reason":"first"}}"#),
        )
        .unwrap();
        let cached = sync(&mut connection, "SZ", "002463", marks(
            r#"{"a":{"label":"negative","reason":"duplicate"},"b":{"label":"neutral","reason":"second"}}"#,
        )).unwrap();
        assert_eq!(cached.len(), 2);
        assert_eq!(cached["a"].reason, "first");
        assert!(sync(&mut connection, "SH", "002463", BTreeMap::new())
            .unwrap()
            .is_empty());
        assert_eq!(
            sync(&mut connection, "SZ", "002463", BTreeMap::new()).unwrap()["b"].reason,
            "second"
        );
    }
}
