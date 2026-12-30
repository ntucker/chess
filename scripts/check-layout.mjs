#!/usr/bin/env node
/**
 * Checks the exported web app's layout in a real browser, which the
 * jsdom tests can't: they have no layout engine. It serves the export, opens
 * each board page at three phone sizes, and checks that the page fits the
 * screen without scrolling, the board's frame keeps its floor and the board
 * fills it, the board is whole and in view with its name bars, the panel
 * under it keeps its floor, no scroll view runs past a box that clips it
 * without scrolling, no scroll view's content runs off its side, an idea's
 * controls come into view as it plays, and the board is the same size on
 * every page at one screen size, whatever sits under it (pages with controls
 * under the panel, a footed panel, have their own size). Then it opens a
 * lesson at desktop sizes, where the panel beside the board takes the
 * column's height: the column ends in the window (the page's footer is below
 * it), the page as pre-rendered puts the board where the loaded lesson does,
 * the moves show two rows whole, a one-column panel is a program wide, and
 * the mode's labels aren't cut, and an idea's controls fit a two-column
 * panel's pane. Then, in a window too short for the opponent's popover or
 * for a person's menu, the foot of each scrolls into view. Then, at each width
 * of a phone, no two controls of the settings sheet share room for a finger.
 * Last, the pre-rendered home board turns around for the other side with its
 * pieces upright in their squares.
 * Screenshots of each state land in the output folder.
 *
 *   yarn expo export --platform web
 *   yarn check:layout [export folder, default dist] [screenshot folder, default layout-check]
 *
 * PAGES_BASE_PATH, as the export was built with, is the path the site is served under.
 */
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright';

const site = resolve(process.argv[2] ?? 'dist');
const shots = resolve(process.argv[3] ?? 'layout-check');
const base = process.env.PAGES_BASE_PATH ?? '';

/** The phone sizes the redesign must fit: a tall phone, the same phone with the browser's bars, and a small one. */
const SCREENS = [
  { width: 390, height: 844 },
  { width: 390, height: 664 },
  { width: 360, height: 640 },
];
/** The board, chessground's element. */
const BOARD = 'cg-board';
/**
 * The board's frame (Stage.tsx), the box `--board-min` sets the floor of. The
 * board inside it is a few pixels smaller: inside the frame's border, and
 * cut to whole device pixels per square by chessground.
 */
const FRAME = '#board-frame';
/** Squares along a board's edge. */
const SQUARES = 8;
/** Rounding a browser's layout leaves between boxes that should match. */
const SLACK = 1;

/** A lesson's idea playing back on the board. */
const IDEA_PLAYING = {
  path: '/lesson/caro-kann?moves=e2e4 c7c6 d2d3',
  act: async (page) => {
    await page.getByRole('button', { name: 'Play the plan' }).first().click();
    await page.getByRole('button', { name: 'Back to the game' }).waitFor();
  },
};

/**
 * The states to check, each a page and what to do on it. A lesson's `moves`
 * replay a game, so one address shows a line under way or past the guide.
 * `shows` names a button that must show whole.
 */
const STATES = [
  { name: 'start', path: '/' },
  { name: 'lesson', path: '/lesson/caro-kann' },
  {
    name: 'lesson-scoresheet',
    path: '/lesson/caro-kann',
    act: (page) => page.getByRole('button', { name: /^Scoresheet/ }).click(),
  },
  { name: 'lesson-line', path: '/lesson/caro-kann?moves=e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4' },
  { name: 'lesson-idea-playing', ...IDEA_PLAYING, shows: 'Back to the game' },
  { name: 'lesson-past-guide', path: '/lesson/caro-kann?moves=e2e4 c7c6 d2d4 h7h5' },
  { name: 'play', path: '/play' },
  // Controls sit under the review's panel (a footed panel), so its board is a size of its own.
  {
    name: 'review',
    path: '/review?moves=e2e4 e7e5 g1f3 b8c6&side=white',
    foot: true,
  },
  // Practice's holds twice the controls.
  {
    name: 'review-practice',
    path: '/review?moves=e2e4 e7e5 g1f3 b8c6&side=white&mode=practice',
    foot: true,
    shows: 'Show best',
  },
];

