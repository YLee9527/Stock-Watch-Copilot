import XCTest

final class WatchlistTests: XCTestCase {
    func testDeepLinksAndWidgetOrdering() {
        var board = Watchlist.initial
        board.focus = "sh600519"
        XCTAssertEqual(board.widgetStocks.map(\.id),["sh600519","sz002463","sz300750"])
        XCTAssertEqual(Security.from(link: board.widgetStocks[0].link),"sh600519")
        XCTAssertNil(Security.from(link: URL(string:"guanyan-board://stock/other")!))
        board.stocks = []
        XCTAssertTrue(board.widgetStocks.isEmpty)
    }
    func testRealProviderFormatsRejectMissingPriceAndRetainTradeTime() {
        let id = "sz002463"
        for source in QuoteSource.allCases {
            var f = Array(repeating:"",count:33)
            f[source == .sina ? 0 : 1] = "沪电股份"
            f[3] = "90.24"; f[source == .sina ? 2 : 4] = "95.90"
            f[30] = source == .sina ? "2026-12-01" : "20261201150000"
            f[31] = "15:00:00"
            let prefix = source == .sina ? "var hq_str_" : "v_"
            func parse() -> [String:Tick] {
                let raw = prefix + id + "=\"" + f.joined(separator:source == .sina ? "," : "~") + "\";"
                return QuoteClient.parse(raw,allowed:[id],source:source)
            }
            XCTAssertEqual(parse()[id]?.price,90.24)
            XCTAssertEqual(parse()[id]?.timeText,"12-01 15:00:00")
            f[3] = "0"
            XCTAssertTrue(parse().isEmpty)
        }
    }
    func testSharedCacheNewestWinsAndProvidersAreIsolated() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at:url,withIntermediateDirectories:true)
        defer { try? FileManager.default.removeItem(at:url) }
        let store = SharedStore(directory:url)
        let stock = Watchlist.initial.stocks[0]
        func tick(_ second:Double) -> Tick { Tick(id:stock.id,name:stock.name,price:second,previousClose:1,tradeTime:Date(timeIntervalSince1970:second)) }
        try store.write([stock.id:tick(5)],"tencent-widget.json")
        try store.write([stock.id:tick(8)],"tencent-app.json")
        XCTAssertEqual(store.quotes(.tencent)[stock.id]?.price,8)
        XCTAssertTrue(store.quotes(.sina).isEmpty)
        var empty = Watchlist.initial; empty.stocks = []
        try store.write(empty,"board.json")
        XCTAssertTrue(store.board.stocks.isEmpty)
    }
}
