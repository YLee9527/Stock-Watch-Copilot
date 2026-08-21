import Foundation
import WidgetKit

private let appGroupIdentifier = "53SR5957F4.stockwatch.copilot.pro"
private let snapshotFilename = "widget-snapshot.json"
private let widgetKind = "StockWatchWidget"

enum WidgetBridgeWriter {
    static func write(
        data: Data,
        containerURL: URL?,
        reload: () -> Void
    ) -> Int32 {
        guard let containerURL else {
            return 1
        }

        let fileManager = FileManager.default
        let destination = containerURL.appendingPathComponent(snapshotFilename, isDirectory: false)
        let temporary = containerURL.appendingPathComponent(".widget-snapshot-\(UUID().uuidString).tmp", isDirectory: false)

        do {
            try data.write(to: temporary, options: [.atomic])
            if fileManager.fileExists(atPath: destination.path) {
                _ = try fileManager.replaceItemAt(
                    destination,
                    withItemAt: temporary,
                    backupItemName: nil,
                    options: [.usingNewMetadataOnly]
                )
            } else {
                try fileManager.moveItem(at: temporary, to: destination)
            }
            reload()
            return 0
        } catch {
            try? fileManager.removeItem(at: temporary)
            return 2
        }
    }
}

@_cdecl("stockwatch_write_widget_snapshot")
public func stockwatchWriteWidgetSnapshot(
    bytes: UnsafePointer<UInt8>?,
    length: Int
) -> Int32 {
    guard let bytes, length >= 0 else {
        return 2
    }

    let data = Data(bytes: bytes, count: length)
    let containerURL = FileManager.default.containerURL(
        forSecurityApplicationGroupIdentifier: appGroupIdentifier
    )
    return WidgetBridgeWriter.write(data: data, containerURL: containerURL) {
        WidgetCenter.shared.reloadTimelines(ofKind: widgetKind)
    }
}
