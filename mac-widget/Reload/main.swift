// Only Swift code inside the app bundle can ask macOS to redraw a widget, so Electron runs this helper.
import Foundation
import WidgetKit

WidgetCenter.shared.reloadAllTimelines()
// The request is sent in the background: wait for a reply before exiting
WidgetCenter.shared.getCurrentConfigurations { _ in exit(0) }
RunLoop.main.run(until: Date().addingTimeInterval(5))
