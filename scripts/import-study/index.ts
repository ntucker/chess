/**
 * Imports a lichess study as a lesson file (format: src/lesson/lesson.ts):
 *
 *   yarn import-study caro-kann [--no-popularity]
 *
 * parse the study → read each chapter's fixed formats → take the comments as
 * AI rewrote them (./convert) → merge the chapters into one
 * position tree → turn its traps into marked moves (./mistakes) → pick book moves where the guide shows moves but
 * recommends none, and drop what Stockfish
 * contradicts (./engineCheck) → settle each mistake's line (`settleMistakes`) → give notes written on another move order to
 * the position the lesson reaches (./transpositions) → on a recipe that sets
 * `opportunities`, write the opportunity finder's finds into the tree
 * (./finds) → measure every other mark's cost and gains (./finds) → write
 * the set-ups the book moves enter and those past where games leave the
 * guide, most reached first (./setupSources, ./guideSetups), on every lesson, and score each
 * position a set-up lies ahead of → pick book moves again past the
 * replies the finds and set-ups booked → take what AI wrote for the lesson:
 * its notes reworded where a claim about how often a move is played goes
 * against lichess's counts (./explain/claims), the idea of each book move
 * nothing explains (./explain), and each set-up's name and idea
 * (./explain/setups) → drop variation names no position carries (./emptyVariations)
 * → count where each mark is judged (./finds) → add popularity →
 * checkLesson → write
 * assets/lessons/<id>.lesson, register it in src/resources/lesson.ts and list
 * it in assets/lessons/index.json, with each side's shared file (./register.ts, `derive`).
 * `caro-kann` names a study listed in studies.ts. With --no-popularity the
 * file is written without counts, replacing any it had, and without finds
 * or any mark's cost and gains (gains are per rating band).
 *
 * The import is a script: it asks no AI, and takes what AI wrote from the
 * answers files. Two commands of their own ask for what those lack:
 *
 *   yarn import-study --comments caro-kann
 *
 * before an import whose guides are new or changed, has their comments
 * rewritten (./convert), which the import takes traps and drawings from. It
 * runs no Stockfish. A comment without an answer keeps the importer's notes.
 *
 *   yarn import-study --ideas assets/lessons/caro-kann.lesson
 *
 * after an import, writes in the lesson file what no earlier run did: the
 * ideas and names no guide gives, and the notes to reword over a play claim.
 * It searches nothing the import hasn't stored, so it can run on another
 * machine. Until it has run, a lesson lacks the ideas and names that have no
 * stored answer. It refuses a lesson without popularity, which has none of the
 * set-ups whose answers it would drop.
 *
 * Both run the Claude Code CLI (`claude`, signed in, or
 * CLAUDE_CODE_OAUTH_TOKEN set), and `--ideas` needs Codex's cloud too
 * (`codex`, signed in, and CODEX_CLOUD_ENV, the cloud environment's id), which
 * writes the ideas and names, or Claude where it fails (`IDEA_WRITERS` in
 * ./convert/writers.ts). A command whose questions don't all get an answer
 * fails, keeping those it got, so run it again. Their answers are committed,
 * in scripts/import-study/answers/: the comments' in <name>.jsonl
 * (all asked again after a prompt.ts edit: about 190 requests and an hour for
 * the Caro-Kann), the ideas' in <name>-explain.jsonl, the set-ups' in
 * <name>-setups.jsonl and the reworded claims in <name>-claims.jsonl. Each
 * command drops the answers it had no use for, claims' aside. A move's idea stays when the
 * lesson changes around it as long as it still holds (`stillExplains`), an
 * edit of its prompt included: delete its file to have every one written
 * again.
 *
 * Stockfish's evaluations and the explorer's counts go into the stores every
 * lesson shares (./answerStore.ts, committed), so a rerun on any machine books
 * the same moves and writes the same counts.
 *
 * The import never asks lichess's explorer: it reads its counts from the
 * store, and a question the store lacks counts no games, so Maia estimates
 * there (`withEstimates`) and the lesson says how many it lacked
 * (`Popularity.unanswered`). The stats step asks them:
 *
 *   yarn stats [<lesson>...] [--refresh[=<time>]]
 *
 * runs the imports of these lessons (default: every one),
 * asking lichess what the store lacks and writing no lesson, so it can run in
 * the background while other work goes on; a stopped run resumes from the
 * store. It builds STATS_LESSONS lessons side by side (default 4), so lichess
 * is asked at its full rate while some wait on their searches; their
 * searches share the cores (./cpuGate.ts), and under WSL they wait while the
 * Windows machine is in use (./idleGate.ts; STATS_IDLE_GATE=0 turns that
 * off), lichess going on. Import again
 * afterwards to use the answers. With --refresh it asks
 * again what lichess answered before the run started (or before <time>, to
 * resume a stopped refresh), the new answers replacing the store's for every
 * lesson, and names the other lessons that read one of them.
 * The study and the Wikibooks pages are downloaded again on a new machine, so
 * a rebuild there is exact only while their authors haven't changed them.
 *
 *   yarn import-study --popularity assets/lessons/caro-kann.lesson
 *
 * only recounts popularity in an existing lesson file from the store: every
 * position it counts, and every position already counted, such as a find's
 * path. It refuses a lesson built without some or all counts, whose finds and
 * set-ups need a full import.
 *
 *   yarn import-study --claims assets/lessons/caro-kann.lesson
 *
 * only rewords, in an existing lesson file, the notes whose claim about how
 * often a move is played the store's counts contradict (./explain/claims):
 * what `--ideas` does first and last, alone.
 *
 *   yarn import-study --compact
 *
 * folds the stores' run files into their shards (`compactStore`): the
 * committed stores and the local ones runs with no lesson keep. Run it on
 * main only, since two branches' compactions conflict.
 *
 * The stats step asks the lichess opening explorer, which needs a lichess
 * token (a personal token with no scopes is enough): set LICHESS_TOKEN, or
 * run where a proxy adds it (Node's fetch uses HTTPS_PROXY only with
 * NODE_USE_ENV_PROXY=1, which the yarn script sets). Lichess allows about 24
 * requests a minute per account, so a first pass over the Caro-Kann takes
 * about four hours.
 * The study and the Wikibooks pages are cached in IMPORT_STUDY_CACHE
 * (default .cache/import-study). The set-up step searches on
 * IMPORT_ENGINES Stockfish engines side by side (default 1; each
 * single-threaded, so up to one per core), and works out Maia's estimates on
 * as many threads; the lesson is the same for any number.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { availableParallelism } from 'node:os';

import { INITIAL_FEN } from 'chessops/fen';
import type { Color } from 'chessops/types';

import { MISTAKE_LOSS } from '@/analysis/quality';
import { checkLesson } from '@/lesson/check';
import { withBestPlay, withMeasures, writeSetups } from '@/lesson/finds';
import type { Lesson, PopularitySources } from '@/lesson/lesson';
import { keepMistakeLines } from '@/lesson/mistakes';
import { lessonIndex } from '@/lesson/openings';
import { RATING_BANDS } from '@/lichess/explorer';
import { maiaForBand } from '@/maia/ratings';
import { APP_SEARCH } from '@/stockfish/engine';

import { countIn, readCommand, runScript, UsageError } from './cli';
import { convertChapters, convertReport, convertRunner } from './convert';
import type { Ask, Run } from './convert/ask';
import { cloudEnvironment } from './convert/codex';
import { withoutEmptyVariations } from './emptyVariations';
import { engineCheck, ENGINES_OWN, fillBook, type Evaluate } from './engineCheck';
import { explainBookMoves, explainReport, explainRunner, withoutIdeas } from './explain';
import { claimsReport, claimsRunner, correctPlayClaims, type ClaimItem } from './explain/claims';
import { explainSetups, setupRunner, setupsReport } from './explain/setups';
import { extractChapter } from './extract';
import { lessonJson } from './lessonJson';
import { sans } from './lessonWalk';
import { mergeChapters, numberedChapterName, type ChapterName, type SourceTally } from './merge';
import {
  buildKeepingMarks,
  markIds,
  markMistakes,
  settleMistakes,
  type StudyLesson,
  type StudyNote,
} from './mistakes';
import {
  addPathCounts,
  type LessonFind,
  lessonFinds,
  measureMarks,
  recountCounted,
  withFinds,
} from './finds';
import { cpuGate, limitCpu } from './cpuGate';
import { bandHosts } from './finderHost';
import {
  boardScores,
  measureSources,
  NEGLIGIBLE_SHARE,
  splitNegligible,
  SETUP_BUDGET,
  type SetupSource,
} from './guideSetups';
import { closeWhileBusy, onWsl } from './idleGate';
import { lichessFetch } from './lichessFetch';
import { nodeMaiaShares } from './maia';
import {
  addPopularity,
  type BandShares,
  countedKeys,
  lichessExplorer,
  type LichessExplorer,
  withEstimates,
  withEstimatesFrom,
} from './popularity';
import {
  derive,
  indexedLessons,
  indexedWith,
  readLessonFile,
  rederive,
  registered,
  writeDerived,
} from './register';
import { type Reconsider, reconsiderPage, reconsiderReport, report, sourceReport } from './report';
import { setupSources } from './setupSources';
import { nodeStockfish } from './stockfish';
import { compactStores, LOCAL_STORE_ROOT } from './answerStore';
import { INDEX_FILE, lessonFile, ROOT } from './paths';
import { refuseLegacyFiles } from './migrateAnswers';
import {
  parseStudy,
  withNamedFrom,
  withoutLeadComments,
  withoutComments,
  withoutLines,
  withReplies,
  withTrapStarts,
  type Chapter,
} from './study';
import {
  credit,
  lessonInfo,
  STUDIES,
  type ChapterSource,
  type StudySource,
  type WikibooksSource,
} from './studies';
import { noteTranspositions } from './transpositions';
import { wikibooksPgn } from './wikibooks';

/** Each lesson's traps that lost their mark or had their verdict corrected, as a page for a person (`reconsiderPage`). */
const RECONSIDER = join(ROOT, 'scripts/import-study/reconsider');
const CACHE = process.env.IMPORT_STUDY_CACHE ?? join(ROOT, '.cache/import-study');
/** The count the environment variable `name` sets, else `fallback`; checked before any request, so a bad value stops the run first. */
const countSetting = (name: string, fallback: number) =>
  countIn(name, process.env[name] ?? String(fallback));
