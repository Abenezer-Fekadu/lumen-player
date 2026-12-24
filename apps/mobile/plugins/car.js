const fs = require('node:fs');
const path = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const NAME = 'app.lumen.media.CarService', FACT = 'com.google.android.gms.car.application';
/** Lets Android Auto find the music on the phone. */
module.exports = (config) => {
  config = withDangerousMod(config, ['android', (c) => {
    const folder = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'lumen_car.xml'), '<?xml version="1.0" encoding="utf-8"?>\n<automotiveApp><uses name="media" /></automotiveApp>\n');
    return c;
  }]);
  return withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults), action = (name) => ({ $: { 'android:name': name } });
    app['meta-data'] = [...(app['meta-data'] ?? []).filter((m) => m.$['android:name'] !== FACT), { $: { 'android:name': FACT, 'android:resource': '@xml/lumen_car' } }];
    app.service = [
      ...(app.service ?? []).filter((s) => s.$['android:name'] !== NAME),
      {
        $: { 'android:name': NAME, 'android:exported': 'true', 'android:label': '@string/app_name', 'android:foregroundServiceType': 'mediaPlayback' },
        'intent-filter': [{ action: [action('androidx.media3.session.MediaLibraryService'), action('android.media.browse.MediaBrowserService')] }],
      },
    ];
    return c;
  });
};
