// What makes up the Android app's native side. Its hash is the app's runtime
// version (app.json): an update runs only in an APK with the same one, and a
// phone with any other has to install the newest APK. Expo counts the app
// config's values and the native packages' versions; this adds the native code
// those miss, and leaves out what no native build reads.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { DEFAULT_SOURCE_SKIPS, SourceSkips } = require('expo/fingerprint');

/** @type {import('expo/fingerprint').Config} */
module.exports = {
  extraSources: [
    // The Kotlin it writes into the app. By its contents: Expo ignores the file itself.
    {
      type: 'contents',
      id: 'app.config.ts',
      contents: readFileSync(join(__dirname, 'app.config.ts')),
      reasons: ['nativeCode'],
    },
    // A patch can change a package's native code, and leaves its version alone.
    { type: 'dir', filePath: '.yarn/patches', reasons: ['nativeCode'] },
  ],
  sourceSkips: DEFAULT_SOURCE_SKIPS | SourceSkips.PackageJsonScriptsAll | SourceSkips.GitIgnore,
};
