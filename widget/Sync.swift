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
        let whole = (try? copy.write(figures: Data((figures as String).utf8))) != nil
        guard let change = try? copy.write(Data((text as String).utf8)) else { return 1 }
        if change == .visible {
            WidgetCenter.shared.reloadTimelines(ofKind: "BloodBarQuotas")
            // The request leaves on a connection of its own. An answer to a second one means that the first is out.
            let answered = DispatchSemaphore(value: 0)
            WidgetCenter.shared.getCurrentConfigurations { _ in answered.signal() }
            let end = Date() + 10
            while answered.wait(timeout: .now()) == .timedOut, Date() < end {
                RunLoop.current.run(until: Date() + 0.05)
            }
        }
        return whole ? 0 : 1
    }
}