/** The engines the set-up step searches on. */
const ENGINES = countSetting('IMPORT_ENGINES', 1);
const USAGE = `Usage: yarn import-study <${Object.keys(STUDIES).join('|')}> [--no-popularity] | --comments <name> | --popularity <lesson file> | --ideas <lesson file> | --claims <lesson file> | --compact; yarn stats [<lesson>...] [--refresh[=<time>]]`;

async function main() {
  refuseLegacyFiles();
  mkdirSync(CACHE, { recursive: true });
  const [first, ...rest] = process.argv.slice(2);
  if (first === '--popularity') return editLesson(rest, recounted);
  if (first === '--comments') {
    await convertedGuides(STUDIES[onlyName(rest, Object.keys(STUDIES))], { callModel: true });
    return;
  }
  if (first === '--ideas') return editLesson(rest, withNewIdeas);
  if (first === '--claims') return editLesson(rest, withNewClaims);
  if (first === '--compact') {
    readCommand({ usage: USAGE, names: 0, flags: {} }, rest);
    compactStores();
    compactStores(LOCAL_STORE_ROOT);
    return;
  }
  if (first === '--stats') return askStats(rest);
  const { names, flags } = readCommand({
    usage: USAGE,
    names: 1,
    known: Object.keys(STUDIES),
    flags: { 'no-popularity': 'nothing' },
  });
  const [name] = names;
  if (!name) throw new UsageError(USAGE);
  // The import never asks lichess's explorer, so it never waits on it: `yarn stats` does.
  const explorer = lichessExplorer({ asks: 'none' });
  const counting = !flags['no-popularity'];
  const built = await buildLesson(STUDIES[name], { counting, explorer });
  writeBuilt(counting ? { ...built, lesson: estimated(built.lesson) } : built);
  reportUnanswered(built.lesson.id, explorer);
}

