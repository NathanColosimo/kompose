const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

/**
 * Android starts an activity again when the phone's text size changes, and
 * a page open in it was gone, with what was typed there. React Native lays
 * the text out again by itself.
 */
module.exports = (config) =>
  withAndroidManifest(config, (mod) => {
    const { $: activity } = AndroidConfig.Manifest.getMainActivityOrThrow(
      mod.modResults
    );
    activity["android:configChanges"] += "|fontScale";
    return mod;
  });