/**
 * Desktop sizes for the lesson's fitted panel: a short laptop, a wider one, a
 * tall window, and two more whose room beside the board is short of two
 * columns: one with room to spare, one too narrow for the board's limit.
 * `oneColumn` marks the sizes whose panel is one column, under tabs.
 */
const WIDE_SCREENS = [
  { width: 1000, height: 690, oneColumn: true },
  { width: 1470, height: 830 },
  { width: 1920, height: 1000 },
  { width: 1440, height: 1000, oneColumn: true },
  { width: 1100, height: 1000, oneColumn: true },
];
/** A one-column panel's width, wherever the window has room (PROGRAM_MAX in narrow.ts). */
const PROGRAM_MAX = 400;
/** A lesson part way down its guide, so the panel holds moves, an idea and a scoresheet. */
const WIDE_LESSON = '/lesson/caro-kann?moves=e2e4 c7c6 d2d4 d7d5';
/** The candidate moves' rows: buttons named by their move. */
const MOVE_ROW = /^(O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8])/;

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
};

/** Serves the export as GitHub Pages does: `/a` is `a.html` or `a/index.html`. */
function serve() {
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    const inSite = path.startsWith(base) ? path.slice(base.length) : null;
    const file =
      inSite === null
        ? undefined
        : [inSite, `${inSite}.html`, join(inSite, 'index.html')]
            .map((candidate) => join(site, candidate))
            .find(
              (candidate) =>
                candidate.startsWith(site) && existsSync(candidate) && statSync(candidate).isFile(),
            );
    if (!file) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(response);
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

/**
 * The boxes the checks read, in CSS pixels, with the frame's border and the
 * device pixel ratio, and the floors narrow.css sets, read from the page so
 * they can't drift from it.
 */
function measure({ board, frame }) {
  const box = (selector) => document.querySelector(selector)?.getBoundingClientRect().toJSON();
  const part = (name) => `[data-narrow='${name}']`;
  const program = document.querySelector(
    ['program', 'footed-program', 'paged-program', 'footed-paged-program'].map(part).join(', '),
  );
  const overflow = (element) => getComputedStyle(element).overflowY;
  const scrollViews = [...document.querySelectorAll('*')].filter((element) =>
    ['auto', 'scroll'].includes(overflow(element)),
  );
  // The pager of a phone's panel, which holds its dots (PhonePages.tsx).
  const pages = document.querySelector("[data-testid='page-dots']")?.parentElement;
  const frameView = document.querySelector(frame);
  const frameStyle = frameView && getComputedStyle(frameView);
  return {
    screen: { width: innerWidth, height: innerHeight },
    // React Native Web scrolls a view inside the document, so the page's own box shows whether it fits.
    page: box(part('page')),
    // That view clips sideways, so what runs past the page's right edge widens only the page's scroll width.
    pageWidth: document.querySelector(part('page'))?.scrollWidth,
    board: box(board),
    frame: box(frame),
    frameBorder:
      frameStyle &&
      parseFloat(frameStyle.borderLeftWidth) + parseFloat(frameStyle.borderRightWidth),
    pixelRatio: devicePixelRatio,
    column: box(part('board-column')),
    program: program?.getBoundingClientRect().toJSON(),
    boardMin: parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--board-min'),
    ),
    programFloor: program && parseFloat(getComputedStyle(program).minHeight),
    // How far each scroll view runs below the box that clips it, where that box doesn't scroll:
    // what's past it can't be reached, and the view, as tall as its content, doesn't scroll either.
    scrollsPastClip: scrollViews.flatMap((view) => {
      if (view.clientHeight === 0) return [];
      let clip = view.parentElement;
      while (clip && overflow(clip) === 'visible') clip = clip.parentElement;
      if (!clip || !['hidden', 'clip'].includes(overflow(clip))) return [];
      return [view.getBoundingClientRect().bottom - clip.getBoundingClientRect().bottom];
    }),
    // How far each scroll view's content runs past its right edge, where a view that pans only up and down can't reach it.
    // The panel's pages may widen into its margin on purpose, by a negative margin of their own.
    scrollsPastSide: scrollViews.map(
      (view) =>
        view.scrollWidth -
        view.clientWidth +
        (view === program && pages ? parseFloat(getComputedStyle(pages).marginRight) : 0),
    ),
  };
}

