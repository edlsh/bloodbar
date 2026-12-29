import Foundation
import WidgetKit

// A small loadable bundle. `BloodBar widget-sync` loads it in a short-lived copy, so the menu app never holds Swift or
// WidgetKit. macOS takes a reload request only from the app that contains the widget, which that copy is.

@objc(BloodBarWidgetSync)
final class WidgetSync: NSObject {
    /// 0 when the widget has these figures, 1 when they could not be written, 2 when this build may not share any.
    @objc(publish:) static func publish(_ text: NSString) -> Int {
        guard let copy = SharedCopy() else { return 2 }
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
        return 0
    }
}
