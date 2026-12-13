const { withAppBuildGradle, withMainApplication } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

module.exports = config => {
  config = withAppBuildGradle(config, ctx => {
    const dep = 'com.google.mlkit:text-recognition:16.0.1';
    if (!ctx.modResults.contents.includes(dep)) {
      ctx.modResults.contents += "\ndependencies { implementation '" + dep + "' }\n";
    }
    return ctx;
  });
  return withMainApplication(config, ctx => {
    const dir = path.join(ctx.modRequest.platformProjectRoot, 'app/src/main/java/com/medifill/app');
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(path.join(__dirname, 'LabelScanner.kt'), path.join(dir, 'LabelScanner.kt'));
    return ctx;
  });
};
