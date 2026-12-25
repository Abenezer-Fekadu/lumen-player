const { withAndroidManifest, withAppBuildGradle, withSettingsGradle } = require('expo/config-plugins');

/**
 * Everything the app needs to update itself from GitHub. In the version for Google Play, app.config.js takes
 * `extra.updates` away, and the permissions and the code in modules/updater stay out of the app.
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
  config = withSettingsGradle(config, (c) => {
    const line = "expoAutolinking.exclude = ['updater']\n", start = 'expoAutolinking.useExpoModules()';
    const all = c.modResults.contents.replace(line, '');
    if (!all.includes(start)) throw new Error('plugins/updates.js: settings.gradle looks different, the updater was not left out');
    c.modResults.contents = config.extra?.updates ? all : all.replace(start, line + start);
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
