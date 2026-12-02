import SwiftUI

@main
struct GuanyanApp: App {
    @StateObject private var model = BoardModel()
    @Environment(\.scenePhase) private var phase
    @State private var path: [String] = []
    @State private var search = ""
    @State private var adding = false
    @State private var widgetHelp = false
    @AppStorage("appearance") private var appearance = "system"

    var body: some Scene {
        WindowGroup {
            NavigationStack(path: $path) {
                List {
                    if search.isEmpty, let stock = model.list.stocks.first(where: { $0.id == model.list.focus }) {
                        Section {
                            NavigationLink(value: stock.id) {
                                VStack(alignment: .leading, spacing: 6) {
                                    Label("重点关注", systemImage: "star.fill").font(.caption.bold()).foregroundStyle(.blue)
                                    QuoteRow(stock: stock, model: model, featured: true)
                                    let samples = model.recent[stock.id] ?? []
                                    if samples.count > 1 { QuoteTrace(samples: samples) }
                                }
                            }.listRowBackground(Color.blue.opacity(0.09))

                        }
                    }
                    Section {
                        ForEach(model.list.stocks.filter { search.isEmpty || $0.name.contains(search) || $0.id.localizedCaseInsensitiveContains(search) }) { stock in
                            NavigationLink(value: stock.id) { QuoteRow(stock: stock, model: model) }
                        }
                        if model.list.stocks.isEmpty { Button("添加第一只股票") { adding = true } }
                    } header: { Text("自选股票 · " + String(model.list.stocks.count)) }
                    footer: { Text("前台每 3 秒请求行情 · 报价时间为北京时间") }
                }
                .navigationTitle("自选看板")
                .searchable(text: $search, prompt: "名称或代码")
                .toolbar {
                    ToolbarItemGroup(placement: .topBarTrailing) {
                        Menu {
                            Button { widgetHelp = true } label: { Label("添加主屏幕小组件", systemImage: "square.grid.2x2") }
                            Picker("行情源", selection: Binding(get: { model.list.source }, set: { source in model.change { $0.source = source } })) {
                                ForEach(QuoteSource.allCases, id: \.self) { Text($0.label).tag($0) }
                            }
                            Picker("外观", selection: $appearance) {
                                Text("跟随系统").tag("system"); Text("浅色").tag("light"); Text("深色").tag("dark")
                            }
                        } label: { Label("看板设置", systemImage: "slider.horizontal.3") }
                        Button { adding = true } label: { Label("添加股票", systemImage: "plus") }
                    }
                }
                .navigationDestination(for: String.self) { id in
                    if let stock = model.list.stocks.first(where: { $0.id == id }) {
                        StockPage(stock: stock, model: model) { path = [] }
                    }
                }
            }
            .preferredColorScheme(appearance == "system" ? nil : appearance == "dark" ? .dark : .light)
            .sheet(isPresented: $adding) { AddStock(model: model) }
            .sheet(isPresented: $widgetHelp) { WidgetGuide(model: model) }
            .onOpenURL { url in
                adding = false
                widgetHelp = false
                if let id = Security.from(link: url), model.list.stocks.contains(where: { $0.id == id }) { path = [id] }
                else { path = [] }
            }
            .task(id: PollKey(active: phase == .active, list: model.list)) {
                if phase == .active { await model.poll() }
            }
            .alert("存储异常", isPresented: Binding(get: { model.issue != nil }, set: { if !$0 { model.issue = nil } })) { Button("知道了") {} } message: { Text(model.issue ?? "") }
        }
    }
}

private struct PollKey: Equatable {
    let active: Bool
    let list: Watchlist
}

struct QuoteRow: View {
    let stock: Security
    @ObservedObject var model: BoardModel
    var featured = false
    var body: some View {
        let quote = model.quotes[stock.id]
        VStack(alignment: .leading, spacing: 5) {
            HStack {
                Text(stock.name).font(featured ? .title2.bold() : .headline)
                Spacer()
                Text(quote?.priceText ?? "—").font(featured ? .title.bold() : .headline).monospacedDigit()
            }
            HStack {
                Text(stock.market + " " + stock.symbol).foregroundStyle(.secondary)
                Spacer()
                Text(quote?.changeText ?? "—").foregroundStyle((quote?.percent ?? 0) > 0 ? Color.red : (quote?.percent ?? 0) < 0 ? .green : .secondary)
            }.font(.subheadline)
            Text((model.unavailable.contains(stock.id) ? (quote == nil ? "行情暂不可用" : "缓存行情") : model.list.source.label) + (quote.map { " · " + $0.timeText } ?? ""))
                .font(.caption2).foregroundStyle(.secondary)
        }.padding(.vertical, featured ? 8 : 3)
    }
}