/** The one name a command takes, one of `known` where given. */
function onlyName(args: readonly string[], known?: readonly string[]): string {
  const [name] = readCommand({ usage: USAGE, names: 1, known, flags: {} }, args).names;
  if (!name) throw new UsageError(USAGE);
  return name;
}

/** Rewrites the lesson file `args` names as `edit` makes it, and what the app reads beside the lessons. */
async function editLesson(args: readonly string[], edit: (lesson: Lesson) => Promise<Lesson>) {
  const file = onlyName(args);
  writeLesson(file, checked(await edit(readLessonFile(file))));
  rederive(INDEX_FILE);
}

/** `--popularity`: `lesson` with the store's counts. */
async function recounted(lesson: Lesson): Promise<Lesson> {
  // A recount updates the counts only: a lesson built without any would still lack its finds and
  // set-ups, and one built without some would keep those measured as if there were no games.
  if (!lesson.popularity || lesson.popularity.unanswered)
    throw new Error(`${lesson.id} was built without some or all counts: import it again instead`);
  const explorer = lichessExplorer({ asks: 'none' });
  const counted = await withPopularity(await recountCounted(lesson, explorer.ask), explorer);
  reportUnanswered(lesson.id, explorer);
  return estimated(counted);
}

/** `--ideas`: `lesson` with what AI writes in it, asked for where no answer is stored. */
async function withNewIdeas(lesson: Lesson): Promise<Lesson> {
  // Throws where Codex isn't set up: Claude is only the backup for when it fails.
  cloudEnvironment();
  if (!lesson.popularity)
    throw new Error(
      `${lesson.id} was built without popularity, so without set-ups: import it again`,
    );
  const stockfish = await nodeStockfish();
  try {
    const explorer = lichessExplorer({ asks: 'none' });
    const written = await withIdeas(withoutIdeas(lesson), stockfish.evaluate, explorer, {
      callModel: true,
    });
    // A damaged lesson file asks fewer questions, so only one the checker passes drops answers.
    const passed = checked(written.lesson);
    written.saveUsed();
    return passed;
  } finally {
    stockfish.stop();
  }
}

/** `--claims`: `lesson` with its wrong play claims reworded. */
function withNewClaims(lesson: Lesson): Promise<Lesson> {
  const claims = claimsRunner(runOf(lesson, '-claims', { callModel: true }));
  // No `saveUsed`: on notes reworded before, it would drop the answers that reworded them.
  return withPlayClaims(lesson, lichessExplorer({ asks: 'none' }), claims.ask);
}

/**
 * `yarn stats [<lesson>...] [--refresh[=<time>]]`: asks lichess what the
 * imports of these lessons (default: every one) read and the store lacks, by
 * running them and writing no lesson. `--refresh` asks
 * again what lichess answered before the run started, or before `<time>`
 * (ISO 8601), which resumes a refresh that stopped.
 */
