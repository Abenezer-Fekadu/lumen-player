const { AndroidConfig, withAndroidColors, withAndroidStyles } = require('expo/config-plugins');

/** The moment before the app is drawn: the plain colour of the app. Without this, Expo's template shows its placeholder picture. */
module.exports = (config) => {
  const { setColorItem } = AndroidConfig.Colors, dark = config.backgroundColor ?? '#0c0d10';
  config = withAndroidColors(config, (c) => {
    c.modResults = setColorItem({ $: { name: 'splashscreen_background' }, _: dark }, c.modResults);
    return c;
  });
  return withAndroidStyles(config, (c) => {
    const styles = c.modResults.resources.style, splash = styles.find((x) => x.$.name === 'Theme.App.SplashScreen');
    if (!splash) throw new Error('The template has no Theme.App.SplashScreen any more');
    const own = ['android:windowBackground', 'android:windowSplashScreenBackground'];
    splash.item = [
      ...(splash.item ?? []).filter((x) => !own.includes(x.$.name)),
      { $: { name: own[0] }, _: '@color/splashscreen_background' },
      // From Android 12 on, the system draws the icon of the app on this.
      { $: { name: own[1], 'tools:targetApi': '31' }, _: '@color/splashscreen_background' },
    ];
    return c;
  });
};
