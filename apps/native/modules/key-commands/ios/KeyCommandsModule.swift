import ExpoModulesCore
import UIKit

/// A shortcut as JS describes it.
struct KeyCommandRecord: Record {
  @Field var id: String = ""
  /// A character, or "left", "right", "up", "down" or "escape".
  @Field var input: String = ""
  /// Any of "command", "shift", "option" and "control".
  @Field var modifiers: [String] = []
  /// Shown in the list a held Command key brings up.
  @Field var title: String = ""
  /// Left out of that list.
  @Field var hidden: Bool = false
  /// Answered while a field is typed in too, though it has no modifier:
  /// the command palette's arrows and Esc.
  @Field var typing: Bool = false
  /// The menu bar's menu it is in: "file", "edit", "view" or "go"; or
  /// "settings", the app menu's Settings item. Left out, it is only a key.
  @Field var menu: String? = nil
  /// Shown with a checkmark in the menu bar: the view that is on.
  @Field var checked: Bool = false
}

/// An item of a block's menu.
struct MenuItemRecord: Record {
  @Field var id: String = ""
  @Field var title: String = ""
  /// An SF Symbol's name.
  @Field var icon: String? = nil
  @Field var destructive: Bool = false
}

/// Where a menu comes from, in the menu view's points: iOS opens it out of
/// this rectangle, over it, below it where there is room, else above.
struct MenuSourceRecord: Record {
  @Field var x: Double = 0
  @Field var y: Double = 0
  @Field var width: Double = 0
  @Field var height: Double = 0
}

public class KeyCommandsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("KeyCommands")

    View(KeyCommandsView.self) {
      Events("onCommand")

      Prop("commands") { (view: KeyCommandsView, commands: [KeyCommandRecord]) in
        view.commands = commands
      }
    }

    View(BlockMenuView.self) {
      Events("onSelect", "onDismiss")

      Prop("items") { (view: BlockMenuView, items: [MenuItemRecord]) in
        view.items = items
      }

      Prop("title") { (view: BlockMenuView, title: String?) in
        view.title = title ?? ""
      }

      AsyncFunction("present") { (view: BlockMenuView, from: MenuSourceRecord?) in
        view.present(from.map { CGRect(x: $0.x, y: $0.y, width: $0.width, height: $0.height) })
      }.runOnQueue(.main)

      AsyncFunction("dismiss") { (view: BlockMenuView) in
        view.dismiss()
      }.runOnQueue(.main)
    }
  }
}

/// Wraps the app's content and answers its keyboard shortcuts. UIKit asks
/// each responder from the focused one up for its shortcuts, so this view
/// takes focus itself whenever nothing else has it; a text field it holds
/// still reaches it, being inside it.
class KeyCommandsView: ExpoView {
  let onCommand = EventDispatcher()
  var commands: [KeyCommandRecord] = [] {
    didSet {
      if window != nil, #available(iOS 26.0, *) {
        MainMenu.show(commands, from: self)
      }
    }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    for name in [UITextField.textDidEndEditingNotification, UITextView.textDidEndEditingNotification] {
      NotificationCenter.default.addObserver(
        self, selector: #selector(takeFocusSoon), name: name, object: nil)
    }
  }

  override var canBecomeFirstResponder: Bool { true }

  // Holding the focus must not bring up a keyboard: with none of its own,
  // iOS shows the software keyboard for it whenever a menu opens.
  private let noKeyboard = UIView(frame: .zero)
  override var inputView: UIView? { noKeyboard }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    takeFocusSoon()
    // The menu bar has the workspace's commands while it is drawn.
    if #available(iOS 26.0, *) {
      MainMenu.show(window == nil ? [] : commands, from: self)
    }
  }

  /// After a field lets go of the focus, unless another field took it.
  @objc private func takeFocusSoon() {
    DispatchQueue.main.async { [weak self] in
      guard let self, self.window != nil, !Self.isTyping() else { return }
      self.becomeFirstResponder()
    }
  }

  override var keyCommands: [UIKeyCommand]? {
    // A key without a modifier is the text field's while one is typed in.
    let typing = Self.isTyping()
    return commands.compactMap { command in
      // A command in the menu bar is answered there.
      if command.menu != nil, #available(iOS 26.0, *) {
        return nil
      }
      if typing && Self.flags(command.modifiers).isEmpty && !command.typing {
        return nil
      }
      return Self.keyCommand(command)
    }
  }

  static func keyCommand(_ command: KeyCommandRecord) -> UIKeyCommand {
    let key = UIKeyCommand(
      title: command.title,
      action: #selector(KeyCommandsView.run(_:)),
      input: input(command.input),
      modifierFlags: flags(command.modifiers),
      propertyList: command.id
    )
    key.discoverabilityTitle = command.title
    if command.hidden {
      key.attributes = .hidden
    }
    key.wantsPriorityOverSystemBehavior = true
    if command.checked {
      key.state = .on
    }
    return key
  }

  @objc func run(_ sender: UIKeyCommand) {
    if let id = sender.propertyList as? String {
      onCommand(["id": id])
    }
  }

  private static func flags(_ names: [String]) -> UIKeyModifierFlags {
    var flags: UIKeyModifierFlags = []
    for name in names {
      switch name {
      case "command": flags.insert(.command)
      case "shift": flags.insert(.shift)
      case "option": flags.insert(.alternate)
      case "control": flags.insert(.control)
      default: break
      }
    }
    return flags
  }

  private static func input(_ name: String) -> String {
    switch name {
    case "left": return UIKeyCommand.inputLeftArrow
    case "right": return UIKeyCommand.inputRightArrow
    case "up": return UIKeyCommand.inputUpArrow
    case "down": return UIKeyCommand.inputDownArrow
    case "escape": return UIKeyCommand.inputEscape
    default: return name
    }
  }

  /// Whether a text field or text view has the focus.
  private static func isTyping() -> Bool {
    FocusedResponder.find() is UITextInput
  }
}

