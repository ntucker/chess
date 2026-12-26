import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Reads a file of `pkg` (an installed package), by its path in the package. */
const readIn = (pkg: string, path: string) =>
  readFileSync(join(dirname(require.resolve(`${pkg}/package.json`)), path), 'utf8');
const read = (path: string) => readIn('react-native', path);
/** Reads a file of this repository. */
const readHere = (path: string) => readFileSync(join(__dirname, path), 'utf8');
/** Reads a file of React Native's Android library, by its path under ReactAndroid/src/main. */
const readAndroid = (path: string) => read(join('ReactAndroid/src/main', path));

// app.config.ts's live font scale fix calls React Native's internal DeviceInfo
// module by name. A React Native upgrade that renames it or stops it updating
// on resume leaves the fix doing nothing, silently: this test fails instead.
describe("React Native's DeviceInfo module", () => {
  it('is named DeviceInfo', () => {
    expect(read('src/private/specs_DEPRECATED/modules/NativeDeviceInfo.js')).toContain(
      "getEnforcing<Spec>('DeviceInfo')",
    );
  });

  it('tells JavaScript of a new font scale on resume', () => {
    const module = readAndroid('java/com/facebook/react/modules/deviceinfo/DeviceInfoModule.kt');
    expect(module).toMatch(
      /class DeviceInfoModule\([^)]*\) :\s*NativeDeviceInfoSpec\([^)]*\), LifecycleEventListener/,
    );
    expect(module).toMatch(
      /override fun onHostResume\(\) \{[^}]*fontScale[^}]*emitUpdateDimensionsEvent\(\)/,
    );
  });
});

// SYSTEM_BAR_ICONS in app.config.ts styles the bars of React Native's modal
// windows from the activity, and relies on React Native leaving their icons
// alone. An upgrade that changes either fails here instead of showing the
// wrong icons over the settings sheet.
describe("React Native's modal windows", () => {
  it('tell the activity when they open and close', () => {
    const modal = readAndroid('java/com/facebook/react/views/modal/ReactModalHostView.kt');
    expect(modal).toContain('.onExtraWindowCreate(window)');
    expect(modal).toContain('.onExtraWindowDestroy(window)');
  });

  it("take the app theme's navigation bar contrast, which turns off the icon writes", () => {
    // The dialog theme has no parent, so the activity's theme fills in the rest.
    expect(readAndroid('res/views/modal/values/themes.xml')).toMatch(
      /<style name="Theme\.FullScreenDialog">(?:(?!<\/style>)(?!enforceNavigationBarContrast)[\s\S])*<\/style>/,
    );
    // Edge to edge sets a window's navigation icons only where contrast is enforced.
    expect(readAndroid('java/com/facebook/react/views/view/WindowUtil.kt')).toMatch(
      /if \(enforceNavigationBarContrast\) \{\s*insetsController\.isAppearanceLightNavigationBars/,
    );
  });
});

// REQUESTS in app.config.ts gives Android's requests their time limits, and the
// app's updates the header they need, through React Native's OkHttp client
// factory. An upgrade whose fetch or updates build their client some other way
// leaves requests without a limit, or the app without updates, silently: this
// test fails instead.
describe("Android's fetch", () => {
  it("is Expo's", () => {
    expect(readIn('expo', 'src/winter/runtime.native.ts')).toContain(
      "install('fetch', () => require('./fetch').fetch)",
    );
  });

  it("builds its client through React Native's factory, as React Native's own fetch does", () => {
    expect(readIn('expo', 'android/src/main/java/expo/modules/fetch/ExpoFetchModule.kt')).toContain(
      'OkHttpClientProvider.createClient(reactContext)',
    );
    expect(readAndroid('java/com/facebook/react/modules/network/NetworkingModule.kt')).toContain(
      'OkHttpClientProvider.createClient(context.applicationContext)',
    );
  });
});

describe("expo-updates' requests", () => {
  const downloader = readIn(
    'expo-updates',
    'android/src/main/java/expo/modules/updates/loader/FileDownloader.kt',
  );

  it("build their client through React Native's factory", () => {
    expect(downloader).toContain('OkHttpClientProvider.getOkHttpClient().newBuilder()');
    expect(readAndroid('java/com/facebook/react/modules/network/OkHttpClientProvider.kt')).toMatch(
      /fun getOkHttpClient\(\): OkHttpClient[\s\S]*?createClient\(\)/,
    );
  });

  it('name the protocol version they ask for, and read it from the answer', () => {
    // The update's, then its files'.
    expect(downloader.match(/\.header\("Expo-Protocol-Version", "1"\)/g)).toHaveLength(2);
    expect(downloader).toContain('responseHeaders["expo-protocol-version"]');
  });
});

// The rule is in the installed app: an update that names its files another way
// reaches no phone.
it('the app unzips the files the update gzips, by their names', () => {
  expect(readHere('app.config.ts')).toContain('encodedPath.endsWith(".gz")');
  expect(readHere('scripts/make-app-update.mjs')).toContain('${fileExtension}.gz`');
});

// A phone whose app looks at the wrong address stops updating without a word,
// and can't be told the right one.
describe("the installed app's addresses", () => {
  const workflow = readHere('.github/workflows/android.yml');
  const env = (name: string) => workflow.match(new RegExp(`^  ${name}: (.+)$`, 'm'))![1];

  it('are those the Android workflow publishes to', () => {
    expect(JSON.parse(readHere('app.json')).expo.updates.url).toBe(
      `https://github.com/ntucker/chess/releases/download/${env('UPDATE_TAG')}/update.json`,
    );
    expect(readHere('src/components/InstallUpdate.tsx')).toContain(
      `/releases/download/${env('TAG')}/${env('APK')}`,
    );
  });
});
