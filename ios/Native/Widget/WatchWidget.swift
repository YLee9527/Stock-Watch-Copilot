import SwiftUI
import WidgetKit

struct BoardEntry: TimelineEntry {
    let date: Date
    let stocks: [Security]
    let quotes: [String: Tick]
    let cached: Set<String>
    let source: QuoteSource
}

struct BoardTimeline: TimelineProvider {
    func placeholder(in context: Context) -> BoardEntry {
        let stocks = Watchlist.initial.widgetStocks
        return BoardEntry(date: .now, stocks: stocks, quotes: [:], cached: [], source: .tencent)
    }
    func getSnapshot(in context: Context, completion: @escaping (BoardEntry) -> Void) {
        let store = SharedStore.group
        let board = store?.board ?? .initial
        completion(BoardEntry(date: .now, stocks: board.widgetStocks, quotes: store?.quotes(board.source) ?? [:], cached: Set(board.widgetStocks.map(\.id)), source: board.source))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<BoardEntry>) -> Void) {
        Task {
            let store = SharedStore.group
            let board = store?.board ?? .initial
            let stocks = board.widgetStocks
            let fresh = (try? await QuoteClient.fetch(stocks, source: board.source)) ?? [:]
            let all = SharedStore.merge(store?.quotes(board.source) ?? [:], fresh)
            if !fresh.isEmpty {
                try? store?.write(all.filter { entry in stocks.contains { $0.id == entry.key } }, board.source.rawValue + "-widget.json")
            }
            // A foreground edit may have occurred while the widget was fetching.
            let latest = store?.board ?? board
            let latestStocks = latest.widgetStocks
            let sameSource = latest.source == board.source
            let displayed = sameSource ? all : store?.quotes(latest.source) ?? [:]
            var cached = Set(latestStocks.map(\.id))
            if sameSource { cached.subtract(fresh.keys) }
            let entry = BoardEntry(date: .now, stocks: latestStocks, quotes: displayed, cached: cached, source: latest.source)
            completion(Timeline(entries: [entry], policy: .after(Date().addingTimeInterval(15 * 60))))
        }
    }
}

@main
struct WatchWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: SharedStore.kind, provider: BoardTimeline()) { entry in
            WidgetBoard(entry: entry).containerBackground(.background, for: .widget)
        }
        .configurationDisplayName("观研 · 自选看板")
        .description("重点个股或前三只自选股票。轻点查看行情与信息汇总。")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct WidgetBoard: View {
    @Environment(\.widgetFamily) var family
    let entry: BoardEntry
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Label(family == .systemSmall ? "重点自选" : "自选看板", systemImage: "chart.line.uptrend.xyaxis")
                .font(.caption.bold()).foregroundStyle(Color.accentColor)
            if let first = entry.stocks.first {
                if family == .systemSmall {
                    let quote = entry.quotes[first.id]
                    Text(first.name).font(.headline)
                    Text(quote?.priceText ?? "—").font(.title.bold()).minimumScaleFactor(0.7)
                    movement(quote)
                    Spacer(minLength: 0)
                    timestamp(first)
                } else {
                    ForEach(entry.stocks) { stock in
                        Link(destination: stock.link) {
                            HStack {
                                VStack(alignment: .leading, spacing: 0) {
                                    Text(stock.name).font(.subheadline.bold())
                                    timestamp(stock)
                                }
                                Spacer()
                                Text(entry.quotes[stock.id]?.priceText ?? "—").font(.subheadline.bold())
                                movement(entry.quotes[stock.id]).frame(minWidth: 64, alignment: .trailing)
                            }.contentShape(Rectangle())
                        }
                    }
                }
            } else {
                Text("暂无自选股票").font(.headline)
                Text("打开观研添加股票").font(.caption).foregroundStyle(.secondary)
            }
        }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .monospacedDigit().widgetURL(entry.stocks.first?.link ?? URL(string: "guanyan-board://board"))
    }
    func timestamp(_ stock: Security) -> some View {
        let quote = entry.quotes[stock.id]
        return Text(quote.map { (entry.cached.contains(stock.id) ? "缓存 " : "") + $0.timeText } ?? "等待行情")
            .font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.7)
    }
    func movement(_ q: Tick?) -> some View {
        Text(q?.changeText ?? "—").font(.caption.bold())
            .foregroundStyle((q?.percent ?? 0) > 0 ? Color.red : (q?.percent ?? 0) < 0 ? .green : .secondary)
    }
}
