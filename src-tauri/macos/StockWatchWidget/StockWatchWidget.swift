import SwiftUI
import WidgetKit

struct StockWatchWidgetEntry: TimelineEntry {
    let date: Date
    let result: WidgetSnapshotReadResult
}

struct StockWatchWidgetProvider: TimelineProvider {
    func placeholder(in context: Context) -> StockWatchWidgetEntry {
        StockWatchWidgetEntry(date: Date(), result: .ready(Self.previewSnapshot))
    }

    func getSnapshot(in context: Context, completion: @escaping (StockWatchWidgetEntry) -> Void) {
        completion(StockWatchWidgetEntry(date: Date(), result: WidgetSnapshotReader.read()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<StockWatchWidgetEntry>) -> Void) {
        let now = Date()
        let result = WidgetSnapshotReader.read(now: now)
        var entries = [StockWatchWidgetEntry(date: now, result: result)]
        var reloadDate = now.addingTimeInterval(15 * 60)

        if case let .ready(snapshot) = result {
            let expirations = Set(snapshot.stocks
            .filter({ !$0.stale })
            .map(\.freshnessValidUntil)
            .filter({ $0 > now.millisecondsSince1970 }))
            .sorted()
            for expiration in expirations {
                let expirationDate = Date(timeIntervalSince1970: Double(expiration) / 1_000)
                entries.append(StockWatchWidgetEntry(
                    date: expirationDate,
                    result: WidgetSnapshotReader.read(now: expirationDate)
                ))
                reloadDate = expirationDate.addingTimeInterval(15 * 60)
            }
        }

        completion(Timeline(entries: entries, policy: .after(reloadDate)))
    }

    private static let previewSnapshot = WidgetSnapshotFile(
        version: 1,
        generatedAt: Date().millisecondsSince1970,
        stocks: [
            WidgetStockSnapshot(
                stockCardId: "preview-1",
                name: "沪电股份",
                market: "SZ",
                symbol: "002463",
                price: 62.48,
                changePercent: 1.86,
                quoteUpdatedAt: Date().millisecondsSince1970,
                stale: false,
                freshnessValidUntil: Date().addingTimeInterval(60).millisecondsSince1970
            )
        ]
    )
}

struct StockWatchWidgetView: View {
    let entry: StockWatchWidgetEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            header
            content
        }
        .padding(16)
        .containerBackground(.background, for: .widget)
        .widgetURL(stockWatchDeepLink)
    }

    private var header: some View {
        HStack {
            Label("自选股", systemImage: "chart.line.uptrend.xyaxis")
                .font(.headline)
            Spacer()
            Text(entry.date, style: .time)
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
    }

    @ViewBuilder
    private var content: some View {
        switch entry.result {
        case let .ready(snapshot):
            VStack(spacing: 7) {
                ForEach(snapshot.stocks.prefix(3)) { stock in
                    StockWatchWidgetRow(stock: stock, now: entry.date)
                }
            }
        case .empty:
            unavailableView(title: "暂无置顶股票", detail: "在主应用中置顶最多三只股票")
        case let .unavailable(reason):
            switch reason {
            case .unsupportedVersion:
                unavailableView(title: "数据版本不兼容", detail: "请打开主应用更新小组件数据")
            case .missing:
                unavailableView(title: "暂无小组件数据", detail: "打开主应用后将自动同步")
            case .malformed:
                unavailableView(title: "数据暂不可用", detail: "请打开主应用重新同步")
            }
        }
    }

    private func unavailableView(title: String, detail: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.subheadline.weight(.semibold))
            Text(detail).font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

private struct StockWatchWidgetRow: View {
    let stock: WidgetStockSnapshot
    let now: Date

    var body: some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 1) {
                Text(stock.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                Text("\(stock.market) \(stock.symbol)").font(.caption2).foregroundStyle(.secondary)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 1) {
                Text(priceText).font(.subheadline.monospacedDigit().weight(.semibold))
                Text(changeText).font(.caption.monospacedDigit()).foregroundStyle(changeColor)
            }
            if stock.isEffectivelyStale(at: now.millisecondsSince1970) {
                Text("已过期")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 5)
                    .padding(.vertical, 2)
                    .background(.quaternary, in: Capsule())
            }
        }
    }

    private var priceText: String {
        stock.price.map { String(format: "%.2f", $0) } ?? "--"
    }

    private var changeText: String {
        guard let change = stock.changePercent else { return "--" }
        return String(format: "%+.2f%%", change)
    }

    private var changeColor: Color {
        guard let change = stock.changePercent else { return .secondary }
        return change >= 0 ? .red : .green
    }
}

private extension Date {
    var millisecondsSince1970: Int64 {
        Int64((timeIntervalSince1970 * 1_000).rounded())
    }
}

struct StockWatchWidget: Widget {
    let kind = stockWatchWidgetKind

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: StockWatchWidgetProvider()) { entry in
            StockWatchWidgetView(entry: entry)
        }
        .configurationDisplayName("自选股")
        .description("查看最多三只置顶股票的最新行情。")
        .supportedFamilies([.systemMedium])
    }
}

@main
struct StockWatchWidgetBundle: WidgetBundle {
    var body: some Widget {
        StockWatchWidget()
    }
}