async function askStats(args: readonly string[]) {
  const {
    names: ids,
    flags: { refresh },
  } = readCommand(
    {
      usage: USAGE,
      names: Infinity,
      known: Object.keys(STUDIES),
      flags: { refresh: 'maybe time' },
    },
    args,
  );
  // As the store writes times, so they compare as text.
  const askAgainBefore = refresh && (refresh === true ? new Date() : refresh).toISOString();
  if (askAgainBefore)
    console.log(
      `refreshing answers from before ${askAgainBefore}; to resume: --refresh=${askAgainBefore}`,
    );
  // One explorer for every lesson, so a question two lessons read is asked once.
  const explorer = lichessExplorer({
    token: process.env.LICHESS_TOKEN,
    asks: 'missing',
    askAgainBefore,
  });
  const asked = ids.length ? ids : Object.keys(STUDIES);
  /** The positions the lessons asked about count, for naming the other lessons a refresh changes. */
  const counted = new Set<string>();
  /** How many lessons it builds side by side. */
  const sideBySide = countSetting('STATS_LESSONS', 4);
  const failed: string[] = [];
  const statsFor = async (id: string) => {
    console.log(`stats: ${id}`);
    // A lesson that fails to build must not keep the rest from their answers.
    try {
      const { lesson } = await buildLesson(STUDIES[id], { counting: true, explorer });
      if (refresh) for (const key of countedKeys(lesson.positions)) counted.add(key);
      console.log(`stats: ${id} done`);
    } catch (error) {
      console.error(`stats: ${id} failed`, error);
      failed.push(id);
    }
  };
  // Lessons side by side, so while one waits on its searches another has lichess questions ready.
  // Their searches share the cores, and stop while the machine is in use.
  const gate = cpuGate(availableParallelism());
  limitCpu(gate);
  const watching =
    onWsl() && process.env.STATS_IDLE_GATE !== '0' ? closeWhileBusy(gate) : undefined;
  const waiting = [...asked];
  try {
    await Promise.all(
      Array.from({ length: Math.min(sideBySide, waiting.length) }, async () => {
        for (let id = waiting.shift(); id; id = waiting.shift()) await statsFor(id);
      }),
    );
  } finally {
    watching?.();
  }
  if (failed.length) process.exitCode = 1;
  const others = refresh ? lessonsCounting(counted).filter((id) => !asked.includes(id)) : [];
  if (others.length)
    console.log(
      `The new answers replace the store's for these lessons too, which rebuild with them: ${others.join(', ')}`,
    );
}

/** Says how many of the questions `explorer` was asked the store had no answer to, and how to fill them in. */
function reportUnanswered(id: string, explorer: LichessExplorer) {
  const { unanswered } = explorer.sources();
  if (unanswered)
    console.log(
      `${unanswered} explorer questions have no answer in the store yet, so count no games and Maia estimates there: \`yarn stats ${id}\` asks lichess, then import again`,
    );
}

interface BuildOptions {
  /** Whether the lesson gets popularity, and the finds, measures and set-ups that need it (`--no-popularity` is false). */
  readonly counting: boolean;
  /** One explorer for the finds' counts and popularity, so both read one answer per position. */
  readonly explorer: LichessExplorer;
}

/**
 * The lesson `study` imports, with what its reports need. It writes no lesson
 * file: only the answers it gets, to the stores and answers files, and the
 * engine report in the cache. It asks no AI: what the answers files lack stays
 * as the guides have it (`--comments` and `--ideas` ask for it).
 */
async function buildLesson(study: (typeof STUDIES)[string], options: BuildOptions) {
  const engines: { stop(): void }[] = [];
  try {
    return await buildWithEngines(study, options, engines);
  } finally {
    // Also when the build fails, so the stats step can go on to the next lesson.
    for (const engine of engines) engine.stop();
  }
}

