const { withAndroidManifest, withAppBuildGradle } = require('expo/config-plugins');

/**
 * Everything the app needs to update itself from GitHub. For the Play Store, take `extra.updates` out of app.json:
 * the store updates apps itself, and does not accept ones that do.
 */
module.exports = (config) => {
  // One number to raise per release: 1.2.3 becomes 10203, which Android compares.
  const [major, minor, patch] = config.version.split('.').map(Number);
  config.android = { ...config.android, versionCode: major * 10000 + minor * 100 + patch };
  config = withAndroidManifest(config, (c) => {
    const { manifest } = c.modResults, mine = ['android.permission.REQUEST_INSTALL_PACKAGES', 'android.permission.UPDATE_PACKAGES_WITHOUT_USER_ACTION'];
    const others = (manifest['uses-permission'] ?? []).filter((p) => !mine.includes(p.$['android:name']));
    manifest['uses-permission'] = config.extra?.updates ? [...others, ...mine.map((name) => ({ $: { 'android:name': name } }))] : others;
    return c;
  });
  // Updates install only when they are signed with the same key. It is not in the repository.
  return withAppBuildGradle(config, (c) => {
    if (c.modResults.contents.includes('LUMEN_KEYSTORE')) return c;
    const next = c.modResults.contents
      .replace(/signingConfigs \{\n/, `signingConfigs {
        release {
            storeFile System.getenv('LUMEN_KEYSTORE') ? file(System.getenv('LUMEN_KEYSTORE')) : null
            storePassword System.getenv('LUMEN_KEYSTORE_PASSWORD')
            keyAlias 'lumen'
            keyPassword System.getenv('LUMEN_KEYSTORE_PASSWORD')
        }
`)
      .replace(/(buildTypes \{[\s\S]*?release \{[\s\S]*?signingConfig )signingConfigs\.debug/, "$1(System.getenv('LUMEN_KEYSTORE') ? signingConfigs.release : signingConfigs.debug)");
    if (next.split('LUMEN_KEYSTORE').length < 5) throw new Error('plugins/updates.js: build.gradle looks different, the signing key was not added');
    c.modResults.contents = next;
    return c;
  });
};
