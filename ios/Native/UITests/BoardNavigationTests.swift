import XCTest

final class BoardNavigationTests: XCTestCase {
    func testWidgetLinkOpensMatchingInformationAndReturnsToBoard() throws {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.navigationBars["自选看板"].waitForExistence(timeout: 15))
        XCUIDevice.shared.system.open(URL(string: "guanyan-board://stock/sh600519")!)
        XCTAssertTrue(app.navigationBars["贵州茅台"].waitForExistence(timeout: 12))
        XCTAssertTrue(app.descendants(matching: .any).matching(identifier: "新闻资讯").firstMatch.waitForExistence(timeout: 12))
        app.descendants(matching: .any).matching(identifier: "公司公告").firstMatch.tap()
        XCTAssertTrue(app.descendants(matching: .any).matching(identifier: "研究报告").firstMatch.exists)
        app.navigationBars.buttons.element(boundBy: 0).tap()
        XCTAssertTrue(app.navigationBars["自选看板"].waitForExistence(timeout: 8))
    }
}