/** What's wrong with one state's layout, in words. */
function problems({
  screen,
  page,
  pageWidth,
  board,
  frame,
  frameBorder,
  pixelRatio,
  column,
  program,
  boardMin,
  programFloor,
  scrollsPastClip,
  scrollsPastSide,
}) {
  // A missing part or floor would skip its checks and pass: renaming one must fail here.
  const missing = [
    ...Object.entries({ page, board, frame, column, program })
      .filter(([, box]) => !box)
      .map(([name]) => `no ${name}`),
    ...Object.entries({ '--board-min': boardMin, "the panel's min-height": programFloor })
      .filter(([, floor]) => !Number.isFinite(floor))
      .map(([name]) => `no floor from ${name}`),
  ];
  if (missing.length) return missing;
  const issues = [];
  if (page.left + pageWidth > screen.width + SLACK) {
    issues.push(`the page runs off the side (${pageWidth}px wide)`);
  }
  if (page.bottom > screen.height + SLACK) issues.push(`the page scrolls (${page.bottom}px tall)`);
  if (Math.abs(board.width - board.height) > SLACK) {
    issues.push(`the board isn't square (${board.width}×${board.height})`);
  }
  if (frame.width < boardMin - SLACK) {
    issues.push(`the board's frame is ${frame.width}px, under ${boardMin}`);
  }
  // Chessground fills the frame inside its border, in whole device pixels per square, as
  // @lichess-org/chessground's render.js rounds it.
  const filled =
    Math.floor(((frame.width - frameBorder) * pixelRatio) / SQUARES) * (SQUARES / pixelRatio);
  if (Math.abs(board.width - filled) > SLACK) {
    issues.push(`the board is ${board.width}px, ${filled}px would fill its frame`);
  }
  if (board.left < -SLACK || board.right > screen.width + SLACK) {
    issues.push('the board runs off the side');
  }
  if (column.bottom > screen.height + SLACK) {
    issues.push(`the player's bar ends at ${column.bottom}px, below the screen`);
  }
  if (program.height < programFloor - SLACK) {
    issues.push(`the panel is ${program.height}px, under its ${programFloor}px floor`);
  }
  if (program.bottom > screen.height + SLACK) {
    issues.push(`the panel ends at ${program.bottom}px, below the screen`);
  }
  for (const past of scrollsPastClip.filter((past) => past > SLACK)) {
    issues.push(
      `a scroll view runs ${Math.round(past)}px past the box that clips it, so it can't scroll there`,
    );
  }
  for (const past of scrollsPastSide.filter((past) => past > SLACK)) {
    issues.push(`a scroll view's content runs ${past}px off its side`);
  }
  return issues;
}

/** Waits for the page to load what it fetches and its fonts, and for its layout to hold still for a frame. */
async function settle(page) {
  await page.waitForLoadState('networkidle');
  return page.evaluate(async (board) => {
    await document.fonts.ready;
    const frame = () => new Promise(requestAnimationFrame);
    const layout = () => JSON.stringify(document.querySelector(board)?.getBoundingClientRect());
    // Settled once the board's box is the same two frames apart; a second of frames, at most.
    let last = layout();
    for (let tries = 0; tries < 30; tries++) {
      await frame();
      await frame();
      const now = layout();
      if (now === last) return true;
      last = now;
    }
    return false;
  }, BOARD);
}