/** `buildLesson`, adding each engine it starts to `engines` for the caller to stop. */
async function buildWithEngines(
  study: (typeof STUDIES)[string],
  { counting, explorer }: BuildOptions,
  engines: { stop(): void }[],
) {
  const { info, chapters, extracted } = await convertedGuides(study, { callModel: false });
  const chapterName: ChapterName = (title, chapter) => {
    const from = study.from[chapter.source ?? 0];
    // A Wikibooks chapter is titled with its variation's name, the opening's own untitled.
    return 'study' in from
      ? (from.chapterName ?? numberedChapterName)(title, chapter)
      : title || undefined;
  };
  const tally: SourceTally[] = [];
  const merged = mergeChapters(info, chapters, extracted, chapterName, tally);
  // Tallies go by each source's place in the recipe, which can list a study twice; the lesson credits it once.
  console.log(sourceReport(study.from.map(credit), tally));
  if (merged.start !== INITIAL_FEN)
    throw new Error('The engine plays lines from the standard start');
  const stockfish = await nodeStockfish();
  engines.push(stockfish);
  // The app's own search judges the traps and their lines, where the app tells the learner its verdict.
  const deeper = await nodeStockfish(APP_SEARCH);
  engines.push(deeper);
  const engineFile = join(CACHE, `${merged.id}-engine.json`);
  // Why each trap lost its mark, from the build that took it off.
  const reasons = new Map<string, string>();
  const built = await buildKeepingMarks(async (keep) => {
    const checked = await checkTraps(
      merged,
      keep,
      { quick: stockfish.evaluate, deeper: deeper.evaluate },
      study.gambit,
    );
    for (const { mark, reason } of [...checked.engineReport.marks, ...checked.settled.unmarked])
      if (reason) reasons.set(mark, reason);
    return checked;
  });
  let { lesson } = built;
  const { filled, engineReport, settled, traps } = built;
  const { filled: booked, ended } = filled.report;
  const enginesOwn = booked.filter(({ why }) => why === ENGINES_OWN).length;
  console.log(
    `book filled: ${booked.length} moves picked where the guide recommended none (${enginesOwn} the engine's own, no guide's), ${ended.length} lines ended where the engine overruled every move and named none (${engineFile})`,
  );
  const { gambits, unbooked, unreachable, cut, dropped, refilled, verdicts } = engineReport;
  console.log(
    `engine check: ${verdicts.length} trap verdicts corrected, ${gambits.length} mistakes kept for attack and traps, ${unbooked.length} book moves overruled (${cut.length} cut, the guide's only move; ${refilled.filled.length} picked again among the guide's others, ${refilled.ended.length} ended where it overruled them all and named none), ${unreachable.length} more left unreachable, ${dropped.length} notes dropped`,
  );
  const { changed } = settled;
  // Each trap that lost its mark, with the guide that draws it, for a person to reconsider. The
  // tallies hold the very notes each source gave, which the traps carry on.
  const guideOf = (note: StudyNote) => {
    const source = tally.findIndex((given) => given?.notes.has(note));
    return source < 0 ? undefined : credit(study.from[source]).title;
  };
  const unmarked = settled.unmarked.map(({ note, ...trap }): Reconsider => {
    const reason = trap.reason ?? reasons.get(trap.mark);
    const guide = guideOf(note);
    const words = note.original ?? note.text;
    return { ...trap, words, ...(guide && { guide }), ...(reason && { reason }) };
  });
  console.log(
    `mistakes: ${traps.length} traps in the notes, ${built.tried.size} marked, ${changed.length} with the guide's line in place of the study's, ${unmarked.length} whose mark went (${engineFile})`,
  );
  writeFileSync(
    engineFile,
    `${JSON.stringify({ ...filled.report, ...engineReport, mistakes: { changed, unmarked } }, null, 2)}\n`,
  );
  const transposed = noteTranspositions(lesson);
  lesson = transposed.lesson;
  console.log(
    `transpositions: ${transposed.moved} positions took the notes of a move order the lesson doesn't play`,
  );
  let finds: LessonFind[] = [];
  // Finds come from lichess's counts, and their gains are per rating band, so they need popularity.
  if (study.opportunities && counting) {
    // The finder picks guide moves by their counts, as the report does on the shipped file.
    finds = await lessonFinds(
      await addPopularity(lesson, explorer.ask, sourcesOf(explorer)),
      explorer.ask,
    );
    lesson = withFinds(lesson, finds);
    console.log(
      `opportunities: ${finds.length} finds written: ${finds.map(({ find }) => sans(lesson, [...find.line, find.mistake])).join('; ') || 'none'}`,
    );
  }
  // The traps the studies drew, measured as finds are (gains are per rating band too).
  if (counting) {
    const measures = await measureMarks(lesson, explorer.ask);
    lesson = withMeasures(lesson, measures);
    const cheap = measures.filter(({ cost }) => cost < MISTAKE_LOSS).length;
    console.log(`marks measured: ${measures.length}, ${cheap} cheaper than a mistake`);
  }
  // The set-ups the book moves and the exits lead to, measured in every band like the finds.
  if (counting) {
    // The guide's moves past each set-up are picked by their counts, as the finds' are.
    const counted = await addPopularity(lesson, explorer.ask, sourcesOf(explorer));
    const { hosts, scouts, maia, stop } = await bandHosts(counted, RATING_BANDS, explorer, ENGINES);
    try {
      // Past the exits, the moves that pick the lesson, after which the app keeps it off the guide.
      const picks = lessonIndex(indexedWith(INDEX_FILE, counted))[lesson.id].lines.map(
        ({ moves }) => moves,
      );
      const sources = await setupSources(counted, hosts, picks);
      const found = await measureSources(counted, sources, hosts, { scouts });
      // Every set-up written once to judge them: the kept set-ups' boards are among these.
      const all = writeSetups(lesson, found.setups, found.bestPlay);
      // Any band's host will do: the bands share their searches.
      const [boards, allCounted] = await Promise.all([
        boardScores(all, hosts[0]),
        addPopularity(all, explorer.ask, sourcesOf(explorer)),
      ]);
      // With Maia's estimates where counts are thin, as the written lesson gets them, from the
      // hosts' threads, which wait at the CPU gate as `yarn stats` needs.
      const judged = await withEstimatesFrom(withBestPlay(allCounted, boards), (line, band) =>
        maia.shares(maiaForBand(band), line),
      );
      const { kept, dropped } = splitNegligible(lesson, judged, found.setups);
      lesson = withBestPlay(writeSetups(lesson, kept, found.bestPlay), boards);
      // A dropped set-up's booked reply can have hidden boards that now lead to a kept one.
      const opened = await boardScores(lesson, hosts[0]);
      lesson = withBestPlay(lesson, opened);
      const measured = sources.slice(0, sources.length - found.skipped.length);
      const tally = (of: readonly SetupSource[]) => {
        const book = of.filter(({ from }) => from === 'book').length;
        return `${book} book moves and ${of.length - book} exits`;
      };
      console.log(
        `set-ups: ${kept.length} written from ${tally(measured)}: ${kept.map(({ line }) => sans(all, line)).join('; ') || 'none'}; ${dropped.length} left out as adding under ${NEGLIGIBLE_SHARE * 100}% of the lesson's value in every band that scores them: ${dropped.map(({ line }) => sans(all, line)).join('; ') || 'none'}; ${found.asked} answers asked, ${tally(found.skipped)} left unmeasured past the budget of ${SETUP_BUDGET}; ${found.differing} band choices off the stored lines`,
      );
      console.log(
        `board scores: ${Object.keys(boards).length + Object.keys(opened).length} positions searched in full`,
      );
    } finally {
      stop();
    }
    // A find or set-up can book a reply in a study's side line where the book has no next move,
    // so pick book moves past those replies.
    const pastReplies = await fillBook(lesson, stockfish.evaluate);
    lesson = pastReplies.lesson;
    console.log(
      `book filled past the finds and set-ups: ${pastReplies.report.filled.length} moves picked, ${pastReplies.report.ended.length} lines ended`,
    );
  }
  const written = await withIdeas(lesson, stockfish.evaluate, explorer, { callModel: false });
  lesson = written.lesson;
  const named = withoutEmptyVariations(lesson);
  lesson = named.lesson;
  console.log(`variations dropped for naming no position: ${named.dropped.join(', ') || 'none'}`);
  if (counting) {
    lesson = await addPathCounts(lesson, finds, explorer.ask);
    lesson = await withPopularity(lesson, explorer);
  }
  return { lesson, chapters, extracted, unmarked, verdicts, unanswered: written.unanswered };
}

