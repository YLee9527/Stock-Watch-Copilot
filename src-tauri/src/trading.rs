use std::{collections::HashSet, str::FromStr, sync::Mutex};

use rusqlite::{params, Connection, OptionalExtension};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use crate::storage::{AppStorage, QuoteCachePayload, StockCardPayload, StorageDb};

const TRADES_UPDATED_EVENT: &str = "stock-trades-updated";
const TRADING_CLOSE_REQUESTED_EVENT: &str = "stock-trading-close-requested";

#[derive(Default)]
pub struct TradingWindowState {
    dirty_window_labels: Mutex<HashSet<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockTradePayload {
    pub id: String,
    pub stock_card_id: String,
    pub side: String,
    pub quantity: String,
    pub unit_price: String,
    pub amount: String,
    pub executed_at: String,
    pub note: String,
    pub realized_profit: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockTradeMutationPayload {
    pub id: String,
    pub stock_card_id: String,
    pub side: String,
    pub quantity: String,
    pub unit_price: String,
    pub amount: String,
    pub executed_at: String,
    pub note: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StockPositionSummaryPayload {
    pub stock_card_id: String,
    pub has_transactions: bool,
    pub is_closed: bool,
    pub position_quantity: String,
    pub remaining_cost: String,
    pub average_cost: Option<String>,
    pub realized_profit: String,
    pub total_buy_amount: String,
    pub total_sell_amount: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StockTradingContextPayload {
    pub card: StockCardPayload,
    pub quote: Option<QuoteCachePayload>,
    pub trades: Vec<StockTradePayload>,
    pub summary: StockPositionSummaryPayload,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct StockTradesUpdatedPayload {
    stock_card_id: String,
}

#[derive(Debug, Clone)]
struct RawTrade {
    id: String,
    stock_card_id: String,
    side: String,
    quantity: String,
    unit_price: String,
    amount: String,
    executed_at: String,
    note: String,
    created_at: String,
    updated_at: String,
}

#[derive(Debug)]
struct CalculatedLedger {
    trades: Vec<StockTradePayload>,
    summary: StockPositionSummaryPayload,
}

#[tauri::command]
pub fn open_stock_trading_window(app: AppHandle, stock_card_id: String) -> Result<(), String> {
    let label = trading_window_label(&stock_card_id);
    if let Some(window) = app.get_webview_window(&label) {
        window
            .unminimize()
            .map_err(|error| format!("failed to unminimize trading window: {error}"))?;
        window
            .show()
            .map_err(|error| format!("failed to show trading window: {error}"))?;
        window
            .set_focus()
            .map_err(|error| format!("failed to focus trading window: {error}"))?;
        return Ok(());
    }

    if !stock_card_id
        .chars()
        .all(|character| character.is_ascii_alphanumeric() || character == '-' || character == '_')
    {
        return Err("invalid stock card id".to_string());
    }

    set_window_dirty(&app, &label, false)?;

    WebviewWindowBuilder::new(
        &app,
        label,
        WebviewUrl::App(format!("index.html#/trading/{stock_card_id}").into()),
    )
    .title("交易与收益")
    .inner_size(1040.0, 760.0)
    .min_inner_size(820.0, 600.0)
    .decorations(true)
    .resizable(true)
    .build()
    .map_err(|error| format!("failed to create trading window: {error}"))?;

    Ok(())
}

#[tauri::command]
pub fn set_stock_trading_window_dirty(
    app: AppHandle,
    stock_card_id: String,
    dirty: bool,
) -> Result<(), String> {
    set_window_dirty(&app, &trading_window_label(&stock_card_id), dirty)
}

#[tauri::command]
pub fn force_close_stock_trading_window(
    app: AppHandle,
    stock_card_id: String,
) -> Result<(), String> {
    let label = trading_window_label(&stock_card_id);
    set_window_dirty(&app, &label, false)?;
    if let Some(window) = app.get_webview_window(&label) {
        window
            .destroy()
            .map_err(|error| format!("failed to close trading window: {error}"))?;
    }
    Ok(())
}

pub fn close_requested(app: &AppHandle, event: &WindowEvent, label: &str) {
    if !label.starts_with("trading-") {
        return;
    }

    if let WindowEvent::CloseRequested { api, .. } = event {
        if is_window_dirty(app, label) {
            api.prevent_close();
            let _ = app.emit_to(label, TRADING_CLOSE_REQUESTED_EVENT, ());
        }
    } else if let WindowEvent::Destroyed = event {
        let _ = set_window_dirty(app, label, false);
    }
}

#[tauri::command]
pub fn load_stock_trading_context(
    storage: tauri::State<'_, AppStorage>,
    stock_card_id: String,
) -> Result<StockTradingContextPayload, String> {
    storage.with_db(|db| load_context(db, &stock_card_id))
}

#[tauri::command]
pub fn load_stock_position_summaries(
    storage: tauri::State<'_, AppStorage>,
    stock_card_ids: Vec<String>,
) -> Result<Vec<StockPositionSummaryPayload>, String> {
    storage.with_db(|db| {
        stock_card_ids
            .iter()
            .map(|stock_card_id| {
                let trades = load_raw_trades(&db.connection, stock_card_id)?;
                Ok(calculate_ledger(stock_card_id, trades)?.summary)
            })
            .collect()
    })
}

#[tauri::command]
pub fn create_stock_trade(
    app: AppHandle,
    storage: tauri::State<'_, AppStorage>,
    trade: StockTradeMutationPayload,
) -> Result<StockTradingContextPayload, String> {
    let stock_card_id = trade.stock_card_id.clone();
    validate_mutation(&trade)?;
    let context = storage.with_db(|db| {
        ensure_card_exists(&db.connection, &stock_card_id)?;
        let tx = db
            .connection
            .transaction()
            .map_err(|error| format!("failed to start stock trade transaction: {error}"))?;
        tx.execute(
            "INSERT INTO stock_trades (
                id, stock_card_id, side, quantity, unit_price, amount,
                executed_at, note, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                trade.id,
                trade.stock_card_id,
                trade.side,
                canonical_decimal(&trade.quantity)?,
                canonical_decimal(&trade.unit_price)?,
                canonical_decimal(&trade.amount)?,
                trade.executed_at,
                trade.note,
                trade.created_at,
                trade.updated_at
            ],
        )
        .map_err(|error| format!("failed to create stock trade: {error}"))?;
        calculate_ledger(&stock_card_id, load_raw_trades(&tx, &stock_card_id)?)?;
        tx.commit()
            .map_err(|error| format!("failed to commit stock trade: {error}"))?;
        load_context(db, &stock_card_id)
    })?;
    emit_trades_updated(&app, &stock_card_id);
    Ok(context)
}

#[tauri::command]
pub fn update_stock_trade(
    app: AppHandle,
    storage: tauri::State<'_, AppStorage>,
    trade: StockTradeMutationPayload,
) -> Result<StockTradingContextPayload, String> {
    let stock_card_id = trade.stock_card_id.clone();
    validate_mutation(&trade)?;
    let context = storage.with_db(|db| {
        let tx = db
            .connection
            .transaction()
            .map_err(|error| format!("failed to start stock trade transaction: {error}"))?;
        let changed = tx
            .execute(
                "UPDATE stock_trades
                 SET side = ?1, quantity = ?2, unit_price = ?3, amount = ?4,
                     executed_at = ?5, note = ?6, updated_at = ?7
                 WHERE id = ?8 AND stock_card_id = ?9",
                params![
                    trade.side,
                    canonical_decimal(&trade.quantity)?,
                    canonical_decimal(&trade.unit_price)?,
                    canonical_decimal(&trade.amount)?,
                    trade.executed_at,
                    trade.note,
                    trade.updated_at,
                    trade.id,
                    trade.stock_card_id
                ],
            )
            .map_err(|error| format!("failed to update stock trade: {error}"))?;
        if changed == 0 {
            return Err("stock trade not found".to_string());
        }
        calculate_ledger(&stock_card_id, load_raw_trades(&tx, &stock_card_id)?)?;
        tx.commit()
            .map_err(|error| format!("failed to commit stock trade: {error}"))?;
        load_context(db, &stock_card_id)
    })?;
    emit_trades_updated(&app, &stock_card_id);
    Ok(context)
}

#[tauri::command]
pub fn delete_stock_trade(
    app: AppHandle,
    storage: tauri::State<'_, AppStorage>,
    stock_card_id: String,
    trade_id: String,
) -> Result<StockTradingContextPayload, String> {
    let context = storage.with_db(|db| {
        let tx = db
            .connection
            .transaction()
            .map_err(|error| format!("failed to start stock trade delete transaction: {error}"))?;
        let changed = tx
            .execute(
                "DELETE FROM stock_trades WHERE id = ?1 AND stock_card_id = ?2",
                params![trade_id, stock_card_id],
            )
            .map_err(|error| format!("failed to delete stock trade: {error}"))?;
        if changed == 0 {
            return Err("stock trade not found".to_string());
        }
        calculate_ledger(&stock_card_id, load_raw_trades(&tx, &stock_card_id)?)?;
        tx.commit()
            .map_err(|error| format!("failed to commit stock trade delete: {error}"))?;
        load_context(db, &stock_card_id)
    })?;
    emit_trades_updated(&app, &stock_card_id);
    Ok(context)
}

#[tauri::command]
pub fn delete_stock_trading_data(
    app: AppHandle,
    storage: tauri::State<'_, AppStorage>,
    stock_card_ids: Vec<String>,
) -> Result<(), String> {
    storage.with_db(|db| {
        let tx = db.connection.transaction().map_err(|error| {
            format!("failed to start stock trading data delete transaction: {error}")
        })?;
        for stock_card_id in &stock_card_ids {
            tx.execute(
                "DELETE FROM stock_trades WHERE stock_card_id = ?1",
                params![stock_card_id],
            )
            .map_err(|error| format!("failed to delete stock trading data: {error}"))?;
        }
        tx.commit()
            .map_err(|error| format!("failed to commit stock trading data delete: {error}"))
    })?;

    for stock_card_id in stock_card_ids {
        let label = trading_window_label(&stock_card_id);
        let _ = set_window_dirty(&app, &label, false);
        if let Some(window) = app.get_webview_window(&label) {
            let _ = window.destroy();
        }
        emit_trades_updated(&app, &stock_card_id);
    }
    Ok(())
}

pub(crate) fn research_position(
    connection: &Connection,
    card: &str,
) -> Result<StockPositionSummaryPayload, String> {
    Ok(calculate_ledger(card, load_raw_trades(connection, card)?)?.summary)
}

fn load_context(db: &StorageDb, stock_card_id: &str) -> Result<StockTradingContextPayload, String> {
    let card = load_card(&db.connection, stock_card_id)?;
    let quote = load_latest_quote(&db.connection, &card.market, &card.symbol)?;
    let ledger = calculate_ledger(
        stock_card_id,
        load_raw_trades(&db.connection, stock_card_id)?,
    )?;
    Ok(StockTradingContextPayload {
        card,
        quote,
        trades: ledger.trades,
        summary: ledger.summary,
    })
}

fn load_card(connection: &Connection, stock_card_id: &str) -> Result<StockCardPayload, String> {
    connection
        .query_row(
            "SELECT id, lane_id, market, symbol, name, instrument_id, planned_buy_price, planned_sell_price,
                    sort_order, created_at, updated_at, row_version, planned_buy_quantity, planned_sell_quantity
             FROM stock_cards WHERE id = ?1",
            params![stock_card_id],
            |row| {
                Ok(StockCardPayload {
                    id: row.get(0)?,
                    lane_id: row.get(1)?,
                    market: row.get(2)?,
                    symbol: row.get(3)?,
                    name: Some(row.get(4)?),
                    instrument_id: row.get(5)?,
                    planned_buy_price: row.get(6)?,
                    planned_sell_price: row.get(7)?,
                    planned_buy_quantity: row.get(12)?,
                    planned_sell_quantity: row.get(13)?,
                    pinned: false,
                    sort_order: row.get(8)?,
                    created_at: row.get(9)?,
                    updated_at: row.get(10)?,
                    row_version: row.get(11)?,
                })
            },
        )
        .map_err(|error| format!("failed to load stock card for trading: {error}"))
}

fn load_latest_quote(
    connection: &Connection,
    market: &str,
    symbol: &str,
) -> Result<Option<QuoteCachePayload>, String> {
    connection
        .query_row(
            "SELECT market, symbol, provider_id, name, price, change_amount, change_percent,
                    open, high, low, previous_close, turnover_amount, volume, quote_updated_at,
                    cached_at, stale, error
             FROM quote_cache
             WHERE market = ?1 AND symbol = ?2
             ORDER BY cached_at DESC LIMIT 1",
            params![market, symbol],
            |row| {
                Ok(QuoteCachePayload {
                    market: row.get(0)?,
                    symbol: row.get(1)?,
                    provider_id: row.get(2)?,
                    name: row.get(3)?,
                    price: row.get(4)?,
                    change_amount: row.get(5)?,
                    change_percent: row.get(6)?,
                    open: row.get(7)?,
                    high: row.get(8)?,
                    low: row.get(9)?,
                    previous_close: row.get(10)?,
                    turnover_amount: row.get(11)?,
                    volume: row.get(12)?,
                    quote_updated_at: row.get(13)?,
                    cached_at: row.get(14)?,
                    stale: row.get::<_, i64>(15)? != 0,
                    error: row.get(16)?,
                })
            },
        )
        .optional()
        .map_err(|error| format!("failed to load quote for trading: {error}"))
}

fn ensure_card_exists(connection: &Connection, stock_card_id: &str) -> Result<(), String> {
    let exists = connection
        .query_row(
            "SELECT 1 FROM stock_cards WHERE id = ?1",
            params![stock_card_id],
            |_| Ok(()),
        )
        .optional()
        .map_err(|error| format!("failed to validate stock card: {error}"))?;
    exists.ok_or_else(|| "stock card not found".to_string())
}

pub(crate) fn current_position_quantity(
    connection: &Connection,
    stock_card_id: &str,
) -> Result<String, String> {
    Ok(
        calculate_ledger(stock_card_id, load_raw_trades(connection, stock_card_id)?)?
            .summary
            .position_quantity,
    )
}

fn load_raw_trades(connection: &Connection, stock_card_id: &str) -> Result<Vec<RawTrade>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, stock_card_id, side, quantity, unit_price, amount,
                    executed_at, note, created_at, updated_at
             FROM stock_trades
             WHERE stock_card_id = ?1
             ORDER BY executed_at ASC, created_at ASC, id ASC",
        )
        .map_err(|error| format!("failed to prepare stock trades query: {error}"))?;
    let rows = statement
        .query_map(params![stock_card_id], |row| {
            Ok(RawTrade {
                id: row.get(0)?,
                stock_card_id: row.get(1)?,
                side: row.get(2)?,
                quantity: row.get(3)?,
                unit_price: row.get(4)?,
                amount: row.get(5)?,
                executed_at: row.get(6)?,
                note: row.get(7)?,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
            })
        })
        .map_err(|error| format!("failed to load stock trades: {error}"))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("failed to read stock trade row: {error}"))
}

fn calculate_ledger(
    stock_card_id: &str,
    trades: Vec<RawTrade>,
) -> Result<CalculatedLedger, String> {
    let mut position_quantity = Decimal::ZERO;
    let mut remaining_cost = Decimal::ZERO;
    let mut realized_profit = Decimal::ZERO;
    let mut total_buy_amount = Decimal::ZERO;
    let mut total_sell_amount = Decimal::ZERO;
    let mut calculated = Vec::with_capacity(trades.len());

    for trade in trades {
        let quantity = parse_positive_decimal("quantity", &trade.quantity)?;
        parse_positive_decimal("unit price", &trade.unit_price)?;
        let amount = parse_positive_decimal("amount", &trade.amount)?;
        let trade_realized_profit = if trade.side == "buy" {
            position_quantity += quantity;
            remaining_cost += amount;
            total_buy_amount += amount;
            None
        } else if trade.side == "sell" {
            if quantity > position_quantity {
                return Err(format!(
                    "卖出数量超过当时持仓，无法保存成交时间为 {} 的记录",
                    trade.executed_at
                ));
            }
            let allocated_cost = if quantity == position_quantity {
                remaining_cost
            } else {
                remaining_cost * quantity / position_quantity
            };
            let profit = amount - allocated_cost;
            position_quantity -= quantity;
            remaining_cost -= allocated_cost;
            if position_quantity.is_zero() {
                remaining_cost = Decimal::ZERO;
            }
            realized_profit += profit;
            total_sell_amount += amount;
            Some(decimal_string(profit))
        } else {
            return Err("trade side must be buy or sell".to_string());
        };

        calculated.push(StockTradePayload {
            id: trade.id,
            stock_card_id: trade.stock_card_id,
            side: trade.side,
            quantity: decimal_string(quantity),
            unit_price: canonical_decimal(&trade.unit_price)?,
            amount: decimal_string(amount),
            executed_at: trade.executed_at,
            note: trade.note,
            realized_profit: trade_realized_profit,
            created_at: trade.created_at,
            updated_at: trade.updated_at,
        });
    }

    let has_transactions = !calculated.is_empty();
    let average_cost = if position_quantity.is_zero() {
        None
    } else {
        Some(decimal_string(remaining_cost / position_quantity))
    };
    calculated.reverse();
    Ok(CalculatedLedger {
        trades: calculated,
        summary: StockPositionSummaryPayload {
            stock_card_id: stock_card_id.to_string(),
            has_transactions,
            is_closed: has_transactions && position_quantity.is_zero(),
            position_quantity: decimal_string(position_quantity),
            remaining_cost: decimal_string(remaining_cost),
            average_cost,
            realized_profit: decimal_string(realized_profit),
            total_buy_amount: decimal_string(total_buy_amount),
            total_sell_amount: decimal_string(total_sell_amount),
        },
    })
}

fn validate_mutation(trade: &StockTradeMutationPayload) -> Result<(), String> {
    if trade.id.trim().is_empty() || trade.stock_card_id.trim().is_empty() {
        return Err("trade id and stock card id are required".to_string());
    }
    if trade.side != "buy" && trade.side != "sell" {
        return Err("trade side must be buy or sell".to_string());
    }
    parse_positive_decimal("quantity", &trade.quantity)?;
    parse_positive_decimal("unit price", &trade.unit_price)?;
    parse_positive_decimal("amount", &trade.amount)?;
    if !trade.executed_at.contains('T') || !trade.executed_at.ends_with('Z') {
        return Err("executedAt must be an ISO UTC timestamp".to_string());
    }
    Ok(())
}

fn parse_positive_decimal(field: &str, value: &str) -> Result<Decimal, String> {
    let parsed =
        Decimal::from_str(value.trim()).map_err(|_| format!("{field} must be a valid decimal"))?;
    if parsed <= Decimal::ZERO {
        return Err(format!("{field} must be greater than zero"));
    }
    Ok(parsed)
}

fn canonical_decimal(value: &str) -> Result<String, String> {
    Decimal::from_str(value.trim())
        .map(decimal_string)
        .map_err(|_| "invalid decimal value".to_string())
}

fn decimal_string(value: Decimal) -> String {
    value.normalize().to_string()
}

fn emit_trades_updated(app: &AppHandle, stock_card_id: &str) {
    let _ = app.emit(
        TRADES_UPDATED_EVENT,
        StockTradesUpdatedPayload {
            stock_card_id: stock_card_id.to_string(),
        },
    );
}

fn set_window_dirty(app: &AppHandle, label: &str, dirty: bool) -> Result<(), String> {
    let state = app
        .try_state::<TradingWindowState>()
        .ok_or_else(|| "trading window state is missing".to_string())?;
    let mut labels = state
        .dirty_window_labels
        .lock()
        .map_err(|_| "trading window state lock poisoned".to_string())?;
    if dirty {
        labels.insert(label.to_string());
    } else {
        labels.remove(label);
    }
    Ok(())
}

fn is_window_dirty(app: &AppHandle, label: &str) -> bool {
    app.try_state::<TradingWindowState>()
        .and_then(|state| {
            state
                .dirty_window_labels
                .lock()
                .ok()
                .map(|labels| labels.contains(label))
        })
        .unwrap_or(false)
}

fn trading_window_label(stock_card_id: &str) -> String {
    format!("trading-{stock_card_id}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn trade(
        id: &str,
        side: &str,
        quantity: &str,
        price: &str,
        amount: &str,
        time: &str,
    ) -> RawTrade {
        RawTrade {
            id: id.to_string(),
            stock_card_id: "card-1".to_string(),
            side: side.to_string(),
            quantity: quantity.to_string(),
            unit_price: price.to_string(),
            amount: amount.to_string(),
            executed_at: time.to_string(),
            note: String::new(),
            created_at: id.to_string(),
            updated_at: id.to_string(),
        }
    }

    #[test]
    fn moving_average_handles_partial_sell_and_amount_as_authority() {
        let ledger = calculate_ledger(
            "card-1",
            vec![
                trade("1", "buy", "100", "10", "1001", "2026-01-01T00:00:00.000Z"),
                trade("2", "buy", "100", "20", "2001", "2026-01-02T00:00:00.000Z"),
                trade("3", "sell", "50", "18", "899", "2026-01-03T00:00:00.000Z"),
            ],
        )
        .unwrap();
        assert_eq!(ledger.summary.position_quantity, "150");
        assert_eq!(ledger.summary.remaining_cost, "2251.5");
        assert_eq!(ledger.summary.realized_profit, "148.5");
        assert_eq!(ledger.trades[0].realized_profit.as_deref(), Some("148.5"));
    }

    #[test]
    fn full_sell_clears_cost_and_can_reopen() {
        let ledger = calculate_ledger(
            "card-1",
            vec![
                trade("1", "buy", "10", "10", "100", "2026-01-01T00:00:00.000Z"),
                trade("2", "sell", "10", "12", "120", "2026-01-02T00:00:00.000Z"),
                trade("3", "buy", "5", "8", "40", "2026-01-03T00:00:00.000Z"),
            ],
        )
        .unwrap();
        assert_eq!(ledger.summary.position_quantity, "5");
        assert_eq!(ledger.summary.average_cost.as_deref(), Some("8"));
        assert_eq!(ledger.summary.realized_profit, "20");
    }

    #[test]
    fn rejects_historical_negative_position() {
        let result = calculate_ledger(
            "card-1",
            vec![trade(
                "1",
                "sell",
                "1",
                "10",
                "10",
                "2026-01-01T00:00:00.000Z",
            )],
        );
        assert!(result.is_err());
    }
}
