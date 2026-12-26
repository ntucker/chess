/// <reference types="node" />
import { expect, it } from '@jest/globals';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// .github/workflows/android.yml publishes only from main, to the releases phones
// download from. This runs its script against a stand-in for `gh`.
const [, STEP] = readFileSync(join(__dirname, '../.github/workflows/android.yml'), 'utf8').split(
  '- name: Publish the APK, then the update\n',
);
const SCRIPT = STEP.split('run: |\n')[1].replace(/^ {10}/gm, '');

/** A release is a folder, and a file's id its path. The call that `$FAIL` matches writes half its answer and fails. */
const GH = `#!/bin/bash
cd "$ROOT"
[[ -n "$FAIL" && "$*" == *$FAIL* ]] && failing=1
case "$1 $2" in
  "release download") cp "$3/update.json" work/previous.json ;;
  "release upload") for f in "\${@:4}"; do [ "$f" = --clobber ] || cp "work/$f" "$3/"; done ;;
  "release delete-asset") rm "$3/$4" ;;
  "api --paginate")
    release=$(cut -d/ -f5 <<< "$3")
    for f in $(ls "$release"); do
      echo "$release:$f uploaded $f"
      [ -z "$failing" ] || break
    done ;;
  "api -X")
    file=$(sed 's|.*/||; s|:|/|' <<< "$4")
    [ "$3" = DELETE ] && rm "$file" || mv "$file" "\${file%/*}/\${6#name=}" ;;
  "api repos"*) echo "\${2##*/}" ;;
esac
[ -z "$failing" ]
`;

function newReleases() {
  const root = mkdtempSync(join(tmpdir(), 'publish-android-'));
  for (const dir of ['bin', 'work', 'android', 'android-update']) mkdirSync(join(root, dir));
  writeFileSync(join(root, 'bin/gh'), GH);
  chmodSync(join(root, 'bin/gh'), 0o755);
  return {
    /** Publishes a build whose update has `code` and `assets`; whether that succeeded. */
    publish(code: string, assets: string[], { fail = '' } = {}) {
      const work = join(root, 'work');
      rmSync(work, { recursive: true });
      mkdirSync(join(work, 'update'), { recursive: true });
      writeFileSync(join(work, 'opening-night.apk'), code);
      for (const file of [code, ...assets]) writeFileSync(join(work, 'update', file), file);
      const manifest = { launchAsset: { url: code }, assets: assets.map((url) => ({ url })) };
      writeFileSync(join(work, 'update/update.json'), JSON.stringify(manifest));
      const { status } = spawnSync(
        'bash',
        ['--noprofile', '--norc', '-eo', 'pipefail', '-c', SCRIPT],
        {
          cwd: work,
          env: {
            ...process.env,
            PATH: `${join(root, 'bin')}:${process.env.PATH}`,
            ROOT: root,
            FAIL: fail,
            GH_REPO: 'owner/repo',
            GITHUB_SHA: '0123456789',
            TAG: 'android',
            APK: 'opening-night.apk',
            UPDATE_TAG: 'android-update',
          },
        },
      );
      return status === 0;
    },
    files: () => readdirSync(join(root, 'android-update')).sort(),
    code: () =>
      JSON.parse(readFileSync(join(root, 'android-update/update.json'), 'utf8')).launchAsset.url,
    apk: () => readFileSync(join(root, 'android/opening-night.apk'), 'utf8'),
  };
}

it('runs in the bash that stops when a command inside a pipe fails', () => {
  expect(STEP).toMatch(/^ {8}shell: bash$/m);
});

it("replaces the APK and the update, and keeps the last update's files for one more build", () => {
  const releases = newReleases();
  expect(releases.publish('1.hbc', ['a.png', 'b.png'])).toBe(true);
  expect(releases.files()).toEqual(['1.hbc', 'a.png', 'b.png', 'update.json']);

  expect(releases.publish('2.hbc', ['a.png'])).toBe(true);
  expect(releases.files()).toEqual(['1.hbc', '2.hbc', 'a.png', 'b.png', 'update.json']);

  expect(releases.publish('3.hbc', ['a.png'])).toBe(true);
  expect(releases.files()).toEqual(['2.hbc', '3.hbc', 'a.png', 'update.json']);
  expect([releases.code(), releases.apk()]).toEqual(['3.hbc', '3.hbc']);
});

it.each([
  ["the list of the release's files", '--paginate repos/owner/repo/releases/android-update'],
  ['the update before', 'release download'],
])('leaves the live update alone when it fails to read %s', (_, fail) => {
  const releases = newReleases();
  releases.publish('1.hbc', ['a.png', 'b.png']);
  releases.publish('2.hbc', ['a.png']);
  const before = releases.files();

  expect(releases.publish('3.hbc', ['a.png'], { fail })).toBe(false);
  expect(releases.files()).toEqual(before);
  expect(releases.code()).toBe('2.hbc');
});

it("leaves the live APK alone when it fails to read its release's id", () => {
  const releases = newReleases();
  releases.publish('1.hbc', ['a.png']);

  expect(releases.publish('2.hbc', ['a.png'], { fail: 'releases/tags/android' })).toBe(false);
  expect(releases.apk()).toBe('1.hbc');
});
