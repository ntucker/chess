import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { extractChapter } from '../extract';
import { STUDY_PGN } from '../fixture';
import { parseStudy } from '../study';
import { modelRunner, MODELS, type ModelRunner } from './ask';
import { answerShape, type Answer } from './answer';
import { noteComment, type Comment } from './comments';
import { PROMPT, REWORD } from './prompt';

const [advance] = parseStudy(STUDY_PGN, () => true);
const chapter = extractChapter(advance, 'black');
const comments = chapter.moveNotes
  .flatMap((moveNote) => noteComment(moveNote, chapter) ?? [])
  .slice(0, 2);

/**
 * A stand-in for the `claude` CLI that answers every comment it reads on stdin
 * with one note, which says whether the system prompt asked for a rewording.
 */
const FAKE_CLAUDE = `#!/usr/bin/env node
const prompt = process.argv[process.argv.indexOf('--system-prompt') + 1];
const text = prompt.includes('refusedText') ? 'Reworded.' : 'A note.';
let input = '';
process.stdin.on('data', (data) => (input += data));
process.stdin.on('end', () => {
  const comments = JSON.parse(input).map(({ id }) => ({ id, notes: [{ about: 'move', text, ideas: [] }] }));
  console.log(JSON.stringify({ structured_output: { comments }, total_cost_usd: 0.01 }));
});
`;

/** A stand-in for the `codex` CLI, which finds the comments at its prompt's end and writes its answer to a file, with a curly apostrophe and words around it. */
const FAKE_CODEX = `#!/usr/bin/env node
const after = (flag) => process.argv[process.argv.indexOf(flag) + 1];
let input = '';
process.stdin.on('data', (data) => (input += data));
process.stdin.on('end', () => {
  const notes = [{ about: 'move', text: 'It\u2019s his.', ideas: [] }];
  const comments = JSON.parse(input.split('\\n').at(-1)).map(({ id }) => ({ id, notes }));
  require('node:fs').writeFileSync(after('--output-last-message'), 'Here: ' + JSON.stringify({ comments }));
});
`;