private struct StockPage: View {
    let stock: Security
    @ObservedObject var model: BoardModel
    let back: () -> Void
    @State private var confirm = false
    var body: some View {
        VStack(alignment: .leading) {
            QuoteRow(stock: stock, model: model).padding(.horizontal)
            StockInformation(stock: stock).id(stock.id)
        }
        .navigationTitle(stock.name).navigationBarTitleDisplayMode(.inline)
        .toolbar {
            Menu {
                Button(model.list.focus == stock.id ? "取消重点" : "设为重点") {
                    model.change { $0.focus = $0.focus == stock.id ? nil : stock.id }
                }
                Button("移出自选", role: .destructive) { confirm = true }
            } label: { Label("管理自选股", systemImage: "ellipsis.circle") }
        }
        .confirmationDialog("将" + stock.name + "移出看板？", isPresented: $confirm, titleVisibility: .visible) {
            Button("移出自选", role: .destructive) {
                back()
                model.change { $0.stocks.removeAll { $0.id == stock.id }; if $0.focus == stock.id { $0.focus = nil } }
            }
        }
    }
}

private struct AddStock: View {
    @ObservedObject var model: BoardModel
    @Environment(\.dismiss) private var dismiss
    @State private var market = "SZ"
    @State private var symbol = ""
    @State private var busy = false
    @State private var error: String?
    var body: some View {
        NavigationStack {
            Form {
                Picker("市场", selection: $market) { Text("深圳").tag("SZ"); Text("上海").tag("SH"); Text("北京").tag("BJ") }
                TextField("六位股票代码", text: $symbol).keyboardType(.numberPad)
                if let error { Text(error).foregroundStyle(.secondary) }
                Button(busy ? "正在确认股票…" : "添加到看板") {
                    busy = true
                    Task {
                        defer { busy = false }
                        do { try await model.add(market: market, symbol: symbol); dismiss() }
                        catch { self.error = error.localizedDescription }
                    }
                }.disabled(busy || !Security.matches(market.lowercased() + symbol) || model.list.stocks.contains { $0.id == market.lowercased() + symbol })
            }.disabled(busy)
            .navigationTitle("添加股票").navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("关闭") { dismiss() }.disabled(busy) }
            .interactiveDismissDisabled(busy)
        }
    }
}

private struct WidgetGuide: View {
    @ObservedObject var model: BoardModel
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            List {
                Section("小号 · 重点自选") {
                    if let first = model.list.widgetStocks.first { QuoteRow(stock: first, model: model, featured: true) }
                    else { Text("先在看板添加股票") }
                }
                Section("中号 · 最多三只自选股") {
                    ForEach(model.list.widgetStocks) { stock in
                        HStack { Text(stock.name); Spacer(); Text(model.quotes[stock.id]?.priceText ?? "—").monospacedDigit() }
                    }
                }
                Section("添加到主屏幕") {
                    Text("长按 iPhone 主屏幕空白处，进入编辑并添加小组件。搜索「观研」，选择尺寸后添加。")
                    Text("小组件保留行情时间，由 iOS 安排刷新。轻点股票即可打开前台看板，按 3 秒目标间隔获取最新行情。")
                }
            }.navigationTitle("主屏幕小组件").navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("完成") { dismiss() } }
        }
    }
}

private struct QuoteTrace: View {
    let samples: [Tick]
    var body: some View {
        let prices = samples.map(\.price)
        let low = prices.min() ?? 0
        let high = prices.max() ?? low
        Canvas { context, size in
            var path = Path()
            for (i, price) in prices.enumerated() {
                let y = high == low ? 0.5 : (high - price) / (high - low)
                let point = CGPoint(x: Double(i) / Double(max(1,prices.count - 1)) * size.width, y: 2 + y * (size.height - 4))
                if i == 0 { path.move(to: point) } else { path.addLine(to: point) }
            }
            context.stroke(path, with: .color(.blue), lineWidth: 1.8)
        }.frame(height: 32).accessibilityLabel("最近报价走势")
    }
}
