const { withAndroidManifest } = require('expo/config-plugins');

/** Deleting a file needs the old storage permission up to Android 10. (32 is what expo-file-system asks for; Android 11 and later ignore it.) */
module.exports = (config) => withAndroidManifest(config, (c) => {
  const { manifest } = c.modResults, name = 'android.permission.WRITE_EXTERNAL_STORAGE';
  const others = (manifest['uses-permission'] ?? []).filter((p) => p.$['android:name'] !== name);
  manifest['uses-permission'] = [...others, { $: { 'android:name': name, 'android:maxSdkVersion': '32' } }];
  manifest.application[0].$['android:requestLegacyExternalStorage'] = 'true';
  return c;
});
