import Foundation
import Security

/// Where the widgets fetch from and who they fetch as. The app writes it with
/// expo-secure-store (`lib/widgets.ts`) into the App Group's keychain, which
/// the app and the widget extension can both read.
struct KomposeSession: Decodable {
  struct CalendarRef: Codable {
    let accountId: String
    let calendarId: String
  }

  let serverUrl: URL
  /// The value of the `Cookie` header, as Better Auth's Expo client builds it.
  let cookie: String
  /// The calendars the app shows. nil means the user hasn't chosen, which is
  /// every calendar.
  let calendars: [CalendarRef]?

  static let appGroup = "group.com.nathancolosimo.kompose"

  /// nil when nobody is signed in on this phone.
  static func load() -> KomposeSession? {
    // expo-secure-store names an item by its `keychainService` option plus
    // ":no-auth", and stores the key as UTF-8 data in the account attribute.
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "kompose-widgets:no-auth",
      kSecAttrAccount as String: Data("session".utf8),
      kSecAttrAccessGroup as String: appGroup,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var item: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
      let data = item as? Data
    else {
      return nil
    }
    return try? JSONDecoder().decode(KomposeSession.self, from: data)
  }
}
