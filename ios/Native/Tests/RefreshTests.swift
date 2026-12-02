import XCTest

final class RefreshTests: XCTestCase {
    @MainActor
    func testThreeSecondPollingPreservesCachedQuotesAndStopsOnCancellation() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let success = expectation(description: "first result")
        let failure = expectation(description: "second request")
        let clock = ContinuousClock()
        var calls: [ContinuousClock.Instant] = []
        let stock = Watchlist.initial.stocks[0]
        let model = BoardModel(store: SharedStore(directory: dir)) { _, _ in
            calls.append(clock.now)
            if calls.count == 1 {
                success.fulfill()
                return [stock.id: Tick(id:stock.id,name:stock.name,price:91,previousClose:95,tradeTime:.now)]
            }
            failure.fulfill()
            throw MarketError.response
        }
        let task = Task { await model.poll() }
        defer { task.cancel() }
        await fulfillment(of:[success,failure],timeout:7,enforceOrder:true)
        await Task.yield()
        task.cancel()
        await task.value
        XCTAssertEqual(calls.count,2)
        XCTAssertGreaterThanOrEqual(calls[0].duration(to:calls[1]),.milliseconds(2950))
        XCTAssertEqual(model.quotes[stock.id]?.price,91)
        XCTAssertTrue(model.unavailable.contains(stock.id))
    }
}
