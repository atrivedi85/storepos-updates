import Foundation
import WebKit

/// Who is signed in and what they have (/api/my-access), and the sign-in cookies. The password is never seen or kept:
/// the website's own sign-in page does that. The app keeps a copy of the two sign-in cookies in the Keychain.
struct AccessAnswer {
    let code: Int               // 200, 401, or 0 = could not be reached
    var who = ""
    var name = ""
    var apps: [Tool] = []
}

@MainActor
enum Access {
    private static let service = "com.trivedipos.suite.session"
    private static let kept = ["ld_s", "ld_t"]          // sign-in, and "Trust this device"
    private static var store: WKHTTPCookieStore { WKWebsiteDataStore.default().httpCookieStore }

    private final class NoRedirect: NSObject, URLSessionTaskDelegate {
        func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection r: HTTPURLResponse, newRequest: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
    }
    private static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.httpShouldSetCookies = false
        c.timeoutIntervalForRequest = 15
        return URLSession(configuration: c, delegate: NoRedirect(), delegateQueue: nil)
    }()

    private static func cookies() async -> [HTTPCookie] {
        await store.allCookies().filter { $0.domain.lowercased().hasSuffix(Logic.host) }
    }

    private static func header(_ cookies: [HTTPCookie], path: String) -> String {
        cookies.filter { path.hasPrefix($0.path) }.map { "\($0.name)=\($0.value)" }.joined(separator: "; ")
    }

    private static func request(_ path: String, cookie: String) -> URLRequest {
        var r = URLRequest(url: URL(string: Logic.base + path)!)
        r.setValue(cookie, forHTTPHeaderField: "Cookie")
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("1", forHTTPHeaderField: "x-ld")
        return r
    }

    /// Puts the kept sign-in back if the web view lost its cookies.
    static func restore() async {
        let now = await cookies()
        for name in kept where !now.contains(where: { $0.name == name }) {
            guard let v = Keychain.get(service: service, account: name), valid(v) else { continue }
            let props: [HTTPCookiePropertyKey: Any] = [
                .name: name, .value: v, .domain: Logic.host, .path: "/", .secure: "TRUE",
                .expires: Date().addingTimeInterval(30 * 86400), .sameSitePolicy: HTTPCookieStringPolicy.sameSiteStrict,
                HTTPCookiePropertyKey("HttpOnly"): "TRUE",
            ]
            if let c = HTTPCookie(properties: props) { await store.setCookie(c) }
        }
    }

    private static func valid(_ v: String) -> Bool { v.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil }

    static func check() async -> AccessAnswer {
        let all = await cookies()
        guard all.contains(where: { $0.name == "ld_s" && !$0.value.isEmpty }) else { return AccessAnswer(code: 401) }
        guard let (data, resp) = try? await session.data(for: request("/api/my-access", cookie: header(all, path: "/api/my-access"))),
              let code = (resp as? HTTPURLResponse)?.statusCode else { return AccessAnswer(code: 0) }
        if code == 401 { return AccessAnswer(code: 401) }
        guard code == 200, let answer = parse(data) else { return AccessAnswer(code: 0) }
        for c in all where kept.contains(c.name) && valid(c.value) { Keychain.set(c.value, service: service, account: c.name) }
        return answer
    }

    nonisolated static func parse(_ data: Data) -> AccessAnswer? {
        guard let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let user = j["user"] as? [String: Any], let apps = j["apps"] as? [String: Any] else { return nil }
        func on(_ k: String) -> Bool { (apps[k] as? Bool) ?? ((apps[k] as? Int).map { $0 != 0 } ?? false) }
        let name = user["name"] as? String ?? ""
        let who = (user["email"] as? String ?? "") + "|" + (user["username"] as? String ?? "") + "|" + name
        return AccessAnswer(code: 200, who: who, name: name, apps: Logic.enabled(books: on("books"), pdf: on("pdf"), ai: on("ai"), aimedia: on("aimedia")))
    }

    /// "Mac: Ready / Busy" for Home, the same call the chip inside TrivediAI makes.
    static func gauge() async -> String {
        let all = await cookies()
        guard let (data, resp) = try? await session.data(for: request("/api/tai/load", cookie: header(all, path: "/api/tai/load"))),
              (resp as? HTTPURLResponse)?.statusCode == 200,
              let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return "" }
        return Logic.gaugeLine(online: j["online"] as? Bool ?? true, state: j["state"] as? String ?? "", busy: j["busy"] as? Int ?? 0, max: j["max"] as? Int ?? 3)
    }

    /// Ends the session on the website and on this device. "Trust this device" (ld_t) stays.
    static func signOut() async {
        let all = await cookies()
        for path in ["/api/logout", "/pdfstudio/api/logout"] {
            var r = request(path, cookie: header(all, path: path))
            r.httpMethod = "POST"
            r.setValue(Logic.base, forHTTPHeaderField: "Origin")
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
            r.httpBody = Data("{}".utf8)
            r.timeoutInterval = 8
            Task.detached { _ = try? await session.data(for: r) }
        }
        for c in all where c.name != "ld_t" { await store.deleteCookie(c) }
        Keychain.delete(service: service, account: "ld_s")
        await clearPageData()
    }

    /// Recent PDFs and drafts kept by the pages (cookies are handled separately).
    static func clearPageData() async {
        var types = WKWebsiteDataStore.allWebsiteDataTypes()
        types.remove(WKWebsiteDataTypeCookies)
        await WKWebsiteDataStore.default().removeData(ofTypes: types, modifiedSince: .distantPast)
    }
}
