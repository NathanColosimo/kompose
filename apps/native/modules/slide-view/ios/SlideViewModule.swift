import ExpoModulesCore
import UIKit

public class SlideViewModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SlideView")

    View(SlideView.self) {
      Prop("slideMs") { (view: SlideView, ms: Double) in
        view.slideMs = ms
      }

      OnViewDidUpdateProps { (view: SlideView) in
        view.slideIfMoved()
      }
    }
  }
}

/// Slides to a new `transform` as iOS slides its own views: it is there at
/// once, and only its picture moves. iOS places a bar's buttons by where a
/// view is, so in a view moved frame by frame they were placed for somewhere
/// on the way.
class SlideView: ExpoView {
  /// 0 moves it at once.
  var slideMs: Double = 0
  /// Where it was, and where its picture was, as React moved it.
  private var from: (place: CATransform3D, picture: CATransform3D)?

  override func action(for layer: CALayer, forKey event: String) -> CAAction? {
    if event == "transform" {
      from = (layer.transform, (layer.presentation() ?? layer).transform)
    }
    return super.action(for: layer, forKey: event)
  }

  func slideIfMoved() {
    defer { self.from = nil }
    guard let from, let superview else { return }
    if superview.bounds.intersects(frame) {
      // iOS works out what covers a view, and lays out its bars, as the view
      // changes size; not as it is moved.
      let size = bounds.size
      bounds.size.height += 1
      bounds.size = size
    } else {
      // It leaves the screen. iOS lays out its bars again as its keyboard goes:
      // done here, where it was. Laid out for off the screen, the buttons were
      // on top of its words.
      let place = layer.transform
      layer.transform = from.place
      endEditing(true)
      layoutIfNeeded()
      layer.transform = place
    }
    guard slideMs > 0, window != nil, !UIAccessibility.isReduceMotionEnabled else {
      layer.removeAnimation(forKey: "slide")
      return
    }
    let slide = CABasicAnimation(keyPath: "transform")
    slide.fromValue = from.picture
    slide.duration = slideMs / 1000
    // From rest to rest, beside what stays.
    slide.timingFunction = CAMediaTimingFunction(controlPoints: 0.4, 0, 0.2, 1)
    layer.add(slide, forKey: "slide")
  }
}
