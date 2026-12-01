// Expo config plugin: sets android:hasFragileUserData="true" on <application>.
//
// Why: the AI model (~3.4 GB) lives in app-private storage, which Android deletes on uninstall.
// With this flag, Android 10+ shows a "Keep app data" choice when the user uninstalls Berwarna
// (from Settings or the launcher). If kept, the next install finds the verified model files and
// prepares them automatically instead of downloading again. Updating the app (installing a new APK
// over the old one, or `adb install -r`) always keeps the data, with or without this flag.
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withKeepDataOnUninstall(config) {
  return withAndroidManifest(config, (mod) => {
    const application = mod.modResults.manifest.application?.[0];
    if (!application) throw new Error('withKeepDataOnUninstall: <application> not found in AndroidManifest.xml');
    application.$['android:hasFragileUserData'] = 'true';
    return mod;
  });
};
