const { withAndroidManifest, withMainApplication } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

module.exports = config => {
  withAndroidManifest(config, ctx => {
    const app = ctx.modResults.manifest.application[0];
    app.receiver ??= [];
    app.receiver = app.receiver.filter(r => r.$['android:name'] !== '.DoseReceiver');
    app.receiver.push({
      $: { 'android:name': '.DoseReceiver', 'android:exported': 'false' },
      'intent-filter': [{
        action: [
          'android.intent.action.BOOT_COMPLETED', 'android.intent.action.TIME_SET',
          'android.intent.action.TIMEZONE_CHANGED', 'android.intent.action.MY_PACKAGE_REPLACED',
          'android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED',
        ].map(name => ({ $: { 'android:name': name } })),
      }],
    });
    return ctx;
  });
  return withMainApplication(config, ctx => {
    const src = ctx.modResults;
    if (!src.contents.includes('DosePackage()')) {
      const list = 'PackageList(this).packages';
      if (!src.contents.includes(list)) throw Error('Cannot register DosePackage');
      src.contents = src.contents.replace(list, list + '.apply { add(DosePackage()) }');
    }
    const dir = path.join(ctx.modRequest.platformProjectRoot, 'app/src/main/java/com/medifill/app');
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(path.join(__dirname, 'DoseReceiver.kt'), path.join(dir, 'DoseReceiver.kt'));
    return ctx;
  });
};
