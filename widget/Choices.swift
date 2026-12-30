import AppIntents
import SwiftUI
import WidgetKit

// What the user can choose in a widget. The lists come from figures.json, so they have exactly the accounts that are on.
// The name is read again each time, because a choice that macOS saved may still hold an old one. That is an assumption, which only a
// signed build can confirm. A choice stays when its account is turned off for a while.

extension Figures {
    static func shared() -> Figures? { SharedCopy()?.figures() }

    func account(_ id: String) -> FigureAccount? { accounts.first { $0.id == id } }
    /// The providers that are on, in menu order, each once.
    var providers: [(id: String, name: String)] {
        var seen = Set<String>()
        return accounts.filter { seen.insert($0.provider).inserted }.map { ($0.provider, $0.name) }
    }
}

struct AccountChoice: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Account"
    static let defaultQuery = AccountChoices()
    let id: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(Self.name(id, in: .shared()))") }

    static func name(_ id: String, in all: Figures?) -> String { all?.account(id)?.title ?? "Account that is not in the list" }
}
struct AccountChoices: EntityQuery {
    func entities(for ids: [String]) async throws -> [AccountChoice] { ids.map(AccountChoice.init) }
    func suggestedEntities() async throws -> [AccountChoice] { (Figures.shared()?.accounts ?? []).map { AccountChoice(id: $0.id) } }
}
struct ChooseAccount: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Account"
    static let description = IntentDescription("Choose the provider or account that the widget shows.")
    @Parameter(title: "Account") var account: AccountChoice?
}

struct ProviderChoice: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Provider"
    static let defaultQuery = ProviderChoices()
    let id: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(Self.name(id, in: .shared()))") }

    static func name(_ id: String, in all: Figures?) -> String { all?.providers.first { $0.id == id }?.name ?? "Provider that is not in the list" }
}
struct ProviderChoices: EntityQuery {
    func entities(for ids: [String]) async throws -> [ProviderChoice] { ids.map(ProviderChoice.init) }
    func suggestedEntities() async throws -> [ProviderChoice] { (Figures.shared()?.providers ?? []).map { ProviderChoice(id: $0.id) } }
}
struct ChooseProvider: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Provider"
    static let description = IntentDescription("Choose the provider whose accounts the widget shows.")
    @Parameter(title: "Provider") var provider: ProviderChoice?
}

/// A click on an arrow. macOS runs it in the widget's own process and then redraws only that widget, but all Switchers share the page.
struct TurnPage: AppIntent {
    static let title: LocalizedStringResource = "Show Account"
    static let isDiscoverable = false
    @Parameter(title: "Account") var account: String
    init() {}
    init(_ account: String) { self.account = account }
    func perform() async throws -> some IntentResult {
        SharedCopy()?.turn(to: account)
        WidgetCenter.shared.reloadTimelines(ofKind: "BloodBarSwitch")
        return .result()
    }
}

/// Where the switcher is among all accounts that are on.
struct Pager: Equatable {
    let shown: FigureAccount
    let place: Int
    let count: Int
    let previous: String
    let next: String

    /// Starts at the first account, also when the one that was shown is off now. Both arrows go around at the ends.
    init?(_ all: Figures, at id: String?) {
        guard !all.accounts.isEmpty else { return nil }
        let n = all.accounts.count
        let i = all.accounts.firstIndex { $0.id == id } ?? 0
        shown = all.accounts[i]
        place = i + 1
        count = n
        previous = all.accounts[(i + n - 1) % n].id
        next = all.accounts[(i + 1) % n].id
    }
}

extension SharedCopy {
    private var pageFile: URL { folder.appendingPathComponent("page.txt") }
    func page() -> String? { contents(of: pageFile, most: 320).flatMap { String(data: $0, encoding: .utf8) } }
    func turn(to id: String) { if id.utf8.count <= 320 { try? replace(pageFile, with: Data(id.utf8)) } }
}
