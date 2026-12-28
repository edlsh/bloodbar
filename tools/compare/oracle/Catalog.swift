import CodexBarCore
import Foundation

// Prints CodexBar's names, window labels and pages for every provider, for tools/generate.mjs.
@main
enum Catalog {
    static func main() throws {
        var out: [[String: Any]] = []
        for d in ProviderDescriptorRegistry.all {
            let m = d.metadata
            out.append([
                "id": d.id.rawValue, "name": m.displayName, "labels": [m.sessionLabel, m.weeklyLabel, m.opusLabel ?? ""], "default_on": m.defaultEnabled,
                "dashboard": m.dashboardURL ?? "", "status": m.statusPageURL ?? m.statusLinkURL ?? "",
            ])
        }
        print(String(decoding: try JSONSerialization.data(withJSONObject: out, options: [.sortedKeys, .withoutEscapingSlashes]), as: UTF8.self))
    }
}
