import Foundation
import WidgetKit

// A small loadable bundle. `BloodBar widget-sync` loads it in a short-lived copy, so the menu app never holds Swift or
// WidgetKit. macOS takes a reload request only from the app that contains the widget, which that copy is.

@objc(BloodBarWidgetSync)
final class WidgetSync: NSObject {
    /// 0 when the widget has these figures, 1 when they could not be written, 2 when this build may not share any.
    @objc(publish:figures:) static func publish(_ text: NSString, figures: NSString) -> Int {
        guard let copy = SharedCopy() else { return 2 }
        // Before the redraw. When this one fails, the quotas still go out.
        let before = copy.figures()
        let whole = try? copy.write(figures: Data((figures as String).utf8))
        guard let change = try? copy.write(Data((text as String).utf8)) else { return 1 }
        // Only the large size of the first widget reads the figures.
        let large = whole == .visible && placed().contains { $0.kind == "BloodBarQuotas" && $0.family == .systemLarge }
        let kinds = WidgetData.redrawn(quotas: change, figures: whole ?? .none, money: copy.figures().map { now in before.map(now.costsLike) != true } ?? false, large: large)
        if !kinds.isEmpty {
            for kind in kinds { WidgetCenter.shared.reloadTimelines(ofKind: kind) }
            // The request leaves on a connection of its own. An answer to a second one means that the first is out.
            _ = placed()
        }
        return whole == nil ? 1 : 0
    }

    /// The widgets on the desktop, or none when macOS does not answer.
    private static func placed() -> [WidgetInfo] {
        let answered = DispatchSemaphore(value: 0)
        var all: [WidgetInfo] = []
        WidgetCenter.shared.getCurrentConfigurations { all = (try? $0.get()) ?? []; answered.signal() }
        let end = Date() + 10
        while answered.wait(timeout: .now()) == .timedOut {
            if Date() >= end { return [] }
            RunLoop.current.run(until: Date() + 0.05)
        }
        return all
    }
}
