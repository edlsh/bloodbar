@testable import CodexBarCore
import Foundation
import ObjectiveC

// Runs CodexBar's own fetch code against recorded answers. Development tool for tools/compare.
struct Pair: Codable { let name: String; let value: String }
struct CaseReply: Codable { let matches: String; let status: Int; let body: String; let url: String; let error: String; let bytes: String?; let headers: [Pair] }
struct Case: Codable {
    let provider: String
    let mode: String
    let config: String
    let env: [Pair]
    let replies: [CaseReply]
    let files: [Pair]
}
nonisolated(unsafe) var current: [CaseReply] = []
nonisolated(unsafe) var seen: [[String: Any]] = []
let lock = NSLock()

final class Stub: URLProtocol, @unchecked Sendable {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        var body = self.request.httpBody ?? Data()
        if let s = self.request.httpBodyStream {
            s.open()
            var buf = [UInt8](repeating: 0, count: 65536)
            while s.hasBytesAvailable { let n = s.read(&buf, maxLength: buf.count); if n <= 0 { break }; body.append(contentsOf: buf[0..<n]) }
            s.close()
        }
        let url = self.request.url!.absoluteString
        let method = self.request.httpMethod ?? "GET"
        let headers = (self.request.allHTTPHeaderFields ?? [:]).map { "\($0.key.lowercased()): \($0.value)" }.sorted()
        lock.lock()
        seen.append(["method": method, "url": url, "headers": headers, "body": String(data: body, encoding: .utf8) ?? "base64:" + body.base64EncodedString()])
        let reply = current.first { "\(method) \(url)".contains($0.matches) }
        lock.unlock()
        guard let reply, reply.error.isEmpty else {
            self.client?.urlProtocol(self, didFailWithError: URLError(reply?.error == "timeout" ? .timedOut : .notConnectedToInternet))
            return
        }
        var fields: [String: String] = [:]
        for h in reply.headers { fields[h.name] = h.value }
        let response = HTTPURLResponse(url: URL(string: reply.url) ?? self.request.url!, statusCode: reply.status, httpVersion: "HTTP/1.1", headerFields: fields)!
        self.client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        self.client?.urlProtocol(self, didLoad: reply.bytes.flatMap { $0.isEmpty ? nil : Data(base64Encoded: $0) } ?? Data(reply.body.utf8))
        self.client?.urlProtocolDidFinishLoading(self)
    }
}
extension URLSessionConfiguration {
    @objc class func stubbedEphemeral() -> URLSessionConfiguration { let c = self.stubbedEphemeral(); c.protocolClasses = [Stub.self]; return c }
    @objc class func stubbedDefault() -> URLSessionConfiguration { let c = self.stubbedDefault(); c.protocolClasses = [Stub.self]; return c }
}
func swap(_ a: Selector, _ b: Selector) {
    method_exchangeImplementations(class_getClassMethod(URLSessionConfiguration.self, a)!, class_getClassMethod(URLSessionConfiguration.self, b)!)
}
func ms(_ d: Date?) -> Any { d.map { ($0.timeIntervalSince1970 * 1000).rounded() } ?? NSNull() }
func opt(_ x: Any?) -> Any { x ?? NSNull() }
func window(_ w: RateWindow?) -> Any {
    guard let w, !w.isSyntheticPlaceholder else { return NSNull() }
    // The port formats reset times when it shows them.
    let plain = w.resetsAt.map { [UsageFormatter.resetDescription(from: $0), "Resets " + UsageFormatter.resetDescription(from: $0)].contains(w.resetDescription ?? "") } ?? false
    return ["usedPercent": w.usedPercent, "windowMinutes": opt(w.windowMinutes), "resetsAt": ms(w.resetsAt), "resetDescription": plain ? NSNull() : opt(w.resetDescription)] as [String: Any]
}
// CodexBar's menu writes this next to a quota that the weekly limit blocks. The port keeps the words with the quota.
func extra(_ e: NamedRateWindow) -> [String: Any] {
    var w = window(e.window)
    if e.isBlockedByWeeklyLimit, var fields = w as? [String: Any] { fields["resetDescription"] = "Weekly limit reached"; w = fields }
    return ["id": e.id, "title": e.title, "window": w, "usageKnown": e.usageKnown]
}
func shown(_ u: UsageSnapshot) -> [String: Any] {
    var out: [String: Any] = ["primary": window(u.primary), "secondary": window(u.secondary), "tertiary": window(u.tertiary)]
    out["extraWindows"] = (u.extraRateWindows ?? []).map(extra)
    if let c = u.providerCost { out["cost"] = ["used": c.used, "limit": c.limit, "currency": c.currencyCode, "period": opt(c.period), "resetsAt": ms(c.resetsAt), "balance": opt(c.balance)] as [String: Any] }
    if let i = u.identity { out["identity"] = ["email": opt(i.accountEmail), "organization": opt(i.accountOrganization), "loginMethod": opt(i.loginMethod)] as [String: Any] }
    out["details"] = u.details.map { s in
        ["title": opt(s.title), "rows": s.rows.map { ["label": $0.label, "value": $0.value, "secondaryValue": opt($0.secondaryValue)] as [String: Any] }] as [String: Any]
    }
    // Everything else the provider reports on cards of its own.
    if let data = try? JSONEncoder().encode(u), let all = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
        let known: Set<String> = ["primary", "secondary", "tertiary", "extraRateWindows", "providerCost", "identity", "details", "updatedAt", "dataConfidence", "accountEmail", "accountOrganization", "loginMethod"]
        out["more"] = all.filter { !known.contains($0.key) }
    }
    return out
}

