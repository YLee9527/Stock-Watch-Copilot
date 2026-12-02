import Foundation

struct Security: Codable, Identifiable, Hashable {
    let market: String
    let symbol: String
    let name: String
    var id: String { market.lowercased() + symbol }
    var link: URL { URL(string: "guanyan-board://stock/" + id)! }
    static func matches(_ id: String) -> Bool {
        id.range(of: #"^(sh|sz|bj)[0-9]{6}$"#, options: .regularExpression) != nil && id.count == 8
    }
    static func from(link: URL) -> String? {
        let id = String(link.path.dropFirst())
        guard link.scheme == "guanyan-board", link.host == "stock", matches(id) else { return nil }
        return id
    }
}

enum QuoteSource: String, Codable, CaseIterable {
    case tencent, sina
    var label: String { self == .tencent ? "腾讯财经" : "新浪财经" }
}

struct Watchlist: Codable, Equatable {
    var stocks: [Security]
    var focus: String?
    var source: QuoteSource
    static let initial = Watchlist(stocks: [
        Security(market: "SZ", symbol: "002463", name: "沪电股份"),
        Security(market: "SZ", symbol: "300750", name: "宁德时代"),
        Security(market: "SH", symbol: "600519", name: "贵州茅台")
    ], focus: "sz002463", source: .tencent)

    var widgetStocks: [Security] {
        guard let first = stocks.first(where: { $0.id == focus }) else { return Array(stocks.prefix(3)) }
        return [first] + stocks.filter { $0.id != focus }.prefix(2)
    }
}

struct Tick: Codable, Equatable {
    let id: String
    let name: String
    let price: Double
    let previousClose: Double
    let tradeTime: Date
    var percent: Double { (price / previousClose - 1) * 100 }

    var changeText: String { String(format: "%+.2f%%", percent) }
    var priceText: String { String(format: "%.2f", price) }
    var timeText: String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "Asia/Shanghai")
        f.dateFormat = "MM-dd HH:mm:ss"
        return f.string(from: tradeTime)
    }
}

// App owns membership. Each process owns its own quote file, so a widget reload
// can never overwrite a foreground batch or restore a removed stock.
struct SharedStore {
    static let kind = "GuanyanWatchlist"
    let directory: URL
    static var group: SharedStore? {
        guard let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.com.stockwatch.copilot.ios") else { return nil }
        return SharedStore(directory: url)
    }
    func load<T: Decodable>(_ type: T.Type, _ file: String) -> T? {
        guard let data = try? Data(contentsOf: directory.appendingPathComponent(file)) else { return nil }
        return try? JSONDecoder().decode(type, from: data)
    }
    func write<T: Encodable>(_ value: T, _ file: String) throws {
        let data = try JSONEncoder().encode(value)
        try data.write(to: directory.appendingPathComponent(file), options: .atomic)
    }
    var board: Watchlist { load(Watchlist.self, "board.json") ?? .initial }
    func quotes(_ source: QuoteSource) -> [String: Tick] {
        let app = load([String: Tick].self, source.rawValue + "-app.json") ?? [:]
        let widget = load([String: Tick].self, source.rawValue + "-widget.json") ?? [:]
        return Self.merge(app,widget)
    }
    static func merge(_ older: [String: Tick], _ newer: [String: Tick]) -> [String: Tick] {
        older.merging(newer) { $0.tradeTime > $1.tradeTime ? $0 : $1 }
    }
}
