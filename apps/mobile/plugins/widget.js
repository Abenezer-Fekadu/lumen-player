const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const NAME = 'app.lumen.media.LumenWidget';
/** Puts the widget of the player into the list of widgets, under the name of the app. Never rename it: widgets on home screens would go away. */
module.exports = (config) => withAndroidManifest(config, (c) => {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
  app.receiver = [
    ...(app.receiver ?? []).filter((r) => r.$['android:name'] !== NAME),
    {
      $: { 'android:name': NAME, 'android:exported': 'false', 'android:label': '@string/app_name' },
      'intent-filter': [{ action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }] }],
      'meta-data': [{ $: { 'android:name': 'android.appwidget.provider', 'android:resource': '@xml/lumen_widget' } }],
    },
  ];
  return c;
});
