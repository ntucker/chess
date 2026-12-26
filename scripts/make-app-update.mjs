// Writes the update that brings installed Android apps to an APK's build
// without installing it, for .github/workflows/android.yml:
//
//   yarn expo export --platform android --output-dir <export>
//   node scripts/make-app-update.mjs <apk> <export> <update>
//
// <update> gets the export's files, flat, gzipped (the app unzips them: REQUESTS
// in app.config.ts) and each named by its content's hash, and update.json, the
// manifest that lists them. expo-updates reads it at the address app.json gives
// (src/files/appUpdate.ts) and downloads the files the phone lacks. The format
// is Expo Updates' own (https://docs.expo.dev/technical-specs/expo-updates-1/).
//
// The update takes its time and runtime version from the APK, so a phone that
// installed that APK has nothing to download. Its id is its own, not the
// APK's. A phone that downloads the update and then installs the APK still runs
// the download; with one id, expo-updates would take that for the APK's own code
// and load the board's page from the APK, where the file has another name.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, parse } from 'node:path';
import { gzipSync } from 'node:zlib';

const [apk, exported, update] = process.argv.slice(2);
if (!update) throw new Error('Usage: node scripts/make-app-update.mjs <apk> <export> <update>');

/** What Expo's build wrote into the APK's assets as `name`. */
const inApk = (name) =>
  execFileSync('unzip', ['-p', apk, `assets/${name}`], { encoding: 'utf8', maxBuffer: 2 ** 26 });

/** Gzips a file of the export into the update, and gives its entry in the manifest. */
function add(path, fileExtension, key) {
  const contents = readFileSync(join(exported, path));
  const sha256 = createHash('sha256').update(contents).digest();
  key ??= sha256.toString('hex');
  const url = `${key}${fileExtension}.gz`;
  writeFileSync(join(update, url), gzipSync(contents, { level: 9 }));
  // The app resolves `url` against the manifest's address.
  return { key, fileExtension, hash: sha256.toString('base64url'), url };
}

const { commitTime } = JSON.parse(inApk('app.manifest'));
const { bundle, assets } = JSON.parse(readFileSync(join(exported, 'metadata.json'), 'utf8'))
  .fileMetadata.android;

mkdirSync(update, { recursive: true });
const manifest = {
  id: randomUUID(),
  createdAt: new Date(commitTime).toISOString(),
  runtimeVersion: inApk('fingerprint'),
  launchAsset: add(bundle, '.hbc'),
  // Expo names an asset's file by its hash, the key an APK knows it by too, and
  // the DOM components' pages find their scripts and styles by these names.
  assets: assets.map(({ path, ext }) => add(path, `.${ext}`, parse(path).name)),
  metadata: {},
  // The app config as Constants.expoConfig gives it (expo-linking's scheme, say).
  extra: { expoClient: JSON.parse(inApk('app.config')) },
};
writeFileSync(join(update, 'update.json'), JSON.stringify(manifest));
