import SwiftUI
import WebKit

struct StockInformation: UIViewRepresentable {
    let stock: Security
    func makeCoordinator() -> Coordinator { Coordinator(stock) }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .page, name: "market")
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        if let page = Bundle.main.url(forResource: "stock", withExtension: "html") {
            web.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
        }
        return web
    }
    func updateUIView(_ web: WKWebView, context: Context) {}
    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "market", contentWorld: .page)
        coordinator.session.invalidateAndCancel()
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
        let stock: Security
        let session = URLSession(configuration: .ephemeral, delegate: MarketRedirects(), delegateQueue: nil)
        init(_ stock: Security) { self.stock = stock }
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            webView.callAsyncJavaScript("window.startStock(market,symbol)", arguments: ["market":stock.market,"symbol":stock.symbol], in: nil, in: .page) { _ in }
        }
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { decisionHandler(.cancel); return }
            if action.navigationType == .linkActivated && url.scheme == "https" {
                decisionHandler(.cancel); UIApplication.shared.open(url); return
            }
            decisionHandler(action.navigationType == .other && url.isFileURL && url == Bundle.main.url(forResource: "stock", withExtension: "html") ? .allow : .cancel)
        }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
            guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.isFileURL == true,
                  let body = message.body as? [String: Any], let raw = body["url"] as? String,
                  let url = URL(string: raw), MarketRedirects.allowed(url) else {
                replyHandler(nil, "不支持的信息源"); return
            }
            var request = URLRequest(url: url, timeoutInterval: 6)
            for field in body["headers"] as? [[String:String]] ?? [] {
                if let name = field["name"], ["Referer","User-Agent"].contains(name) { request.setValue(field["value"], forHTTPHeaderField: name) }
            }
            Task {
                do {
                    let (data,res) = try await session.data(for: request)
                    guard let http = res as? HTTPURLResponse else { throw MarketError.response }
                    let text = try QuoteClient.decoded(data, preferGB: res.textEncodingName?.lowercased().hasPrefix("gb") == true)
                    replyHandler(["text":text,"statusCode":http.statusCode], nil)
                } catch { replyHandler(nil,error.localizedDescription) }
            }
        }
    }
}

private final class MarketRedirects: NSObject, URLSessionTaskDelegate {
    static let hosts: Set<String> = ["web.ifzq.gtimg.cn","vip.stock.finance.sina.com.cn","stock.finance.sina.com.cn","np-listapi.eastmoney.com","np-anotice-stock.eastmoney.com","reportapi.eastmoney.com","proxy.finance.qq.com","news.10jqka.com.cn","stockpage.10jqka.com.cn"]
    static func allowed(_ url: URL) -> Bool {
        url.scheme == "https" && hosts.contains(url.host ?? "") && url.user == nil && url.password == nil && (url.port ?? 443) == 443
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(request.url.map(Self.allowed) == true ? request : nil)
    }
}
