import Foundation

let stockWatchAppGroupIdentifier = "53SR5957F4.stockwatch.copilot.pro"
let stockWatchSnapshotFilename = "widget-snapshot.json"
let stockWatchWidgetKind = "StockWatchWidget"
let stockWatchDeepLink = URL(string: "stockwatch://watchlist")!

struct WidgetSnapshotFile: Decodable, Equatable {
    let version: Int
    let generatedAt: Int64
    let stocks: [WidgetStockSnapshot]
}

struct WidgetStockSnapshot: Decodable, Equatable, Identifiable {
    let stockCardId: String
    let name: String
    let market: String
    let symbol: String
    let price: Double?
    let changePercent: Double?
    let quoteUpdatedAt: Int64?
    let stale: Bool
    let freshnessValidUntil: Int64

    var id: String { stockCardId }

    func isEffectivelyStale(at milliseconds: Int64) -> Bool {
        stale || milliseconds >= freshnessValidUntil
    }
}

enum WidgetSnapshotUnavailableReason: Equatable {
    case missing
    case malformed
    case unsupportedVersion
}

enum WidgetSnapshotReadResult: Equatable {
    case ready(WidgetSnapshotFile)
    case empty(WidgetSnapshotFile)
    case unavailable(WidgetSnapshotUnavailableReason)
}

struct WidgetSnapshotReader {
    static func read(now: Date = Date()) -> WidgetSnapshotReadResult {
        guard let containerURL = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: stockWatchAppGroupIdentifier
        ) else {
            return .unavailable(.missing)
        }
        let url = containerURL.appendingPathComponent(stockWatchSnapshotFilename, isDirectory: false)
        guard let data = try? Data(contentsOf: url) else {
            return .unavailable(.missing)
        }
        return decode(data: data, now: now)
    }

    static func decode(data: Data, now: Date = Date()) -> WidgetSnapshotReadResult {
        guard let snapshot = try? JSONDecoder().decode(WidgetSnapshotFile.self, from: data) else {
            return .unavailable(.malformed)
        }
        guard snapshot.version == 1 else {
            return .unavailable(.unsupportedVersion)
        }
        guard isValid(snapshot) else {
            return .unavailable(.malformed)
        }
        return snapshot.stocks.isEmpty ? .empty(snapshot) : .ready(snapshot)
    }

    private static func isValid(_ snapshot: WidgetSnapshotFile) -> Bool {
        guard snapshot.generatedAt >= 0, snapshot.stocks.count <= 3 else {
            return false
        }
        return snapshot.stocks.allSatisfy { stock in
            !stock.stockCardId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                && !stock.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                && !stock.market.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                && !stock.symbol.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                && stock.freshnessValidUntil >= 0
                && (stock.price?.isFinite ?? true)
                && (stock.changePercent?.isFinite ?? true)
        }
    }
}
