import WidgetKit

enum StockWatchWidgetPresentation {
    static let maximumStocks = 3
    static let supportedFamilies: [WidgetFamily] = [.systemMedium, .systemLarge]

    static func usesCardLayout(for family: WidgetFamily) -> Bool {
        family == .systemLarge
    }
}