/// The menu bar's Kompose commands, in iPadOS's File, Edit and View menus,
/// a Go menu after View, and the app menu's Settings. A menu item's action
/// goes up the responder chain from the focused responder to the
/// `KeyCommandsView` around it, as its keys do.
@available(iOS 26.0, *)
@MainActor
private enum MainMenu {
  static var shown: [KeyCommandRecord] = []
  static var configured = false
  /// The view whose commands are shown. Another (the palette's, with no
  /// menu commands) leaves them as they are.
  static weak var owner: KeyCommandsView?

  static func show(_ commands: [KeyCommandRecord], from view: KeyCommandsView) {
    let next = commands.filter { $0.menu != nil }
    if next.isEmpty && owner !== view {
      return
    }
    owner = next.isEmpty ? nil : view
    // Rebuilt when a title or a checkmark changes too ("Hide Sidebar",
    // the view that is on).
    func signature(_ commands: [KeyCommandRecord]) -> [String] {
      commands.map { "\($0.id) \($0.title) \($0.checked)" }
    }
    if signature(next) == signature(shown) && configured {
      return
    }
    shown = next
    if configured {
      UIMainMenuSystem.shared.setNeedsRebuild()
      return
    }
    configured = true
    let configuration = UIMainMenuSystem.Configuration()
    // No text is formatted: Format's Bold and Font had nothing to act on.
    configuration.textFormattingPreference = .removed
    // Kompose's own sidebar and inspector: the system's items for them had
    // nothing to act on, and took the sidebar's ⌃⌘S.
    configuration.sidebarPreference = .removed
    configuration.inspectorPreference = .removed
    configuration.toolbarPreference = .removed
    // Kompose's File and Edit items: the system's New Window (one window
    // only), document, print and find items had nothing to act on, and
    // their ⌘N and ⌘F left Kompose's own groups out of the menus.
    configuration.newScenePreference = .removed
    configuration.documentPreference = .removed
    configuration.printingPreference = .removed
    configuration.findingPreference = .removed
    UIMainMenuSystem.shared.setBuildConfiguration(configuration) { builder in
      build(builder)
    }
  }

  private static func build(_ builder: UIMenuBuilder) {
    func items(_ menu: String) -> [UIKeyCommand] {
      shown.filter { $0.menu == menu }.map(KeyCommandsView.keyCommand)
    }
    func group(_ menu: String) -> UIMenu {
      UIMenu(
        identifier: UIMenu.Identifier("com.nathancolosimo.kompose.\(menu)"),
        options: .displayInline, children: items(menu))
    }
    if !items("file").isEmpty {
      builder.insertChild(group("file"), atStartOfMenu: .file)
    }
    if !items("edit").isEmpty {
      builder.insertChild(group("edit"), atEndOfMenu: .edit)
    }
    if !items("view").isEmpty {
      builder.insertChild(group("view"), atStartOfMenu: .view)
    }
    if !items("go").isEmpty {
      builder.insertSibling(
        UIMenu(
          title: "Go", identifier: UIMenu.Identifier("com.nathancolosimo.kompose.go"),
          children: items("go")),
        afterMenu: .view)
    }
    if !items("settings").isEmpty {
      builder.replaceChildren(ofMenu: .preferences) { _ in items("settings") }
    }
  }
}

