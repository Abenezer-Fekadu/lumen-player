const fs = require('node:fs');
const path = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const out = '<exclude domain="file" path="private/" /><exclude domain="sharedpref" path="SecureStore.xml" />';
const files = {
  'lumen_backup.xml': `<?xml version="1.0" encoding="utf-8"?>\n<full-backup-content>${out}</full-backup-content>\n`,
  'lumen_transfer.xml': `<?xml version="1.0" encoding="utf-8"?>\n<data-extraction-rules><cloud-backup>${out}</cloud-backup></data-extraction-rules>\n`,
};

/** The private folder: Android asks before its files go with the app, and never sends them to a backup in the cloud. They do move to a new phone. */
module.exports = (config) => {
  config = withDangerousMod(config, ['android', (c) => {
    const folder = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml');
    fs.mkdirSync(folder, { recursive: true });
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(folder, name), text);
    return c;
  }]);
  return withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults).$;
    app['android:hasFragileUserData'] = 'true';
    app['android:fullBackupContent'] = '@xml/lumen_backup';
    app['android:dataExtractionRules'] = '@xml/lumen_transfer';
    return c;
  });
};
