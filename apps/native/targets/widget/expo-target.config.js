/** @type {import('@bacons/apple-targets/app.plugin').Config} */
module.exports = {
  bundleIdentifier: ".widgets",
  // Interactive widgets need iOS 17; opening a meeting link from a button
  // (OpenURLIntent) needs iOS 18.
  deploymentTarget: "18.0",
  displayName: "Kompose",
  // The App Group is copied from app.json by the plugin.
  entitlements: {},
  name: "KomposeWidgets",
  type: "widget",
};
