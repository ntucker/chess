import { describe, expect, it, jest } from '@jest/globals';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  answerStore,
  compactStore,
  compactStores,
  type Keep,
  openAnswerStore,
} from './answerStore';
import * as jsonLines from './jsonLines';

const storeDir = () => mkdtempSync(join(tmpdir(), 'answer-store-'));
const write = (dir: string, file: string, lines: readonly unknown[]) =>
  writeFileSync(join(dir, file), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
const runFiles = (dir: string) => readdirSync(dir).filter((file) => file.startsWith('run-'));

describe('openAnswerStore', () => {
  it('keeps each answer in a run file at once, so the next run reads it', () => {
    const dir = storeDir();
    const store = openAnswerStore<number>(dir, 'first');
    expect(store.get('a')).toBeUndefined();
    expect(store.add('a', 1, '2026-12-13T10:00:00.000Z')).toEqual({
      at: '2026-12-13T10:00:00.000Z',
      value: 1,
    });
    expect(store.get('a')?.value).toBe(1);
    expect(runFiles(dir)).toHaveLength(1);
    expect(openAnswerStore<number>(dir, 'first').get('a')).toEqual({
      at: '2026-12-13T10:00:00.000Z',
      value: 1,
    });
  });

  it.each<[Keep, number]>([
    ['first', 1],
    ['newest', 2],
  ])('keeps the %s answer to a question asked twice', (keep, standing) => {
    const dir = storeDir();
    const store = openAnswerStore<number>(dir, keep);
    store.add('a', 1, '2026-12-01T00:00:00.000Z');
    expect(store.add('a', 2, '2026-12-02T00:00:00.000Z').value).toBe(standing);
    expect(store.get('a')?.value).toBe(standing);
    expect(openAnswerStore<number>(dir, keep).get('a')?.value).toBe(standing);
  });

  it.each<[Keep, number]>([
    ['first', 1],
    ['newest', 3],
  ])(
    'keeps the %s of answers in two files, whichever is read first, ties going by the line',
    (keep, standing) => {
      // 'a' hashes to shard 8, which is read once 'a' is asked about.
      for (const [early, late] of [
        ['8.jsonl', 'run-x.jsonl'],
        ['run-x.jsonl', '8.jsonl'],
      ]) {
        const dir = storeDir();
        write(dir, early, [['a', '2026-12-02', 2]]);
        write(dir, late, [
          ['a', '2026-12-01', 1],
          ['a', '2026-12-03', 3],
        ]);
        write(dir, 'run-w.jsonl', [['b', '2026-12-01', 1]]);
        write(dir, 'run-y.jsonl', [['b', '2026-12-01', 2]]);
        const store = openAnswerStore<number>(dir, keep);
        expect(store.get('a')?.value).toBe(standing);
        expect(store.get('b')?.value).toBe(keep === 'first' ? 1 : 2);
      }
    },
  );

  it('reads a shard only once a key in it is asked about', () => {
    const dir = storeDir();
    const store = openAnswerStore<number>(dir, 'first');
    // Written after the store opened: 'a' hashes to shard 8.
    write(dir, '8.jsonl', [['a', '2026-12-01', 1]]);
    expect(store.get('a')?.value).toBe(1);
  });

  it('keeps the answer in a shard not yet read when one is added under `first`', () => {
    const dir = storeDir();
    write(dir, '8.jsonl', [['a', '2026-12-01', 1]]);
    const store = openAnswerStore<number>(dir, 'first');
    expect(store.add('a', 2).value).toBe(1);
    expect(runFiles(dir)).toEqual([]);
  });

  it('keeps the answer a run already used under `first`, even one given later by the clock', () => {
    const store = openAnswerStore<number>(storeDir(), 'first');
    store.add('a', 1, '2026-12-02T00:00:00.000Z');
    expect(store.add('a', 2, '2026-12-01T00:00:00.000Z').value).toBe(1);
  });

  it('leaves out a half-written last line, and reads the rest', () => {
    const dir = storeDir();
    const text = '["a","2026-12-01",1]\n["b","2026-12-0';
    writeFileSync(join(dir, 'run-x.jsonl'), text);
    const store = openAnswerStore<number>(dir, 'first');
    expect(store.get('a')?.value).toBe(1);
    expect(store.get('b')).toBeUndefined();
    // Another process may still be writing that line.
    expect(readFileSync(join(dir, 'run-x.jsonl'), 'utf8')).toBe(text);
  });

  it('reads again when a run file it read was folded away and started again under its name', () => {
    const dir = storeDir();
    write(dir, 'run-x.jsonl', [['a', '2026-12-01', 1]]);
    const read = jsonLines.readLines;
    let swapped = false;
    const spy = jest.spyOn(jsonLines, 'readLines').mockImplementation((file) => {
      if (!swapped && file.endsWith('run-x.jsonl')) {
        // A compaction folds the file in, and before it writes the shard the
        // import that owns the file appends to it again.
        swapped = true;
        renameSync(file, `${file}.t.folding`);
        write(dir, 'run-x.jsonl', [['b', '2026-12-01', 2]]);
      }
      return read(file);
    });
    try {
      const store = openAnswerStore<number>(dir, 'first');
      expect([store.get('a')?.value, store.get('b')?.value]).toEqual([1, 2]);
    } finally {
      spy.mockRestore();
    }
  });

  it('reads again when a run file was folded away and started again right after it was listed', () => {
    const dir = storeDir();
    write(dir, 'run-x.jsonl', [['a', '2026-12-01', 1]]);
    const list = fs.readdirSync;
    let swapped = false;
    const spy = jest.spyOn(fs, 'readdirSync').mockImplementation(((path: string) => {
      const files = list(path);
      if (!swapped) {
        swapped = true;
        renameSync(join(dir, 'run-x.jsonl'), join(dir, 'run-x.jsonl.t.folding'));
        write(dir, 'run-x.jsonl', [['b', '2026-12-01', 2]]);
      }
      return files;
    }) as typeof fs.readdirSync);
    try {
      const store = openAnswerStore<number>(dir, 'first');
      expect([store.get('a')?.value, store.get('b')?.value]).toEqual([1, 2]);
    } finally {
      spy.mockRestore();
    }
  });

  it('fails on a listed file it can never read, rather than reading again forever', () => {
    const dir = storeDir();
    symlinkSync(join(dir, 'gone.jsonl'), join(dir, 'run-dangling.jsonl'));
    expect(() => openAnswerStore<number>(dir, 'first')).toThrow('ENOENT');
  });

  it('refuses a time its text would not order', () => {
    for (const at of ['2026-12-13T10:00:00+01:00', '2026-12-13T10:00:00Z', 'Dec 13'])
      expect(() => openAnswerStore<number>(storeDir(), 'first').add('a', 1, at)).toThrow('UTC');
  });

  it('refuses a key JSON would escape, which the store reads lines by', () => {
    for (const key of ['a"b', 'a\\b', 'a\nb'])
      expect(() => openAnswerStore<number>(storeDir(), 'first').add(key, 1)).toThrow('escapes');
  });
});

describe('answerStore', () => {
  it('opens one store per directory in a process, sharing its answers', () => {
    const root = join(storeDir(), 'answers/store');
    const store = answerStore<number>('search', 'build-1x1', root);
    store.add('a', 1);
    expect(answerStore<number>('search', 'build-1x1', root)).toBe(store);
    expect(answerStore<number>('search', 'build-1x2', root).get('a')).toBeUndefined();
  });
});

describe('compactStore', () => {
  it('folds the run files into key-sorted shards holding every standing answer once', () => {
    const dir = storeDir();
    const store = openAnswerStore<number>(dir, 'newest');
    const keys = Array.from({ length: 40 }, (_, i) => `key ${i}`);
    for (const key of keys) store.add(key, 1, '2026-12-01');
    store.add('key 3', 2, '2026-12-02');
    write(dir, 'run-other.jsonl', [['key 3', '2026-11-30', 0]]);
    // Left by a compaction that stopped.
    write(dir, 'run-stopped.jsonl.folding', [['key 4', '2026-11-30', 0]]);

    expect(compactStore(dir, 'newest')).toEqual({ answers: 40, runFiles: 3 });
    expect(runFiles(dir)).toEqual([]);
    const shards = readdirSync(dir);
    expect(shards.every((file) => /^[0-9a-f]\.jsonl$/.test(file))).toBe(true);
    expect(shards.length).toBeGreaterThan(1);
    for (const shard of shards) {
      const lines = readFileSync(join(dir, shard), 'utf8').trim().split('\n');
      const shardKeys = lines.map((line) => (JSON.parse(line) as [string])[0]);
      expect(shardKeys).toEqual([...shardKeys].sort());
    }
    const compacted = openAnswerStore<number>(dir, 'newest');
    expect(keys.map((key) => compacted.get(key)?.value)).toEqual(
      keys.map((key) => (key === 'key 3' ? 2 : 1)),
    );

    // Compacting again changes nothing.
    const before = shards.map((shard) => readFileSync(join(dir, shard), 'utf8'));
    compactStore(dir, 'newest');
    expect(readdirSync(dir)).toEqual(shards);
    expect(shards.map((shard) => readFileSync(join(dir, shard), 'utf8'))).toEqual(before);
  });

  it("keeps a stopped compaction's run file when the import restarts it under its old name", () => {
    const dir = storeDir();
    write(dir, 'run-x.jsonl.folding', [['a', '2026-12-01', 1]]);
    write(dir, 'run-x.jsonl', [['b', '2026-12-01', 2]]);
    expect(compactStore(dir, 'first')).toEqual({ answers: 2, runFiles: 2 });
    const compacted = openAnswerStore<number>(dir, 'first');
    expect([compacted.get('a')?.value, compacted.get('b')?.value]).toEqual([1, 2]);
  });

  it('refuses a shard past 50 MB, counted in UTF-8 bytes, writing nothing and folding no run file away', () => {
    const dir = storeDir();
    // 25 million characters, 50 million bytes.
    write(dir, 'run-x.jsonl', [['a', '2026-12-01', 'é'.repeat(25_000_000)]]);
    expect(() => compactStore(dir, 'first')).toThrow('would hold');
    expect(readdirSync(dir).filter((file) => /^[0-9a-f]\.jsonl$/.test(file))).toEqual([]);
    expect(openAnswerStore<string>(dir, 'first').get('a')?.value).toHaveLength(25_000_000);
  });

  it('compacts every store under a root by its kind', () => {
    const root = storeDir();
    for (const kind of ['explorer', 'search']) {
      mkdirSync(join(root, kind, 'settings'), { recursive: true });
      write(join(root, kind, 'settings'), 'run-a.jsonl', [
        ['a', '2026-12-01', 1],
        ['a', '2026-12-02', 2],
      ]);
    }
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    compactStores(root);
    log.mockRestore();
    expect(openAnswerStore(join(root, 'explorer', 'settings'), 'first').get('a')?.value).toBe(2);
    expect(openAnswerStore(join(root, 'search', 'settings'), 'newest').get('a')?.value).toBe(1);
  });
});
