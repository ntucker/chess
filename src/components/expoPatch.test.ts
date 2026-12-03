import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** A file of an installed package, as `yarn install` left it, patches applied. */
const installed = (pkg: string, path: string) =>
  readFileSync(join(dirname(require.resolve(`${pkg}/package.json`)), path), 'utf8');

// Fails when an Expo upgrade drops .yarn/patches/expo-*.patch: run `yarn patch expo`
// on the new version and make the same change, or delete the patch and this test
// once Expo stops sending a DOM component's props before its page is ready.
describe('the Expo patch', () => {
  it("is applied to Expo's DOM component wrapper", () => {
    expect(installed('expo', 'build/dom/webview-wrapper.js')).toContain(
      'if (!ready.current) return;',
    );
  });
});

// Fails when an Expo upgrade drops .yarn/patches/expo-sharing-*.patch: run `yarn patch
// expo-sharing` on the new version and make the same change, or delete the patch, this test
// and `buildFromSource` in package.json once expo-sharing reads a text/plain file share itself
// (src/import/share.ts).
describe('the expo-sharing patch', () => {
  it('makes getSharedPayloads read a text/plain share without text as a file', () => {
    expect(
      installed(
        'expo-sharing',
        'android/src/main/java/expo/modules/sharing/dataParsers/SimpleShareIntentDataParser.kt',
      ),
    ).toContain(
      'val text = if (type == "text/plain") intent.getStringExtra(Intent.EXTRA_TEXT) else null',
    );
  });
});
