/// <reference types="node" />
import { expect, it } from '@jest/globals';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';

/** Writes `files` (their contents by path) into `dir`. */
function write(dir: string, files: Record<string, string>) {
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), contents);
  }
}

it("makes the APK's build an update: every exported file, listed by its hash", () => {
  const root = mkdtempSync(join(tmpdir(), 'app-update-'));
  const config = { scheme: 'io.github.ntucker.openingnight' };
  write(join(root, 'apk'), {
    'assets/app.manifest': JSON.stringify({ id: 'an-id', commitTime: 0 }),
    'assets/app.config': JSON.stringify(config),
    'assets/fingerprint': 'a native side',
  });
  execFileSync('zip', ['-qr', '../app.apk', 'assets'], { cwd: join(root, 'apk') });
  write(join(root, 'export'), {
    'metadata.json': JSON.stringify({
      fileMetadata: {
        android: {
          bundle: '_expo/static/js/android/index-1.hbc',
          assets: [
            { path: 'assets/aaa', ext: 'lesson' },
            { path: 'www.bundle/bbb.html', ext: 'html' },
          ],
        },
      },
    }),
    '_expo/static/js/android/index-1.hbc': 'code',
    'assets/aaa': 'a lesson',
    'www.bundle/bbb.html': 'the board',
    'stockfish/full.wasm': "public/'s, which the app never lists",
  });

  const update = join(root, 'update');
  execFileSync(process.execPath, [
    join(__dirname, 'make-app-update.mjs'),
    join(root, 'app.apk'),
    join(root, 'export'),
    update,
  ]);

  const code = `${createHash('sha256').update('code').digest('hex')}.hbc.gz`;
  expect(readdirSync(update).sort()).toEqual(
    [code, 'aaa.lesson.gz', 'bbb.html.gz', 'update.json'].sort(),
  );
  const manifest = JSON.parse(readFileSync(join(update, 'update.json'), 'utf8'));
  // Its own id, not the APK's.
  expect(manifest.id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  expect(manifest).toMatchObject({
    createdAt: '1970-01-01T00:00:00.000Z',
    runtimeVersion: 'a native side',
    extra: { expoClient: config },
    launchAsset: { url: code },
    assets: [
      { key: 'aaa', fileExtension: '.lesson', url: 'aaa.lesson.gz' },
      { key: 'bbb', fileExtension: '.html', url: 'bbb.html.gz' },
    ],
  });
  expect(gunzipSync(readFileSync(join(update, 'aaa.lesson.gz'))).toString()).toBe('a lesson');
  expect(manifest.assets[0].hash).toBe(createHash('sha256').update('a lesson').digest('base64url'));
});