describe('modelRunner', () => {
  const dir = mkdtempSync(join(tmpdir(), 'claude-cli-'));
  const log = () => {};
  const ids = (answers: Map<string, unknown>) => [...answers.keys()];
  const settings = ['CLAUDE_BIN', 'CODEX_BIN', 'CODEX_CLOUD_ENV'];
  const before = settings.map((name) => process.env[name]);
  /** An executable file `name` that runs `source`. */
  const script = (name: string, source: string) => {
    const file = join(dir, name);
    writeFileSync(file, source);
    chmodSync(file, 0o755);
    return file;
  };
  /** The converter's runner on `cacheFile`, which calls the model unless `more` says otherwise. */
  const runner = (
    cacheFile: string,
    more: Partial<Parameters<typeof modelRunner<Comment, Answer>>[0]> = {},
  ) =>
    modelRunner<Comment, Answer>({
      learner: 'black',
      cacheFile,
      callModel: true,
      step: 'convert',
      prompt: PROMPT,
      answer: answerShape(),
      log,
      ...more,
    });
  let files = 0;
  /** A new answers file, with an answer for each of `seeded` asked of the stand-in CLI. */
  const answersFile = async (seeded: readonly Comment[] = []) => {
    const cacheFile = join(dir, `answers-${files++}.jsonl`);
    if (seeded.length > 0) await runner(cacheFile).ask(MODELS.convert, seeded);
    return cacheFile;
  };
  /** Runs `work` with the file `claude` as the `claude` CLI. */
  const withClaude = async (claude: string, work: () => Promise<void>) => {
    const bin = process.env.CLAUDE_BIN;
    process.env.CLAUDE_BIN = claude;
    try {
      await work();
    } finally {
      process.env.CLAUDE_BIN = bin;
    }
  };
  const lines = (file: string) => readFileSync(file, 'utf8').split('\n').filter(Boolean);

  beforeAll(() => {
    process.env.CLAUDE_BIN = script('claude', FAKE_CLAUDE);
  });
  afterAll(() => {
    settings.forEach((name, i) => {
      if (before[i] === undefined) delete process.env[name];
      else process.env[name] = before[i];
    });
    rmSync(dir, { recursive: true, force: true });
  });

  it('asks the CLI about comments it has no answer for, and keeps each answer in the file', async () => {
    const cacheFile = await answersFile();
    const answers = await runner(cacheFile).ask(MODELS.convert, comments);
    expect(ids(answers)).toEqual(comments.map((comment) => comment.id));
    expect(lines(cacheFile)).toHaveLength(2);
  });

  it('keeps only the answers a run used', async () => {
    const cacheFile = await answersFile(comments);
    const asking = runner(cacheFile);
    await asking.ask(MODELS.convert, [comments[0]]);
    asking.saveUsed();
    expect(lines(cacheFile)).toHaveLength(1);
  });

  it('sends an addendum after the prompt, and keeps those answers apart', async () => {
    const cacheFile = await answersFile([comments[0]]);
    // The same comment, asked again with the text the checker refused.
    const reword = { ...comments[0], refusedText: ['Play e6 Nf3 c5 Be2 next.'] };
    const text = async (from: ModelRunner<Comment>, comment: Comment, addendum?: string) =>
      (await from.ask(MODELS.retry, [comment], addendum)).get(comment.id)?.notes[0].text;
    const asking = runner(cacheFile);
    expect(await text(asking, reword, REWORD)).toBe('Reworded.');
    expect(await text(asking, comments[0])).toBe('A note.');
    asking.saveUsed();
    const fromFile = runner(cacheFile, { callModel: false });
    expect(await text(fromFile, reword, REWORD)).toBe('Reworded.');
    expect(await text(fromFile, comments[0])).toBe('A note.');
  });

  it('stores answers by keyOf alone when given one, so other changes keep them', async () => {
    const cacheFile = await answersFile();
    const keyOf = (comment: Comment) => comment.id;
    await runner(cacheFile, { keyOf }).ask(MODELS.convert, [comments[0]]);
    const changed = { ...comments[0], previousComment: 'Another context.' };
    const fromFile = runner(cacheFile, { keyOf, callModel: false });
    expect(ids(await fromFile.ask(MODELS.convert, [changed]))).toEqual([changed.id]);
    const byWhole = runner(cacheFile, { callModel: false });
    expect(ids(await byWhole.ask(MODELS.convert, [changed]))).toEqual([]);
  });

  it('asks once for items that share a key, and gives each the answer the file keeps', async () => {
    const cacheFile = await answersFile();
    const keyOf = () => 'one';
    const answers = await runner(cacheFile, { keyOf }).ask(MODELS.convert, comments);
    expect(ids(answers)).toEqual(comments.map((comment) => comment.id));
    expect(lines(cacheFile)).toHaveLength(1);
    const fromFile = runner(cacheFile, { keyOf, callModel: false });
    expect(await fromFile.ask(MODELS.convert, comments)).toEqual(answers);
  });

  it('keeps an answer to an earlier version of an item where it still holds', async () => {
    const cacheFile = await answersFile(comments);
    const changed = comments.map((comment) => ({ ...comment, previousComment: 'Reworded.' }));
    const keeps = (_: Answer, { id }: Comment) => id === comments[0].id;
    const fromFile = runner(cacheFile, { keeps, callModel: false });
    expect(ids(await fromFile.ask(MODELS.convert, changed))).toEqual([comments[0].id]);
    fromFile.saveUsed();
    expect(lines(cacheFile)).toHaveLength(2);

    const asked: string[] = [];
    const asking = runner(cacheFile, { keeps, log: (line) => asked.push(line) });
    expect(ids(await asking.ask(MODELS.convert, changed))).toEqual(comments.map(({ id }) => id));
    expect(asked[0]).toContain('about 1 in 1 requests');
    asking.saveUsed();
    expect(lines(cacheFile)).toHaveLength(2);
  });

  it('asks the first writer that answers, and the file names it to a run with other writers', async () => {
    const cacheFile = await answersFile();
    const writers = [{ model: 'gpt-6.3-astra' }, { model: MODELS.retry }] as const;
    const writersOf = (answers: Map<string, Answer>) =>
      [...answers.values()].map(({ model }) => model);

    delete process.env.CODEX_CLOUD_ENV;
    const [one, other] = comments;
    const backup = await runner(cacheFile, { writers }).ask(MODELS.explain, [one]);
    expect(writersOf(backup)).toEqual([MODELS.retry]);

    process.env.CODEX_CLOUD_ENV = 'chess';
    process.env.CODEX_BIN = script('codex', FAKE_CODEX);
    const both = await runner(cacheFile, { writers }).ask(MODELS.explain, [one, other]);
    expect(writersOf(both)).toEqual([MODELS.retry, 'gpt-6.3-astra']);
    expect(both.get(other.id)?.notes[0]).toEqual({ about: 'move', text: "It's his.", ideas: [] });

    const fromFile = runner(cacheFile, { callModel: false });
    expect(await fromFile.ask(MODELS.explain, comments)).toEqual(both);
  });

  it('stores no answer that breaks the schema, and asks the next writer', async () => {
    const cacheFile = await answersFile();
    const broken = FAKE_CODEX.replace('ideas: []', "ideas: [{ type: 'structure', side: 'white' }]");
    process.env.CODEX_CLOUD_ENV = 'chess';
    process.env.CODEX_BIN = script('broken-codex', broken);
    const writers = [{ model: 'gpt-6.3-astra' }, { model: MODELS.retry, effort: 'low' }] as const;
    const asking = runner(cacheFile, { writers });
    const answers = await asking.ask(MODELS.explain, [comments[0]]);
    expect(answers.get(comments[0].id)).toMatchObject({ ...writers[1], notes: [{ ideas: [] }] });
    expect(lines(cacheFile)).toHaveLength(1);
  });

  it('throws when a question gets no answer, keeping the others: an answer without a note is one', async () => {
    const cacheFile = await answersFile();
    const failing = FAKE_CLAUDE.replace(
      'notes: [{',
      `notes: id === '${comments[0].id}' ? [] : [{`,
    ).replace(
      'JSON.parse(input)',
      `JSON.parse(input).filter(({ id }) => id === '${comments[0].id}')`,
    );
    const asking = runner(cacheFile, { batch: 1 });
    await withClaude(script('failing-claude', failing), async () => {
      await expect(asking.ask(MODELS.convert, comments)).rejects.toThrow(
        'questions left without an answer: 1.',
      );
    });
    expect(lines(cacheFile)).toHaveLength(1);
    const answers = await asking.ask(MODELS.convert, comments);
    expect([...answers.values()].map(({ notes }) => notes.length)).toEqual([0, 1]);
  });

  it('counts what the file has no answer for in a run that calls no model', async () => {
    const fromFile = runner(await answersFile([comments[0]]), { callModel: false });
    await fromFile.ask(MODELS.convert, comments);
    expect(fromFile.unanswered()).toBe(1);
  });

  it('throws when it cannot store an answer', async () => {
    const cacheFile = await answersFile();
    const asking = runner(cacheFile);
    // A folder where the file should be: nothing can be appended to it.
    mkdirSync(cacheFile);
    await expect(asking.ask(MODELS.convert, [comments[0]])).rejects.toThrow('EISDIR');
  });

  it('asks Codex in its cloud environment, with the model and effort it credits', async () => {
    process.env.CODEX_CLOUD_ENV = 'chess';
    const argsFile = join(dir, 'args.json');
    const saveArgs = `require('node:fs').writeFileSync('${argsFile}', JSON.stringify(process.argv.slice(2)));`;
    process.env.CODEX_BIN = script('saving-codex', `${FAKE_CODEX}${saveArgs}`);
    const writers = [{ model: 'gpt-6.3-astra', effort: 'medium' }] as const;
    const asking = runner(await answersFile(), { writers });
    const answers = await asking.ask(MODELS.explain, [comments[0]]);
    expect(answers.get(comments[0].id)).toMatchObject(writers[0]);
    const args: string[] = JSON.parse(readFileSync(argsFile, 'utf8'));
    expect(args.join(' ')).toMatch(
      /^exec --cloud --env chess --model gpt-6.3-astra --effort medium --output-last-message \S+ -$/,
    );

    process.env.CODEX_BIN = script('failed-codex', `${FAKE_CODEX}process.exitCode = 1;`);
    const failed = runner(await answersFile(), { writers });
    await expect(failed.ask(MODELS.explain, [comments[0]])).rejects.toThrow('without an answer');
  });

  it('answers from the file alone without the model', async () => {
    const cacheFile = await answersFile([comments[0], comments[1]]);
    await withClaude(join(dir, 'missing'), async () => {
      const fromFile = runner(cacheFile, { callModel: false });
      expect(ids(await fromFile.ask(MODELS.convert, [comments[0]]))).toEqual([comments[0].id]);
      expect(ids(await fromFile.ask(MODELS.retry, [comments[1]]))).toEqual([]);
    });
  });
});
