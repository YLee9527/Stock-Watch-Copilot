import Foundation
import XCTest
@testable import StockWatchWidgetBridge

final class WidgetSnapshotReaderTests: XCTestCase {
    func testWidgetSupportsMediumAndLargeCardLayouts() {
        XCTAssertEqual(
            StockWatchWidgetPresentation.supportedFamilies,
            [.systemMedium, .systemLarge]
        )
        XCTAssertEqual(StockWatchWidgetPresentation.maximumStocks, 3)
        XCTAssertFalse(StockWatchWidgetPresentation.usesCardLayout(for: .systemMedium))
        XCTAssertTrue(StockWatchWidgetPresentation.usesCardLayout(for: .systemLarge))
    }

    func testReadsVersionOneAndExpiresFreshStock() throws {
        let data = try JSONSerialization.data(withJSONObject: [
            "version": 1,
            "generatedAt": 1_000,
            "stocks": [[
                "stockCardId": "card-1",
                "name": "测试股票",
                "market": "SH",
                "symbol": "600000",
                "price": 10.5,
                "changePercent": 1.2,
                "quoteUpdatedAt": 900,
                "stale": false,
                "freshnessValidUntil": 2_000
            ]]
        ])

        guard case let .ready(snapshot) = WidgetSnapshotReader.decode(data: data) else {
            return XCTFail("expected a version-one snapshot")
        }
        XCTAssertFalse(snapshot.stocks[0].isEffectivelyStale(at: 1_999))
        XCTAssertTrue(snapshot.stocks[0].isEffectivelyStale(at: 2_000))
    }

    func testRejectsUnsupportedVersionAndMalformedJson() throws {
        let unsupported = try JSONSerialization.data(withJSONObject: [
            "version": 2,
            "generatedAt": 1_000,
            "stocks": []
        ])
        XCTAssertEqual(
            WidgetSnapshotReader.decode(data: unsupported),
            .unavailable(.unsupportedVersion)
        )
        XCTAssertEqual(
            WidgetSnapshotReader.decode(data: Data("{".utf8)),
            .unavailable(.malformed)
        )
    }
}

final class WidgetBridgeWriterTests: XCTestCase {
    func testReloadsOnlyAfterSuccessfulAtomicWrite() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        var reloadCount = 0

        XCTAssertEqual(
            WidgetBridgeWriter.write(data: Data("snapshot".utf8), containerURL: directory) {
                reloadCount += 1
            },
            0
        )
        XCTAssertEqual(reloadCount, 1)
        XCTAssertEqual(
            try Data(contentsOf: directory.appendingPathComponent("widget-snapshot.json")),
            Data("snapshot".utf8)
        )

        XCTAssertEqual(
            WidgetBridgeWriter.write(data: Data(), containerURL: nil) { reloadCount += 1 },
            1
        )
        XCTAssertEqual(reloadCount, 1)
    }
}