@main
enum Oracle {
    static func main() async throws {
        KeychainAccessGate.isDisabled = true
        swap(#selector(getter: URLSessionConfiguration.ephemeral), #selector(URLSessionConfiguration.stubbedEphemeral))
        swap(#selector(getter: URLSessionConfiguration.default), #selector(URLSessionConfiguration.stubbedDefault))
        URLProtocol.registerClass(Stub.self)
        let home = ProcessInfo.processInfo.environment["HOME"]!
        while let line = readLine(strippingNewline: true) {
            guard let c = try? JSONDecoder().decode(Case.self, from: Data(line.utf8)), let id = UsageProvider(rawValue: c.provider) else { print("= {\"kind\":\"bad-case\"}"); continue }
            lock.withLock { current = c.replies; seen = [] }
            var written: [URL] = []
            for f in c.files {
                let url = URL(fileURLWithPath: home).appendingPathComponent(f.name)
                try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
                try Data(f.value.utf8).write(to: url)
                if f.name.hasPrefix("bin/") { chmod(url.path, 0o755) }
                written.append(url)
            }
            var env = ["HOME": home, "PATH": "\(home)/bin:/usr/bin:/bin", "CODEXBAR_DISABLE_KEYCHAIN_ACCESS": "1"]
            for e in c.env { env[e.name] = e.value.replacingOccurrences(of: "$HOME", with: home) }
            let config = try? JSONDecoder().decode(ProviderConfig.self, from: Data(c.config.utf8))
            env = ProviderConfigEnvironment.applyAPIKeyOverride(base: env, provider: id, config: config)
            let descriptor = ProviderDescriptorRegistry.descriptor(for: id)
            var settings: ProviderSettingsSnapshot?
            if let s = descriptor.settingsSection.credentialContribution(context: ProviderCredentialSettingsContext(config: config, account: nil)) { settings = ProviderSettingsSnapshot(contributions: [s]) }
            let browsers = BrowserDetection(homeDirectory: home, cacheTTL: 0)
            let context = ProviderFetchContext(
                runtime: .cli, sourceMode: ProviderSourceMode(rawValue: c.mode) ?? .auto, includeCredits: true, webTimeout: 5, webDebugDumpHTML: false, verbose: false, env: env, settings: settings,
                fetcher: UsageFetcher(environment: env), claudeFetcher: ClaudeUsageFetcher(browserDetection: browsers), browserDetection: browsers)
            let outcome = await descriptor.fetchPlan.fetchOutcome(context: context, provider: id)
            var out: [String: Any] = [:]
            switch outcome.result {
            case let .success(r): out["snapshot"] = shown(r.usage)
                if let k = r.credits { out["credits"] = ["remaining": k.remaining] }
            case let .failure(e): out["kind"] = "error"; out["message"] = e.localizedDescription; out["detail"] = "\(type(of: e))"
            }
            out["seen"] = lock.withLock { seen }
            for u in written { try? FileManager.default.removeItem(at: u) }
            print("= " + String(decoding: (try? JSONSerialization.data(withJSONObject: out, options: [.fragmentsAllowed])) ?? Data("{\"kind\":\"unprintable\"}".utf8), as: UTF8.self))
            fflush(stdout)
        }
    }
}
