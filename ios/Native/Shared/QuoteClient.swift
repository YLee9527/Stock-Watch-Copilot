import Foundation
import CoreFoundation

enum MarketError: LocalizedError {
    case response, empty
    var errorDescription: String? { self == .empty ? "行情源暂未返回有效报价" : "行情请求失败" }
}

enum QuoteClient {
    static let batchSize = 60
    static func decoded(_ data: Data, preferGB: Bool = false) throws -> String {
        let gb = CFStringConvertEncodingToNSStringEncoding(CFStringEncoding(CFStringEncodings.GB_18030_2000.rawValue))
        let legacy = String.Encoding(rawValue: gb)
        for encoding in preferGB ? [legacy, .utf8] : [.utf8, legacy] {
            if let text = String(data: data, encoding: encoding) { return text }
        }
        throw MarketError.response
    }

    static func fetch(_ stocks: [Security], source: QuoteSource) async throws -> [String: Tick] {
        let ids = stocks.map(\.id)
        guard !ids.isEmpty, ids.allSatisfy(Security.matches), ids.count <= batchSize else { throw MarketError.empty }
        let prefix = source == .tencent ? "https://qt.gtimg.cn/q=" : "https://hq.sinajs.cn/list="
        var req = URLRequest(url: URL(string: prefix + ids.joined(separator: ","))!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 6)
        req.setValue("https://finance.sina.com.cn/", forHTTPHeaderField: "Referer")
        req.setValue("Mozilla/5.0", forHTTPHeaderField: "User-Agent")
        let (data,res) = try await URLSession.shared.data(for: req)
        guard let http = res as? HTTPURLResponse, http.statusCode == 200 else { throw MarketError.response }
        let results = parse(try decoded(data, preferGB: true), allowed: Set(ids), source: source)
        if results.isEmpty { throw MarketError.empty }
        return results
    }

    static func parse(_ text: String, allowed: Set<String>, source: QuoteSource) -> [String: Tick] {
        var result: [String: Tick] = [:]
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: "Asia/Shanghai")
        formatter.dateFormat = source == .tencent ? "yyyyMMddHHmmss" : "yyyy-MM-dd HH:mm:ss"
        formatter.isLenient = false
        for line in text.components(separatedBy: ";") {
            let pair = line.trimmingCharacters(in: .whitespacesAndNewlines).components(separatedBy: "=\"")
            let prefix = source == .tencent ? "v_" : "var hq_str_"
            guard pair.count == 2, pair[0].hasPrefix(prefix) else { continue }
            let id = String(pair[0].dropFirst(prefix.count))
            guard allowed.contains(id) else { continue }
            let f = pair[1].trimmingCharacters(in: CharacterSet(charactersIn: "\"\r\n")).components(separatedBy: source == .tencent ? "~" : ",")
            guard f.count >= (source == .tencent ? 31 : 32) else { continue }
            let name = f[source == .tencent ? 1 : 0]
            let stamp = source == .tencent ? f[30] : f[30] + " " + f[31]
            guard !name.isEmpty, let price = Double(f[3]), price.isFinite, price > 0,
                  let previous = Double(f[source == .tencent ? 4 : 2]), previous.isFinite, previous > 0,
                  let date = formatter.date(from: stamp) else { continue }
            result[id] = Tick(id: id, name: name, price: price, previousClose: previous, tradeTime: date)
        }
        return result
    }
}