/**
 * The chapters of `study`'s sources and what they say, their comments rewritten
 * by AI: with the answers `answers/` holds for the lesson, and where it lacks
 * them and `asking` calls the model, with new ones.
 */
async function convertedGuides(study: (typeof STUDIES)[string], asking: Asking) {
  const info = lessonInfo(study);
  const chapters: Chapter[] = [];
  for (const [source, from] of study.from.entries()) {
    const read = await sourceChapters(from, info.side);
    const lichess = 'study' in from ? from : undefined;
    const credited = credit(from);
    const writtenFor = lichess?.writtenFor !== info.side ? lichess?.writtenFor : undefined;
    const recommends = writtenFor && lichess?.recommends;
    chapters.push(
      ...read.map((chapter) => ({
        ...chapter,
        source,
        ...(credited.video && { video: credited.url }),
        ...(writtenFor && { writtenFor }),
        ...(recommends && { recommends }),
        ...(lichess?.replays && { replays: lichess.replays }),
      })),
    );
  }
  const converter = convertRunner(runOf(info, '', asking));
  const conversion = await convertChapters(
    chapters.map((chapter) => extractChapter(chapter, info.side)),
    converter.ask,
  );
  console.log(convertReport(conversion.report));
  if (converter.unanswered() > 0)
    console.log(
      `${converter.unanswered()} of the comments' questions have no stored answer: to have them converted, first run yarn import-study --comments ${info.id}`,
    );
  converter.saveUsed();
  return { info, chapters, extracted: conversion.extracted };
}

/** Writes the lesson `buildLesson` built, its reconsider page, registry entry and index line. */
function writeBuilt({
  lesson,
  chapters,
  extracted,
  unmarked,
  verdicts,
  unanswered,
}: Awaited<ReturnType<typeof buildLesson>>) {
  // The checker, the index and the registry each refuse a lesson by throwing, so all come before any
  // write: a lesson file written without its registry entry or index line fails lesson.test.ts.
  checked(lesson);
  const derived = derive(indexedWith(INDEX_FILE, lesson));
  const registryFile = join(ROOT, 'src/resources/lesson.ts');
  const registry = registered(readFileSync(registryFile, 'utf8'), lesson.id);
  // From the lesson as written, since a find can mark again a move whose study mark went.
  const markedIds = markIds(lesson);
  const unmarkedNow = unmarked.filter(({ mark }) => !markedIds.has(mark));
  if (unmarkedNow.length > 0) console.log(reconsiderReport(unmarkedNow));
  const reconsider = reconsiderPage(lesson, unmarkedNow, verdicts);
  writeLesson(lessonFile(lesson.id), lesson);
  writeReconsider(lesson.id, reconsider);
  writeFileSync(registryFile, registry);
  writeDerived(INDEX_FILE, derived);
  console.log(report(lesson, chapters, extracted));
  if (lesson.popularity && unanswered > 0)
    console.log(
      `${unanswered} questions about ideas, set-up names and play claims have no stored answer, so the lesson lacks them: yarn import-study --ideas ${lessonFile(lesson.id)}`,
    );
}

