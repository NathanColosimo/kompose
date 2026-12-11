import SwiftUI
import WidgetKit

@main
struct KomposeWidgets: WidgetBundle {
  var body: some Widget {
    UpNextWidget()
    NowWidget()
    TodayWidget()
    PlanWidget()
    QuickAddWidget()
  }
}
