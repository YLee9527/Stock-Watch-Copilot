import SwiftUI
import WidgetKit

@MainActor
final class BoardModel: ObservableObject {
    @Published private(set) var list: Watchlist
    @Published private(set) var quotes: [String: Tick]
    @Published private(set) var recent: [String: [Tick]] = [:]
    @Published private(set) var unavailable: Set<String> = []
    @Published var issue: String?
    private let store: SharedStore?
    typealias Fetch = ([Security], QuoteSource) async throws -> [String: Tick]
    private let fetch: Fetch
    private var nextWidgetReload = Date.distantPast

    init(store: SharedStore? = .group, fetch: @escaping Fetch = QuoteClient.fetch) {
        self.fetch = fetch
        self.store = store
        let initial = store?.board ?? .initial
        list = initial
        quotes = store?.quotes(initial.source) ?? [:]
        unavailable = Set(quotes.keys)
        if store == nil { issue = "无法打开共享存储，请检查应用与小组件的 App Group 配置。" }
    }

    func change(_ mutation: (inout Watchlist) -> Void) {
        var next = list
        mutation(&next)
        guard next != list, let store else { return }
        do {
            try store.write(next, "board.json")
            if next.source != list.source { quotes = store.quotes(next.source); unavailable = Set(quotes.keys); recent = [:] }
            list = next
            WidgetCenter.shared.reloadTimelines(ofKind: SharedStore.kind)
        } catch { issue = error.localizedDescription }
    }

    func poll() async {
        let board = list
        guard !board.stocks.isEmpty else { return }
        if let cached = store?.quotes(board.source) {
            let merged = SharedStore.merge(quotes, cached)
            if merged != quotes { quotes = merged }
        }
        let clock = ContinuousClock()
        while !Task.isCancelled {
            let deadline = clock.now.advanced(by: .seconds(3))
            var fresh: [String: Tick] = [:]
            for offset in stride(from: 0, to: board.stocks.count, by: QuoteClient.batchSize) {
                guard !Task.isCancelled else { return }
                let batch = Array(board.stocks.dropFirst(offset).prefix(QuoteClient.batchSize))
                if let values = try? await fetch(batch, board.source) {
                    fresh.merge(values) { _, new in new }
                }
            }
            guard !Task.isCancelled, board == list else { return }
            unavailable = Set(board.stocks.map(\.id)).subtracting(fresh.keys)
            let ids = Set(board.stocks.map(\.id))
            let next = SharedStore.merge(quotes, fresh).filter { ids.contains($0.key) }
            if next != quotes {
                var history = recent.filter { ids.contains($0.key) }
                var calendar = Calendar(identifier: .gregorian)
                calendar.timeZone = TimeZone(identifier: "Asia/Shanghai")!
                for (id, tick) in fresh {
                    var samples = history[id] ?? []
                    if let last = samples.last {
                        guard tick.tradeTime > last.tradeTime else { continue }
                        if !calendar.isDate(last.tradeTime, inSameDayAs: tick.tradeTime) { samples.removeAll() }
                    }
                    samples.append(tick)
                    history[id] = Array(samples.suffix(60))
                }
                recent = history
                quotes = next
                do { try store?.write(next, board.source.rawValue + "-app.json") }
                catch { issue = error.localizedDescription }
                if Date() >= nextWidgetReload {
                    nextWidgetReload = Date().addingTimeInterval(900)
                    WidgetCenter.shared.reloadTimelines(ofKind: SharedStore.kind)
                }
            }
            do { try await clock.sleep(until: deadline) } catch { return }
        }
    }

    func add(market: String, symbol: String) async throws {
        let stock = Security(market: market, symbol: symbol, name: symbol)
        guard Security.matches(stock.id), !list.stocks.contains(where: { $0.id == stock.id }) else { return }
        let values = try await fetch([stock], list.source)
        guard let quote = values[stock.id] else { throw MarketError.empty }
        change { board in
            if !board.stocks.contains(where: { $0.id == stock.id }) {
                board.stocks.append(Security(market: market, symbol: symbol, name: quote.name))
            }
        }
    }
}
