import AppKit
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
            previewStock(id: "preview-1", name: "沪电股份", symbol: "002463", price: 62.48, change: 1.86),
            previewStock(id: "preview-2", name: "贵州茅台", market: "SH", symbol: "600519", price: 1688.20, change: -0.72),
            previewStock(id: "preview-3", name: "宁德时代", symbol: "300750", price: 284.65, change: 0.35)
        ]
    )

    private static func previewStock(
        id: String,
        name: String,
        market: String = "SZ",
        symbol: String,
        price: Double,
        change: Double
    ) -> WidgetStockSnapshot {
        WidgetStockSnapshot(
            stockCardId: id,
            name: name,
            market: market,
            symbol: symbol,
            price: price,
            changePercent: change,
            quoteUpdatedAt: Date().millisecondsSince1970,
            stale: false,
            freshnessValidUntil: Date().addingTimeInterval(60).millisecondsSince1970
        )
    }
}

struct StockWatchWidgetView: View {
    @Environment(\.widgetFamily) private var family

    let entry: StockWatchWidgetEntry

    var body: some View {
        VStack(alignment: .leading, spacing: family == .systemLarge ? 8 : 6) {
            header
            content
        }
        .padding(.horizontal, family == .systemLarge ? 12 : 10)
        .padding(.vertical, family == .systemLarge ? 12 : 8)
        .containerBackground(for: .widget) {
            StockWatchWidgetBackdrop()
        }
        .widgetURL(stockWatchDeepLink)
    }