/**
 * `merged` with its traps marked (only those `keep` names, if given), its book
 * filled, checked with Stockfish (as a `gambit`'s, if it is one), and its marks settled.
 */
async function checkTraps(
  merged: StudyLesson,
  keep: ReadonlySet<string> | undefined,
  { quick: evaluate, deeper }: { readonly quick: Evaluate; readonly deeper: Evaluate },
  gambit?: boolean,
) {
  const marked = markMistakes(merged, keep);
  const filled = await fillBook(marked.lesson, evaluate);
  const checked = await engineCheck(filled.lesson, evaluate, { gambit, deeper });
  const settled = settleMistakes(checked.lesson, marked.traps);
  return {
    lesson: settled.lesson,
    tried: markIds(marked.lesson),
    traps: marked.traps,
    filled,
    engineReport: checked.report,
    settled,
  };
}

/**
 * A lesson's committed answers file for one model step: `''` holds the
 * model's conversions, `-explain`, `-setups` and `-claims` the other steps'
 * answers, so a rerun rebuilds the same lesson file.
 */
const answersPath = (lessonId: string, step: AnswersOf) =>
  join(ROOT, `scripts/import-study/answers/${lessonId}${step}.jsonl`);
type AnswersOf = '' | '-explain' | '-setups' | '-claims';

/** Whether a command asks AI for what the answers files lack: only `--comments`, `--ideas` and `--claims` do. */
type Asking = Pick<Run, 'callModel'>;

/** This run of one model step on `lesson`: with its answers file for the step. */
const runOf = (
  { id, side }: Pick<Lesson, 'id' | 'side'>,
  step: AnswersOf,
  { callModel }: Asking,
): Run => ({ learner: side, cacheFile: answersPath(id, step), callModel });

/**
 * `lesson`, which has only its guides' notes, with what AI writes in a finished
 * lesson: a note on each book move nothing explains, a name and idea on each
 * set-up, and the notes whose claims about how often a move is played
 * `explorer` contradicts reworded. The guides' notes are reworded first, so
 * the ideas are asked beside the notes the lesson file shows, and `--ideas`
 * asks what an import does. `unanswered` counts the questions with no stored
 * answer where `asking` calls no model; where it does, one left without an
 * answer throws (`ModelRunner.ask`). `saveUsed` drops the answers for ideas the
 * lesson no longer has; not those for claims, since a note reworded before
 * doesn't ask for its answer again.
 */
async function withIdeas(
  lesson: Lesson,
  evaluate: Evaluate,
  explorer: LichessExplorer,
  asking: Asking,
) {
  const claims = claimsRunner(runOf(lesson, '-claims', asking));
  const explainer = explainRunner(runOf(lesson, '-explain', asking));
  const setupNamer = setupRunner(runOf(lesson, '-setups', asking));
  const guides = await withPlayClaims(lesson, explorer, claims.ask);
  const explained = await explainBookMoves(guides, explainer.ask, evaluate);
  console.log(explainReport(explained.report));
  // After the book moves' notes, so a set-up's idea is asked with the note its entering move shows.
  const named = await explainSetups(explained.lesson, setupNamer.ask);
  console.log(setupsReport(named.report));
  const written = await withPlayClaims(named.lesson, explorer, claims.ask);
  return {
    lesson: written,
    unanswered: claims.unanswered() + explainer.unanswered() + setupNamer.unanswered(),
    saveUsed: () => {
      explainer.saveUsed();
      setupNamer.saveUsed();
    },
  };
}

/** `lesson` with the notes whose claims about how often a move is played `explorer` contradicts reworded, as `ask` answers. */
async function withPlayClaims(lesson: Lesson, explorer: LichessExplorer, ask: Ask<ClaimItem>) {
  const corrected = await correctPlayClaims(lesson, ask, explorer.prefetch);
  console.log(claimsReport(corrected.report));
  return corrected.lesson;
}

/** Where the shares `explorer` gives and Maia's estimates (`maiaBandShares`) come from. */
const sourcesOf =
  (explorer: LichessExplorer): (() => PopularitySources) =>
  () => ({ ...explorer.sources(), maia: RATING_BANDS.map(maiaForBand) });

/** The shipped lessons that count one of the positions at `keys`, so read its explorer answers. */
function lessonsCounting(keys: ReadonlySet<string>): string[] {
  return indexedLessons(INDEX_FILE)
    .filter(({ positions }) => countedKeys(positions).some((key) => keys.has(key)))
    .map(({ id }) => id);
}

/**
 * `lesson` with its popularity counted by `explorer`, each mark keeping its
 * line, and Maia's estimates where too few games reach a position.
 */
async function withPopularity(lesson: Lesson, explorer: LichessExplorer): Promise<Lesson> {
  // Dated by when lichess gave the counts, which a rerun reads from the store.
  const counted = await addPopularity(lesson, explorer.ask, sourcesOf(explorer), (asked) => {
    if (asked % 50 === 0) console.log(`popularity: ${asked} positions`);
  });
  return keepMistakeLines(lesson, counted);
}

