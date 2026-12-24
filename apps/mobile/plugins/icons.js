const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const { copyFileSync, mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const looks = ['gold', 'aurora', 'pearl'];
/**
 * Looks of the app icon to choose from. Android shows one entry of the app per launcher activity, so each look is an alias
 * of the main one and only one of them is switched on. Never rename an alias: phones remember which one is on.
 */
module.exports = (config) => {
  config = withDangerousMod(config, ['android', (c) => {
    const from = join(c.modRequest.projectRoot, 'assets/icons'), res = join(c.modRequest.platformProjectRoot, 'app/src/main/res');
    for (const dir of ['drawable-nodpi', 'mipmap-xxhdpi', 'mipmap-anydpi-v26']) mkdirSync(join(res, dir), { recursive: true });
    for (const look of looks) {
      for (const part of ['back', 'front']) copyFileSync(join(from, `${look}-${part}.png`), join(res, 'drawable-nodpi', `icon_${look}_${part}.png`));
      copyFileSync(join(from, `${look}.png`), join(res, 'mipmap-xxhdpi', `ic_${look}.png`)); // before Android 8
      writeFileSync(join(res, 'mipmap-anydpi-v26', `ic_${look}.xml`), `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/icon_${look}_back"/>
    <foreground android:drawable="@drawable/icon_${look}_front"/>
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>
</adaptive-icon>
`);
    }
    return c;
  }]);
  return withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults), main = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults);
    const opens = (f) => f.category?.some((x) => x.$['android:name'] === 'android.intent.category.LAUNCHER');
    main['intent-filter'] = (main['intent-filter'] ?? []).filter((f) => !opens(f));
    app['activity-alias'] = [
      ...(app['activity-alias'] ?? []).filter((a) => !a.$['android:name'].startsWith('.Icon')),
      ...['black', ...looks].map((look) => ({
        $: {
          'android:name': `.Icon_${look}`, 'android:targetActivity': '.MainActivity', 'android:exported': 'true', 'android:enabled': String(look === 'black'),
          'android:icon': look === 'black' ? '@mipmap/ic_launcher' : `@mipmap/ic_${look}`, 'android:roundIcon': look === 'black' ? '@mipmap/ic_launcher_round' : `@mipmap/ic_${look}`,
        },
        'intent-filter': [{ action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }], category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }] }],
      })),
    ];
    return c;
  });
};
