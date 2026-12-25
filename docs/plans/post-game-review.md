# Post-game review

A Review page that judges a game move by move, like chess.com's Game Review, and after a Practice
game has the learner replay each mistake before it shows the answer. Full design (rules, layouts,
timings), revised after an adversarial review: [design
doc](https://claude.ai/artifact/NuWRdeFy8bWp91bsu1JAew); screens:
[mockups](https://claude.ai/artifact/TauxeQqXhXMLezLf8DF2og). Each piece copies the rules it builds
(thresholds, timings) into its section here, so the plan doesn't depend on those links.

## Decisions (Nathaniel, 2026-11-21)

- One Stockfish lite engine at the app's search (`APP_SEARCH`), measured on real devices first.
  Several engines at once stays a later option.
- (Changed 2026-11-25.) The headline offers the review when the game ends, in every mode. The
  scoresheet's Review button opens it at any point after the first move; a game reviewed before it
  ends counts as resigned by the side to move (`useGame`'s `toMove`). The game's page stays as it
  was, so Back returns to it and play goes on. There is no separate Resign button.
- The review adds Brilliant, Great and Miss, which only refine today's labels; `judgeMove` and live
  labels don't change.
- The graph uses softer fills than the evaluation bar (White's area `oklch(0.87 0.03 85)`, Black's
  `oklch(0.31 0.04 305)`). On a touch screen it is a scrubber: dragging moves only a line and a
  bubble, on the UI thread; lifting the finger selects that move.

## Shape

- `/review?moves=…&side=…&lesson=…`, pushed on top of the game; Back returns to it. Built on `Stage`
  on a wide page; on a narrow one, its own column of the same parts.
- It opens on "The reviews are coming in…" with the graph and a count; "First moment" lights up as
  soon as one is confirmed; the verdict and accuracies arrive when the game is checked.
- Nothing stored but the page's reducer (`ReviewScreen`, `src/review/screen.ts`); labels, moments,
  tally, accuracy and search order are pure functions of those, the moves and the analyses in the
  store, in `src/review/`. `useReview.ts` is its only React.
- (Changed 2026-12-14, PR #458.) Retry first, only for a game played in Practice (the address
  carries `mode=practice`): on the learner's mistake the best move stays hidden until a try passes
  or they press Show best. Three fixed actions (Retry, Show best, Next moment), disabled when they
  do nothing. Any other game's review (Explore, free play, imported) shows every answer and
  Stockfish's moves at once, with no Retry or Show best.
- Side lines (added 2026-12-14, PRs #446 and #459): a move other than the game's, dragged on the
  board or pressed in the move card's lists, starts the learner's line off the game, judged as the
  game's moves are. One line is kept per ply of the game it leaves. Stepping back past its first
  move returns to the game, and forward then follows the game. Before a move Retry works on, while
  its answer is hidden, another move is a try at it instead, unless it is the first move of the line
  kept there, which returns to that line. Retry and Show best do nothing on a side line.
- Explanations live in tooltips, icons over text.

## Pieces

### Piece 1: Review rules

`src/review/`: each move's label, moments, tally, lichess's accuracy formula, and which position to
search next. Tests; no screen.

- Labels: a book move (the guide's, or another opening's first move) needs no search; a forced move
  is Best, as the game labels it; a move whose needed position failed to search has no label. For a
  lesson game the base label is the game's.
- Moments: the learner's mistakes and blunders, and the first move of theirs off the guide where the
  guide recommends one of theirs (`learnerLeft` in `src/review/theory.ts`; another opening's first
  move is a pick, not a moment); where the address names no lesson, the guide is the lesson of the
  opening the game plays, and leaving it is a moment only once they've studied that lesson. Next
  moment is the earliest one not yet visited.
- Accuracy: a move scores 103.1668 e^(-0.04354 × win points lost) - 3.1669, plus 1, within 0 to
  100; a side's number is the average of its moves' swing-weighted mean and their harmonic mean
  (each move floored at 1 there, as lichess does). A move's weight is the standard deviation of the
  win percent over a window of positions ending after it, as many as a tenth of the game's moves
  (2 to 8), within 0.5 to 12. Book, forced and failed moves are left out; under 8 counted moves
  there is no number ("A brief appearance."). It shows once every searched position is final or
  failed.
- Search order: a try waiting for its search and the side line's moves go before the game's, the
  guide list's verdicts after. The game's: the move the board has rested on about a second, if
  unjudged; a full search already running; a sketch (first whole depth of at least 12) of every
  position in game order; full searches for the learner's biggest sketch drops, largest first, each
  needing the positions before and after the move and before the opponent's previous move (Miss);
  then the rest. Judging the game never searches in full a position only book moves touch, though
  the guide list may; a failed one is skipped.

### Piece 2: Review page, wide

The route and its address, the page on a wide window, the search order wired to the store
(`useNeedsStockfish`, nothing while another screen is in front; the engine manager reports a search
it gave up on, and its move shows "Try again"), `useMoveQualities` and `reviewMoves` sharing one
labelling rule, the "coming in" headline, the scoresheet's Review button and dashed ring for an
unjudged move, the move card with Stockfish's rows as score changes for the learner, the three
actions, `Tip` opening on focus with a spoken label, the gallery page.

### Piece 3: Phone layout

The review's own narrow column: one name bar, the board, a row with two step buttons around the
graph's place, the panel, the fixed action bar; the scoresheet drawer from the header. Fits 360 by
640. Phone times measured first. Nathaniel sees its preview before it lands. Android check: layout.

### Piece 4: Ways in

The lesson's game-over headline with "Review the game", and the Review button by the scoresheet in
each mode, enabled and disabled. Android check: Back button.

### Piece 5: Graph

The evaluation over the game, on a wide page and in the phone's row; moment dots, a band over the
guide's moves, the sketch hatched; the scrubber; stepping by keyboard and screen reader.
react-native-svg and gesture handler. Android check: touch, with gesture navigation on.

### Piece 6: Retry

Retry, Show best, the tries kept for each moment, Practice this line.

### Piece 7: Play on from here

The lesson page and the free-game page start from a given line; the link in the move card.

### Piece 8: New labels

Brilliant, Great and Miss: rules (a static exchange count for Brilliant; Great tuned to about one a
game on the measured games; Miss built on `refutation`, which PR #156 adds to
`src/analysis/quality.ts` for the board's red arrow, so the two agree), badges in
`src/theme/moveQuality.ts`, tooltips, contrast checks; they join the moments. As built,
the rules and thresholds are in `src/review/refine.ts`; Great's 0.10 fired 23 times on 20 club
games, about one a game.

### Piece 9: Summary

The tally, accuracies in the name bars, the four verdict lines ("Standing ovation." 90+, "Warm
applause." 75-89, "Mixed notices." 60-74, "A rough night." under 60), "A brief appearance.", First
and Next moment.
