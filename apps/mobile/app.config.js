/** Google Play updates apps itself and does not accept ones that do. Built with LUMEN_STORE=play, the app has no updater. */
module.exports = ({ config }) => {
  if (process.env.LUMEN_STORE !== 'play') return config;
  const { updates, ...extra } = config.extra ?? {};
  return { ...config, extra };
};