    private var header: some View {
        HStack(spacing: family == .systemLarge ? 10 : 8) {
            ZStack {
                RoundedRectangle(cornerRadius: family == .systemLarge ? 9 : 7, style: .continuous)
                    .fill(
                        LinearGradient(
                            colors: [Color.accentColor, Color.accentColor.opacity(0.64)],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )
                Image(systemName: "chart.line.uptrend.xyaxis")
                    .font(.system(size: family == .systemLarge ? 13 : 11, weight: .bold))
                    .foregroundStyle(.white)
            }
            .frame(
                width: family == .systemLarge ? 30 : 26,
                height: family == .systemLarge ? 30 : 26
            )

            VStack(alignment: .leading, spacing: 1) {
                Text("重点自选")
                    .font(.system(family == .systemLarge ? .headline : .subheadline, design: .rounded, weight: .bold))
                if family == .systemLarge {
                    Text("行情快照 · 最多三只")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }

            Spacer(minLength: 6)

            VStack(alignment: .trailing, spacing: family == .systemLarge ? 2 : 0) {
                Text("\(stockCount) 只")
                    .font((family == .systemLarge ? Font.caption : .caption2).weight(.semibold))
                    .foregroundStyle(Color.accentColor)
                Text(generatedDate, style: .time)
                    .font(.caption2.monospacedDigit())
                    .foregroundStyle(.secondary)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .layoutPriority(2)
    }

    @ViewBuilder
    private var content: some View {
        switch entry.result {
        case let .ready(snapshot):
            if family == .systemLarge {
                largeStockCards(snapshot.stocks)
            } else {
                mediumStockRows(snapshot.stocks)
            }
        case .empty:
            unavailableView(
                icon: "pin.slash",
                title: "暂无重点股票",
                detail: "在主应用中标记重点后会自动同步"
            )
        case let .unavailable(reason):
            switch reason {
            case .unsupportedVersion:
                unavailableView(icon: "arrow.triangle.2.circlepath", title: "数据版本不兼容", detail: "请打开主应用更新小组件数据")
            case .missing:
                unavailableView(icon: "tray", title: "暂无小组件数据", detail: "打开主应用后将自动同步")
            case .malformed:
                unavailableView(icon: "exclamationmark.triangle", title: "数据暂不可用", detail: "请打开主应用重新同步")
            }
        }
    }

    private func mediumStockRows(_ stocks: [WidgetStockSnapshot]) -> some View {
        VStack(spacing: 4) {
            ForEach(stocks.prefix(StockWatchWidgetPresentation.maximumStocks)) { stock in
                StockWatchCompactRow(stock: stock, now: entry.date)
            }
        }
        .frame(maxHeight: .infinity, alignment: .top)
    }

    private func largeStockCards(_ stocks: [WidgetStockSnapshot]) -> some View {
        VStack(spacing: 7) {
            ForEach(stocks.prefix(StockWatchWidgetPresentation.maximumStocks)) { stock in
                StockWatchLargeCard(stock: stock, now: entry.date)
            }
        }
        .frame(maxHeight: .infinity, alignment: .top)
    }

    private func unavailableView(icon: String, title: String, detail: String) -> some View {
        VStack(spacing: 8) {
            Image(systemName: icon)
                .font(.system(size: family == .systemLarge ? 26 : 19, weight: .medium))
                .foregroundStyle(Color.accentColor)
                .frame(width: family == .systemLarge ? 52 : 40, height: family == .systemLarge ? 52 : 40)
                .background(Color.accentColor.opacity(0.1), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            Text(title)
                .font(.subheadline.weight(.semibold))
            Text(detail)
                .font(.caption)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
    }

    private var stockCount: Int {
        switch entry.result {
        case let .ready(snapshot), let .empty(snapshot):
            return snapshot.stocks.count
        case .unavailable:
            return 0
        }
    }

    private var generatedDate: Date {
        switch entry.result {
        case let .ready(snapshot), let .empty(snapshot):
            return Date(timeIntervalSince1970: Double(snapshot.generatedAt) / 1_000)
        case .unavailable:
            return entry.date
        }
    }
}

private struct StockWatchCompactRow: View {
    let stock: WidgetStockSnapshot
    let now: Date

    var body: some View {
        HStack(spacing: 8) {
            RoundedRectangle(cornerRadius: 2)
                .fill(changeColor)
                .frame(width: 3, height: 23)

            VStack(alignment: .leading, spacing: 0) {
                Text(stock.name)
                    .font(.caption.weight(.semibold))
                    .lineLimit(1)
                Text("\(stock.market) \(stock.symbol)")
                    .font(.system(size: 9, design: .monospaced))
                    .foregroundStyle(.secondary)
            }

            Spacer(minLength: 4)

            Text(priceText)
                .font(.caption.monospacedDigit().weight(.bold))
                .minimumScaleFactor(0.78)

            Text(changeText)
                .font(.caption2.monospacedDigit().weight(.semibold))
                .foregroundStyle(changeColor)
                .frame(minWidth: 52, alignment: .trailing)

            if isStale {
                Image(systemName: "clock")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .accessibilityLabel("行情已过期")
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 3)
        .fixedSize(horizontal: false, vertical: true)
        .background(Color.primary.opacity(isStale ? 0.025 : 0.045), in: RoundedRectangle(cornerRadius: 9, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 9, style: .continuous)
                .strokeBorder(Color.primary.opacity(0.055), lineWidth: 1)
        }
    }

    private var isStale: Bool {
        stock.isEffectivelyStale(at: now.millisecondsSince1970)
    }

    private var priceText: String {
        stock.price.map { String(format: "%.2f", $0) } ?? "--"
    }

    private var changeText: String {
        stock.changePercent.map { String(format: "%+.2f%%", $0) } ?? "--"
    }

    private var changeColor: Color {
        guard !isStale, let change = stock.changePercent else { return .secondary }
        return change > 0 ? .red : change < 0 ? .green : .secondary
    }
}

private struct StockWatchLargeCard: View {
    let stock: WidgetStockSnapshot
    let now: Date

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 7) {
                Text(stock.name)
                    .font(.system(.subheadline, design: .rounded, weight: .bold))
                    .lineLimit(1)

                Label("重点", systemImage: "pin.fill")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(Color.accentColor)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 3)
                    .background(Color.accentColor.opacity(0.1), in: Capsule())

                Spacer(minLength: 4)

                if isStale {
                    Label("已过期", systemImage: "clock")
                        .font(.caption2.weight(.medium))
                        .foregroundStyle(.secondary)
                }
            }

            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(priceText)
                    .font(.system(size: 23, weight: .bold, design: .monospaced))
                    .minimumScaleFactor(0.72)
                    .lineLimit(1)

                Text(changeText)
                    .font(.subheadline.monospacedDigit().weight(.bold))
                    .foregroundStyle(changeColor)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(changeColor.opacity(0.1), in: Capsule())

                Spacer(minLength: 0)
            }

            HStack {
                Text("\(stock.market)  \(stock.symbol)")
                    .font(.caption.monospaced().weight(.medium))
                    .foregroundStyle(.secondary)
                Spacer()
                if let quoteDate {
                    Text(quoteDate, style: .time)
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(.tertiary)
                }
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
        .background {
            ZStack {
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(Color(nsColor: .controlBackgroundColor).opacity(0.82))
                RadialGradient(
                    colors: [changeColor.opacity(isStale ? 0.025 : 0.12), .clear],
                    center: .topLeading,
                    startRadius: 0,
                    endRadius: 150
                )
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            }
        }
        .overlay {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(Color.primary.opacity(0.09), lineWidth: 1)
        }
        .opacity(isStale ? 0.78 : 1)
    }

    private var isStale: Bool {
        stock.isEffectivelyStale(at: now.millisecondsSince1970)
    }

    private var quoteDate: Date? {
        stock.quoteUpdatedAt.map { Date(timeIntervalSince1970: Double($0) / 1_000) }
    }

    private var priceText: String {
        stock.price.map { String(format: "%.2f", $0) } ?? "--"
    }

    private var changeText: String {
        stock.changePercent.map { String(format: "%+.2f%%", $0) } ?? "--"
    }

    private var changeColor: Color {
        guard !isStale, let change = stock.changePercent else { return .secondary }
        return change > 0 ? .red : change < 0 ? .green : .secondary
    }
}

private struct StockWatchWidgetBackdrop: View {
    var body: some View {
        ZStack {
            Color(nsColor: .windowBackgroundColor)
            LinearGradient(
                colors: [Color.accentColor.opacity(0.09), .clear, Color.primary.opacity(0.018)],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
        }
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
        .configurationDisplayName("重点自选股")
        .description("以紧凑行情或卡片形式查看最多三只重点股票。")
        .supportedFamilies(StockWatchWidgetPresentation.supportedFamilies)
        .contentMarginsDisabled()
    }
}

@main
struct StockWatchWidgetBundle: WidgetBundle {
    var body: some Widget {
        StockWatchWidget()
    }
}