/// A block's menu: iOS's menu, as a button shows it, over the block, with
/// `items`, each with its icon. Shown when the block is put down where it
/// was picked up (`present`), and on a secondary click. Before iOS 17.4,
/// which can't open a button's menu from code, the edit menu is shown.
class BlockMenuView: ExpoView, UIEditMenuInteractionDelegate {
  let onSelect = EventDispatcher()
  /// The menu closed with nothing chosen (a tap outside it).
  let onDismiss = EventDispatcher()
  var items: [MenuItemRecord] = [] {
    didSet { button.menu = menu() }
  }
  /// Above the items: what they act on, as the menu may cover it.
  var title = "" {
    didSet { button.menu = menu() }
  }
  /// Holds the menu; it takes no touches, so the block keeps its own.
  private let button = MenuButton(type: .custom)
  private var editMenu: UIEditMenuInteraction?
  private var chose = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    button.onEnd = { [weak self] in self?.ended() }
    button.showsMenuAsPrimaryAction = true
    button.isUserInteractionEnabled = false
    button.frame = bounds
    addSubview(button)
    let edit = UIEditMenuInteraction(delegate: self)
    addInteraction(edit)
    editMenu = edit
    let click = UITapGestureRecognizer(target: self, action: #selector(clicked(_:)))
    click.buttonMaskRequired = .secondary
    // Only a pointer's click: a finger's tap on a sidebar row showed the menu.
    click.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.indirectPointer.rawValue)]
    addGestureRecognizer(click)
  }

  /// A secondary click opens the menu at the pointer, as iPadOS does.
  @objc private func clicked(_ recognizer: UITapGestureRecognizer) {
    let at = recognizer.location(in: self)
    present(CGRect(x: at.x, y: at.y, width: 1, height: 1))
  }

  /// Shows the menu out of `from`, in this view's points (all of it when nil).
  func present(_ from: CGRect?) {
    guard !items.isEmpty else { return }
    chose = false
    button.frame = from.map {
      CGRect(x: $0.minX, y: $0.minY, width: max($0.width, 1), height: max($0.height, 1))
    } ?? bounds
    if #available(iOS 17.4, *) {
      button.performPrimaryAction()
    } else {
      editMenu?.presentEditMenu(
        with: UIEditMenuConfiguration(
          identifier: nil, sourcePoint: CGPoint(x: bounds.midX, y: bounds.minY)))
    }
  }

  func dismiss() {
    button.contextMenuInteraction?.dismissMenu()
    editMenu?.dismissMenu()
  }

  private func menu() -> UIMenu {
    // The destructive items (Delete) in a group of their own at the end.
    func actions(_ destructive: Bool) -> [UIMenuElement] {
      items.filter { $0.destructive == destructive }.map { item in
        UIAction(
          title: item.title, image: item.icon.flatMap { UIImage(systemName: $0) },
          attributes: item.destructive ? .destructive : []
        ) { [weak self] _ in
          self?.chose = true
          self?.onSelect(["id": item.id])
        }
      }
    }
    let last = actions(true)
    return UIMenu(title: title, children: actions(false) + (last.isEmpty ? [] : [
      UIMenu(options: .displayInline, children: last)
    ]))
  }

  /// Once the menu has gone: an item's action has run by then.
  private func ended() {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      if !self.chose {
        self.onDismiss([:])
      }
      self.chose = false
    }
  }

  func editMenuInteraction(
    _ interaction: UIEditMenuInteraction, willDismissMenuFor configuration: UIEditMenuConfiguration,
    animator: any UIEditMenuInteractionAnimating
  ) {
    animator.addCompletion { [weak self] in self?.ended() }
  }

  func editMenuInteraction(
    _ interaction: UIEditMenuInteraction, menuFor configuration: UIEditMenuConfiguration,
    suggestedActions: [UIMenuElement]
  ) -> UIMenu? {
    menu()
  }

  /// Kept clear of the block, so the menu sits above or below it.
  func editMenuInteraction(
    _ interaction: UIEditMenuInteraction, targetRectFor configuration: UIEditMenuConfiguration
  ) -> CGRect {
    bounds
  }
}

/// A button that says when its menu has gone.
private final class MenuButton: UIButton {
  var onEnd: (() -> Void)?

  override func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction, willEndFor configuration: UIContextMenuConfiguration,
    animator: (any UIContextMenuInteractionAnimating)?
  ) {
    super.contextMenuInteraction(interaction, willEndFor: configuration, animator: animator)
    if let animator {
      animator.addCompletion { [weak self] in self?.onEnd?() }
    } else {
      onEnd?()
    }
  }
}

/// UIKit has no public way to ask for the focused responder; an action sent
/// to no target goes to it, and it answers with itself.
private enum FocusedResponder {
  static weak var found: UIResponder?

  static func find() -> UIResponder? {
    found = nil
    UIApplication.shared.sendAction(
      #selector(UIResponder.kompose_reportFocused), to: nil, from: nil, for: nil)
    return found
  }
}

extension UIResponder {
  @objc func kompose_reportFocused() {
    FocusedResponder.found = self
  }
}