/** Whether a box around an element, such as its pane or the panel, clips its top or bottom. */
function cutOff(element, slack) {
  const { top, bottom } = element.getBoundingClientRect();
  for (let around = element.parentElement; around; around = around.parentElement) {
    if (getComputedStyle(around).overflowY === 'visible') continue;
    const box = around.getBoundingClientRect();
    if (top < box.top - slack || bottom > box.bottom + slack) return true;
  }
  return false;
}

/** Checks every state at one screen size, and returns what's wrong. */
async function checkScreen(browser, origin, screen) {
  const size = `${screen.width}x${screen.height}`;
  const context = await browser.newContext({
    viewport: screen,
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  const failures = [];
  // The first board measured on a page with controls under its panel, and on one without.
  const first = new Map();
  for (const state of STATES) {
    const where = `${size} ${state.name}`;
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(origin + state.path);
    await page.locator(BOARD).waitFor();
    await state.act?.(page);
    if (!(await settle(page))) errors.push('the layout was still moving after a second');
    await page.screenshot({ path: join(shots, `${size}-${state.name}.png`) });
    const layout = await page.evaluate(measure, { board: BOARD, frame: FRAME });
    if (state.shows) {
      const button = page.getByRole('button', { name: state.shows });
      if (await button.evaluate(cutOff, SLACK)) {
        errors.push(`the "${state.shows}" button is cut off by a box around it`);
      }
    }
    for (const problem of [...problems(layout), ...errors]) failures.push(`${where}: ${problem}`);
    if (layout.board) {
      const { width } = layout.board;
      const foot = state.foot ?? false;
      if (!first.has(foot)) first.set(foot, { where, width });
      const match = first.get(foot);
      if (Math.abs(width - match.width) > SLACK) {
        failures.push(`${where}: the board is ${width}px, ${match.width}px in ${match.where}`);
      }
    }
    await page.close();
  }
  await context.close();
  return failures;
}

/**
 * The lesson at a desktop size, pre-rendered and loaded: where the board
 * column sits, how many move rows its pane shows whole,
 * and the mode's labels cut short.
 */
function measureWide({ moveRow, fade }) {
  const box = (element) => element?.getBoundingClientRect();
  const part = (name) => document.querySelector(`[data-narrow='${name}']`);
  const scrolls = (element) => ['auto', 'scroll'].includes(getComputedStyle(element).overflowY);
  // A row is the box around its move's button, since the line that opens its traps is outside that.
  const rows = [...document.querySelectorAll('[role=button][aria-label]')]
    .filter((button) => new RegExp(moveRow).test(button.getAttribute('aria-label')))
    .map((button) => button.parentElement);
  let pane = rows[0]?.parentElement;
  while (pane && !scrolls(pane)) pane = pane.parentElement;
  const shown = pane && box(pane);
  const whole = rows.filter((row) => {
    const { top, bottom } = box(row);
    return shown && top >= shown.top - 1 && bottom <= shown.bottom - fade + 1;
  });
  const labels = [...document.querySelectorAll('[role=radiogroup][aria-label=Mode] [role=radio]')];
  return {
    screen: { width: innerWidth, height: innerHeight },
    column: box(part('board-column'))?.toJSON(),
    // A one-column panel's tabs span it.
    tabs: box(document.querySelector('[role=tablist][aria-label=Panel]'))?.width,
    rows: rows.length,
    whole: whole.length,
    modes: labels.length,
    cut: labels
      .filter((label) => label.scrollWidth > label.clientWidth + 1)
      .map((label) => label.textContent),
  };
}

/** Checks the lesson at each desktop size, and returns what's wrong. */
async function checkWide(browser, origin) {
  const failures = [];
  for (const { oneColumn, ...screen } of WIDE_SCREENS) {
    const where = `${screen.width}x${screen.height} lesson`;
    // The page as pre-rendered (no JavaScript), or the lesson once loaded.
    const look = async (loaded) => {
      const context = await browser.newContext({ viewport: screen, javaScriptEnabled: loaded });
      const page = await context.newPage();
      await page.goto(origin + WIDE_LESSON);
      if (loaded) {
        await page.getByRole('radiogroup', { name: 'Mode' }).waitFor();
        await settle(page);
        await page.screenshot({ path: join(shots, `${screen.width}x${screen.height}-lesson.png`) });
      }
      // A RegExp can't cross into the page, so its source does. The fade is NARROW_PX.fade (narrow.ts).
      const layout = await page.evaluate(measureWide, { moveRow: MOVE_ROW.source, fade: 16 });
      await context.close();
      return layout;
    };
    const [before, after] = await Promise.all([look(false), look(true)]);
    if (!before.column || !after.column) {
      failures.push(`${where}: no board column`);
      continue;
    }
    if (Math.abs(before.column.left - after.column.left) > SLACK) {
      failures.push(
        `${where}: the board moves from ${before.column.left}px to ${after.column.left}px as the lesson loads`,
      );
    }
    if (after.column.bottom > screen.height + SLACK) {
      failures.push(
        `${where}: the board column ends at ${after.column.bottom}px, below the window`,
      );
    }
    // None at all would pass the rest unchecked.
    if (!after.rows) failures.push(`${where}: no move rows`);
    if (after.modes !== 2)
      failures.push(`${where}: ${after.modes} modes, not Explore and Practice`);
    if (after.whole < Math.min(2, after.rows)) {
      failures.push(`${where}: the moves show ${after.whole} of ${after.rows} rows whole, not two`);
    }
    // A two-column panel has no tabs; a one-column panel's tabs span it, a program wide.
    if (!oneColumn && after.tabs !== undefined) {
      failures.push(`${where}: the panel is one column, ${after.tabs}px, not two`);
    }
    if (oneColumn && after.tabs === undefined) {
      failures.push(`${where}: the panel has no tabs, not one column`);
    } else if (oneColumn && Math.abs(after.tabs - PROGRAM_MAX) > SLACK) {
      failures.push(`${where}: the one-column panel is ${after.tabs}px, not ${PROGRAM_MAX}px`);
    }
    for (const label of after.cut) failures.push(`${where}: the mode's "${label}" is cut short`);
  }
  return failures;
}

/** Checks that an idea's controls fit its pane in the desktop's two-column panel, and returns what's wrong. */
async function checkWidePlaying(browser, origin) {
  const failures = [];
  for (const { oneColumn, ...screen } of WIDE_SCREENS) {
    // One column keeps the idea behind a tab, in a wider pane.
    if (oneColumn) continue;
    const size = `${screen.width}x${screen.height}`;
    const context = await browser.newContext({ viewport: screen });
    const page = await context.newPage();
    await page.goto(origin + IDEA_PLAYING.path);
    await IDEA_PLAYING.act(page);
    await settle(page);
    await page.screenshot({ path: join(shots, `${size}-lesson-idea-playing.png`) });
    const past = await page.getByRole('button', { name: 'Back to the game' }).evaluate((button) => {
      let pane = button.parentElement;
      while (pane && !['auto', 'scroll'].includes(getComputedStyle(pane).overflowY)) {
        pane = pane.parentElement;
      }
      return pane ? pane.scrollWidth - pane.clientWidth : undefined;
    });
    if (past === undefined) failures.push(`${size} playing idea: no pane scrolls its controls`);
    else if (past > SLACK) {
      failures.push(`${size} playing idea: its controls run ${past}px off the pane's side`);
    }
    await context.close();
  }
  return failures;
}

/** A phone on its side: too short for all of the opponent's popover, its search open, or of a person's menu. */
const SHORT_SCREEN = { width: 844, height: 390 };

/** Has `context` practise against Ned, whose games no site sends. */
async function playNed(context, origin) {
  const ned = { site: 'chess.com', name: 'Ned' };
  await context.addInitScript(
    (settings) => {
      const stored = Storage.prototype.getItem;
      // A preview's keys begin with a prefix of its own (`storageKey`).
      Storage.prototype.getItem = function (key) {
        return /(^|:)settings$/.test(key) ? settings : stored.call(this, key);
      };
    },
    JSON.stringify({ profile: ned, people: [{ ...ned, level: 1500 }] }),
  );
  await context.route(
    (url) => url.origin !== new URL(origin).origin,
    (route) => route.abort(),
  );
}

/** How far `part` ends below `panel`, or the screen where that ends first, once scrolled into view. */
async function pastFoot(part, panel) {
  await part.scrollIntoViewIfNeeded();
  const box = await part.boundingBox();
  const { y, height } = await panel.boundingBox();
  return Math.round(box.y + box.height - Math.min(y + height, SHORT_SCREEN.height));
}

/** Checks that the feet of the opponent's popover and of a person's menu scroll into view, and returns what's wrong. */
async function checkOpponent(browser, origin) {
  const context = await browser.newContext({ viewport: SHORT_SCREEN });
  await playNed(context, origin);
  const page = await context.newPage();
  await page.goto(`${origin}/play`);
  // The page as pre-rendered takes no press yet.
  await page.locator(BOARD).waitFor();
  await settle(page);
  await page.getByRole('button', { name: /opponent strength/ }).click();
  const popover = page.getByRole('dialog', { name: 'Opponent' });
  const past = {};
  await popover.getByRole('radio', { name: 'Ned' }).click();
  const menu = page.getByRole('dialog', { name: "Ned's games" });
  past["Ned's last action"] = await pastFoot(
    menu.getByRole('button', { name: 'Remove Ned' }),
    menu,
  );
  await page.screenshot({ path: join(shots, 'opponent-menu-short.png') });
  await page.keyboard.press('Escape');
  await popover.getByRole('button', { name: 'Add a player' }).click();
  past['the slider'] = await pastFoot(popover.getByRole('slider'), popover);
  await page.screenshot({ path: join(shots, 'opponent-short.png') });
  await context.close();
  return Object.entries(past)
    .filter(([, px]) => px > SLACK)
    .map(
      ([part, px]) =>
        `${SHORT_SCREEN.width}x${SHORT_SCREEN.height} opponent: ${part} is ${px}px out of view`,
    );
}

/** The pieces a game starts with, which the pre-rendered home board shows. */
const PIECES = 32;

/**
 * Checks the pre-rendered home board as the page's head turns it for a learner
 * whose saved side isn't the default (savedSide.ts), before any script draws
 * it, and returns what's wrong: each piece must stand in the opposite square
 * just as it stood in its own.
 */
async function checkTurned(browser, origin) {
  const context = await browser.newContext({ viewport: SCREENS[0], javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(`${origin}/`);
  const board = page.locator('[data-still=saved-side]').first();
  /** Each piece's middle, in squares from the board's top left, drawn for `side`. */
  const middles = (side) =>
    board.evaluate(
      (board, { side, squares }) => {
        document.documentElement.dataset.side = side;
        const frame = board.getBoundingClientRect();
        return [...board.querySelectorAll('use')].map((piece) => {
          const { x, y, width, height } = piece.getBoundingClientRect();
          return [x + width / 2 - frame.x, y + height / 2 - frame.y].map(
            (at) => (at * squares) / frame.width,
          );
        });
      },
      { side, squares: SQUARES },
    );
  const [drawn, turned] = [await middles('black'), await middles('white')];
  await page.screenshot({ path: join(shots, 'home-turned.png') });
  await context.close();
  if (drawn.length !== PIECES || ![...drawn, ...turned].flat().every(Number.isFinite)) {
    return [`home as pre-rendered: its board isn't drawn with ${PIECES} pieces in place`];
  }
  const opposite = (at) => SQUARES - 1 - Math.floor(at) + (at % 1);
  const astray = drawn.filter((middle, piece) =>
    middle.some((at, axis) => Math.abs(turned[piece][axis] - opposite(at)) > 0.02),
  );
  return astray.length
    ? [`home turned for the other side: ${astray.length} pieces aren't upright in their squares`]
    : [];
}

/** A phone's widths for the settings sheet, where its switches come to wrap. */
const SHEET_WIDTHS = Array.from({ length: 24 }, (_, step) => 320 + 4 * step);
/** A finger's room: `TOUCH_TARGET` in src/theme/touch.ts. */
const FINGER = 48;
/** What takes a finger in the settings sheet, but the credits' links: their boxes span lines of other text. */
const TAPPED = [
  'button',
  '[role="button"]',
  '[role="radio"]',
  '[role="switch"]',
  '[data-field-label]',
  '[data-testid="toggle-hint"]',
  'a[href$="/licenses"]',
  'a[href="https://github.com/ntucker/chess"]',
].join();

/** Checks that no two controls of the settings sheet share room for a finger, and that adding a person and their menu's controls have it, and returns what's wrong. */
async function checkSheetTaps(browser, origin) {
  const context = await browser.newContext({
    viewport: { width: SHEET_WIDTHS[0], height: 940 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  await playNed(context, origin);
  const page = await context.newPage();
  await page.goto(`${origin}/lesson/caro-kann`);
  await page.getByRole('button', { name: 'Settings' }).first().click();
  const sheet = page.getByTestId('sheet');
  await sheet.getByRole('button', { name: 'Add a player' }).waitFor();
  const failures = [];
  for (const width of SHEET_WIDTHS) {
    await page.setViewportSize({ width, height: 940 });
    await settle(page);
    const shared = await sheet.evaluate(
      (element, { tapped, slack }) => {
        const targets = [...element.querySelectorAll(tapped)].map((target) => ({
          target,
          name: target.ariaLabel || target.textContent || target.dataset.testid,
          box: target.getBoundingClientRect(),
        }));
        return targets.flatMap((one, n) =>
          targets
            .slice(n + 1)
            .filter(
              ({ target, box }) =>
                !one.target.contains(target) &&
                Math.min(one.box.right, box.right) - Math.max(one.box.left, box.left) > slack &&
                Math.min(one.box.bottom, box.bottom) - Math.max(one.box.top, box.top) > slack,
            )
            .map(({ name }) => `"${one.name}" and "${name}"`),
        );
      },
      { tapped: TAPPED, slack: SLACK },
    );
    for (const pair of shared) failures.push(`${width} settings: ${pair} share room for a finger`);
  }
  await page.screenshot({ path: join(shots, 'settings.png') });
  await sheet.getByRole('radio', { name: 'Ned' }).click();
  const menu = page.getByRole('dialog', { name: "Ned's games" });
  await menu.waitFor();
  for (const target of [
    sheet.getByRole('button', { name: 'Add a player' }),
    ...(await menu.getByRole('button').all()),
    ...(await menu.getByRole('radio').all()),
  ]) {
    // Its layout, not its box, which the menu's opening scales.
    const [name, width, height] = await target.evaluate((element) => [
      element.ariaLabel || element.textContent,
      element.offsetWidth,
      element.offsetHeight,
    ]);
    if (Math.min(width, height) < FINGER - SLACK)
      failures.push(`settings: "${name}" is ${width}x${height}, under a finger's ${FINGER}`);
  }
  await context.close();
  return failures;
}

const server = await serve();
const origin = `http://127.0.0.1:${server.address().port}${base}`;
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch();
let failures;
try {
  // Each size has its own browser context, so they run side by side.
  failures = (
    await Promise.all([
      ...SCREENS.map((screen) => checkScreen(browser, origin, screen)),
      checkWide(browser, origin),
      checkWidePlaying(browser, origin),
      checkOpponent(browser, origin),
      checkTurned(browser, origin),
      checkSheetTaps(browser, origin),
    ])
  ).flat();
} finally {
  await browser.close();
  server.close();
}

if (failures.length) {
  console.error(`Layout check failed:\n${failures.map((failure) => `- ${failure}`).join('\n')}`);
  process.exit(1);
}
console.log(
  `Layout check passed: ${STATES.length} states at ${SCREENS.length} sizes, the lesson at ${WIDE_SCREENS.length} desktop sizes, the opponent's popover, the settings sheet's taps, the turned home board. Screenshots in ${shots}.`,
);