/**
 * `lesson` with Maia's estimates where its counts are thin (`withEstimates`):
 * the last step before writing it, which `yarn stats`, writing no lesson,
 * skips, since they run on this thread outside its CPU gate.
 */
const estimated = (lesson: Lesson) => withEstimates(lesson, maiaBandShares);

/** Maia's shares at each band's rating (`maiaForBand`). */
const maiaBandShares: BandShares = (line, band) => nodeMaiaShares(maiaForBand(band))(line);

/** `lesson`, once the checker passes it; throws with its first problems otherwise. */
function checked(lesson: Lesson): Lesson {
  const problems = checkLesson(lesson);
  if (problems.length > 0) {
    console.error(problems.slice(0, 20));
    throw new Error(`${problems.length} problems: the importer made a lesson the checker refuses`);
  }
  return lesson;
}

/** Writes lesson `id`'s reconsider page (`reconsiderPage`), or removes it where there is none. */
function writeReconsider(id: string, page: string | undefined) {
  const file = join(RECONSIDER, `${id}.md`);
  if (page === undefined) {
    rmSync(file, { force: true });
  } else {
    mkdirSync(RECONSIDER, { recursive: true });
    writeFileSync(file, page);
  }
}

/** Writes `lesson`, which `checked` has passed, to `file`. */
function writeLesson(file: string, lesson: Lesson) {
  const json = lessonJson(lesson);
  writeFileSync(file, json);
  console.log(`wrote ${file}: ${Buffer.byteLength(json)} bytes`);
}

/**
 * The chapters `from` gives a lesson that teaches `side`, with the replies it
 * names in words and where its comments' traps start.
 */
async function sourceChapters(from: ChapterSource, side: Color): Promise<Chapter[]> {
  const chapters =
    'study' in from ? await studyChapters(from) : await wikibooksChapters(from, side);
  const replied = from.replies ? withReplies(chapters, from.replies) : chapters;
  return from.trapStarts ? withTrapStarts(replied, from.trapStarts) : replied;
}

async function studyChapters(from: StudySource): Promise<Chapter[]> {
  const pgn = from.file
    ? readFileSync(join(ROOT, 'scripts/import-study/sources', from.file), 'utf8')
    : await studyPgn(from.study);
  const read = parseStudy(pgn, from.chapters);
  const trimmed = from.leave ? withoutLines(read, from.leave) : read;
  const kept = from.unsaid ? withoutComments(trimmed, from.unsaid) : trimmed;
  return from.namedFrom
    ? withoutLeadComments(withNamedFrom(kept, from.namedFrom), from.namedFrom)
    : kept;
}

async function wikibooksChapters(from: WikibooksSource, side: Color): Promise<Chapter[]> {
  const { replies: _replies, trapStarts: _trapStarts, ...options } = from;
  return parseStudy(await wikibooksPgn(wikibooksPage, { ...options, learner: side }), () => true);
}

const lichessGet = lichessFetch();

/** The study's PGN, downloaded once into the cache. */
async function studyPgn(studyId: string): Promise<string> {
  const file = join(CACHE, `${studyId}.pgn`);
  if (!existsSync(file)) {
    const response = await lichessGet(`https://lichess.org/api/study/${studyId}.pgn`);
    if (!response.ok) throw new Error(`lichess answered ${response.status} for study ${studyId}`);
    writeFileSync(file, await response.text());
  }
  return readFileSync(file, 'utf8');
}

/** Wikimedia's API answers 429 to shared cloud addresses; index.php's raw pages do not at this pace. */
const WIKIBOOKS_PACE_MS = 1500;
const WIKIBOOKS_TRIES = 6;
let lastWikibooksFetch = 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A Wikibooks page's wiki source, downloaded once into the cache; undefined
 * when the page does not exist (cached as an empty file).
 */
async function wikibooksPage(title: string): Promise<string | undefined> {
  // Named by a hash: a title names every move, too long for a file name deep in a line.
  const file = join(CACHE, 'wikibooks', `${createHash('sha1').update(title).digest('hex')}.wiki`);
  if (!existsSync(file)) {
    const url = `https://en.wikibooks.org/w/index.php?title=${encodeURIComponent(title)}&action=raw`;
    let response: Response;
    // Wikibooks still answers 429 after about 50 pages from a shared cloud address: wait and try again.
    for (let attempt = 1; ; attempt++) {
      const wait = lastWikibooksFetch + WIKIBOOKS_PACE_MS - Date.now();
      if (wait > 0) await sleep(wait);
      lastWikibooksFetch = Date.now();
      response = await fetch(url);
      if (response.status !== 429 || attempt === WIKIBOOKS_TRIES) break;
      console.log(`Wikibooks answered 429 for ${title}: trying again in ${attempt * 30} s`);
      await sleep(attempt * 30_000);
    }
    if (!response.ok && response.status !== 404) {
      throw new Error(`Wikibooks answered ${response.status} for ${title}`);
    }
    mkdirSync(join(CACHE, 'wikibooks'), { recursive: true });
    writeFileSync(file, response.ok ? await response.text() : '');
  }
  return readFileSync(file, 'utf8') || undefined;
}

runScript(main);
