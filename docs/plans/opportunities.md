# Opportunities

An opportunity is a position where a real opponent is likely to play a bad move, and the way to
punish it is not obvious. Opening Night finds them from lichess game counts and Stockfish, and
teaches each one in three acts by letting the learner play it. Example, from the Stafford Gambit at
the 1400 band: 36% of White players reach 5.d3 Bc5 (Act I, the setup); 15% of them then play 6.Bg5,
which gives away 43% of White's winning chances, and Black answers 6...Nxe4 (Act II, "Your cue.");
7.Bxd8 Bxf2+ 8.Ke2 Bg4# follows (Act III, the payoff).

Product plan with mockups: [product plan](https://claude.ai/artifact/Bun3eWNJZdbhDW2iAv9vAZ).
Technical plan and its adversarial review: [technical
plan](https://claude.ai/artifact/W7ri91SoRGYDqHcowjnz33). This file restates both as they are to be
built; where they differ, this file wins. Each piece's section holds the rules it builds, so the
plan doesn't depend on those links.

## Decisions (Nathaniel, 2026-11-22 to 2026-11-24)

- Real lichess counts per rating band are the source of "how often". Maia is only the fallback: in
  the app when no lichess account is connected (as its own run, labeled estimates; see Shape), and
  wherever fewer than `MIN_GAMES` of a band's games reach a position, since a share of so few games
  says nothing (Nathaniel, 2026-12-03).
- Every move the learner plays on the way to an opportunity must still be a good move (`labelMove`
  in `src/analysis/quality.ts`, where a book move counts as book).
- One entry per position, however it is reached.
- Everything has an inverse: data is stored by side (White, Black), never by role (learner,
  opponent). The same record is a trap read by the side that errs and an opportunity read by the
  other side. Which directions the app teaches is a separate product choice: it does not train
  learners to avoid their own likely mistakes.
- Traps and opportunities are one shape. "Show traps" stays a pure display setting: it only filters
  in `src/lesson/guidance.ts` and never shapes, drops or gates loaded data. Off, it hides only the
  traps the learner's side can fall into, so opportunities stay shown.
- An opportunity is ranked by what knowing it is worth, not by how bad the mistake is: score = set up ×
  trapped × gain if known (Rules), which is games reaching the cue × gain. This replaces the product plan's "how often × how bad ×
  reach", agreed by Nathaniel 2026-11-24 after the Stafford report ranked recaptures everyone finds
  (6.Bxd5 Qxd5, played by 100%) above finds whose natural reply is the wrong one (5.Nxf7, where 76%
  recapture and 8% find 5...Qe7). A find is kept only where Act III leaves the learner clearly
  better.
- The finder opens at any position (in a lesson, past a guide, in free play) and finds can be saved
  on the device. Publishing finds to other users is later and not in this plan.
- In the app, "how often" comes from the learner's connected lichess account, else (no account) Maia
  on the device, as its own run. Each run names its source.
- In Practice, an opportunity common enough to count (see "Line to pass" in Rules) is a line to
  pass, and the opponent steers into it until it is passed. Inside one, the opponent also plays
  every reply played 10% or more. A dice mode (real rates) and guides extended to every common reply
  are future ideas, not started.
- Names: "Opportunities" for the list, "Your cue." for the moment.
- Phones are first-class. The phone screens build on the phone redesign's two panes and pager.
- Saved progress is not migrated: new lines can reopen rows a learner already passed. Release notes
  say so.
- Piece B's gate (2026-11-24, #210), left to the build thread by Nathaniel and agreed by the
  planning thread. Only finds on the guide count. Score is games reaching the cue × gain, with reach
  counting every way in (Rules), since 5.d3 Bc5 6.Nc3 and 5.Nc3 Bc5 6.d3 share a cue. `minGain`
  drops the recaptures nearly everyone finds. The reach floor is 0.5%, since 1% missed 8.Ke1 Qh4+ on
  the guide. Rules hold the details and `limits.ts` the values.

## Shape

- One home for each fact. Nothing derivable is stored, and every PR lists each new stored field or
  app state and why it can't be derived; a field that can be computed from those below fails review.

  | Fact                                     | Its one home                                           |
  | ---------------------------------------- | ------------------------------------------------------ |
  | The moves of a line                      | The guide tree (`LessonPosition.moves`), as today      |
  | Games per move, per band                 | `LessonMove.games`, as today                           |
  | Games reaching a position, per band      | New: `LessonPosition.games`                            |
  | This move is the mistake                 | New: `LessonMove.mistake`, a marker on the erring move |
  | How much the mistake gives away (import) | `cost` on that marker: gates the find, and is shown   |
  | What knowing the cue is worth, per band  | `gain` on that marker, written at import; ranks only   |
  | The mistake's title in the list          | `name` on that marker, written by the explain step     |
  | The guide's verdict on a migrated trap   | `verdict` on that marker (today `Trap.verdict`)        |
  | The line a mistake starts                | The guide tree from the marked move (`mistakeLine`)    |
  | That line, where the guide would differ  | `line` on that marker, the moves after it              |

- A move's lichess share has one definition: its games over the position's explorer total where
  `LessonPosition.games` exists, else over the sum of the listed moves' games (older data). One
  function computes it, in its own module `src/lesson/share.ts` (where `gamesPlayed` moves, so
  `select.ts` and `cleanRun.ts`, which already imports `select.ts`, can both import it without a
  cycle). It works on game counts: a move's games, the listed moves' games and the position's total,
  or undefined for older data, so callers holding raw explorer counts use it too; a helper beside it
  reads a `LessonMove`'s games in one band or `'all'` (summed over every band). A move without
  counts has no share (undefined), and each caller keeps today's handling of that: `candidates`
  shows none, `countedReplies` counts the move (but see its marked-move exception in Rules), and
  `moveShares` uses its small floor. Its callers: `candidates` in `src/lesson/select.ts` (one band,
  which its rare-row rule `rareLast` reads), `countedReplies` (all bands), `moveShares` in
  `src/lesson/openings.ts` (all bands; with `bookOnly` it then renormalizes the function's values
  over the book moves to sum to one, not a second ratio, since the learner plays the book however
  rarely games do, which gives today's ratio over the book moves; where no move has counts it keeps
  today's 1 for each, so which variation line wins doesn't change before any total exists),
  `opponentModel` in `scripts/import-study/coverOpponent.ts` (its common-move filter, on the
  explorer's counts) and piece A's `repliesFrom` (the lichess host's conversion, which computes the
  same ratio until then). Piece C adds it and moves the callers onto it. The function alone alters
  no lesson until D1 or D3 writes its totals; then that lesson's shares get smaller, since unlisted
  moves join the denominator, and its rare rows and counted replies can shift slightly. A Maia share
  is a separate source for the same field: a softmax over the legal moves' policy scores (piece J).
- Derived, one pure function each in `src/opportunity/`: reach (`reachOf`, Rules), the cue's
  accepted replies (`acceptedReplies`, Rules), found rate (the sum of their shares at the cue), gain
  if known (`gainIfKnown`, `src/opportunity/gain.ts`, which the importer and the live finder both
  call; nothing else computes it), score, role (trap or opportunity, from the learner's side), the
  current act, whether a position is a cue, and whether an opportunity is a line to pass. No
  component recomputes them.
- App state the whole feature adds: saved set-ups (key `finds`) and the lichess token, each under
  its own storage key, kept as `src/resources/progress.ts` keeps progress (`storageKey`, `readStorage`,
  `writeStorage` and `subscribeStorage` from `src/context/storage.ts`), and its own parser beside
  its type, as `parseProgress` sits in `src/progress/progress.ts` (not `SavedProgress`, whose parser
  drops shapes it doesn't know, and not `Settings`, the preference record every tab syncs). The
  finder has none of its own: engine answers and lichess replies live in the Data Client store keyed
  by their request, and the finds and the next request are computed from them each render.
- Flow: lesson file or network, into the store, through the pure functions, through `guidance.ts`
  (the only place anything is hidden), into components. Components send events to reducers and never
  write derived values back.
- The host picks one source for a whole finder run (lichess when the account can answer, else
  Maia), and its finds carry that source's name; Maia's estimate for the band stands in only where
  too few games reach a position (Rules, Minimum games). A list may show a run of each,
  lichess rows first and Maia rows labeled estimates; their scores are never combined.
- Pieces E, G, I, J, K and L must be checked on Android (touch, the haptic tick, the pager, the
  sign-in redirect, the Maia worklet in `src/maia/network.ts`, on-device search, the bookmark). H's
  dot only displays, so the web check covers it.
- Code says `opportunity`, `trap` and `mistake`, never `slip` (`practice.ts` uses that for a
  learner's non-book move).

## Definition (Nathaniel, 2026-11-29)

Measured examples are on the [definition page](https://claude.ai/artifact/KwG2x7kSJstDNRimtFhNnY).
Piece M builds it and rewrites Rules to match; until then it overrides Rules, including Decisions'
"must still be a good move", the old score and "clearly better", and Shape's `gain`, `gainIfKnown`
and found rate.

**Chances.** Only the opponent's moves carry chances, so no number reads how often our side plays
a move (the learner can learn to play anything). The opponent plays each move its rating band plays
5% or more; rarer moves count as the opponent's best play. Where fewer than `MIN_GAMES` of the
band's games reach a position, Maia's shares at the band's rating stand in (Nathaniel, 2026-12-03).

**Our moves.** We choose our route, so every route of ours counts as certain, and our moves need not
be the best: a worse move can pay if it leads the opponent into mistakes (the Stafford's 3...Nc6,
the London's 6.Qa4). At each of our turns the candidates are the guide's and the study's moves plus
Stockfish's top three (the live list tries more first moves at the board, Patricia's among them:
`LIVE_SETUP_LIMITS`), each judged by Stockfish and kept only while our score against best defence
stays at `GAMBIT_FLOOR` (30%) or more; the best move always qualifies, even below it, and our own
forced mate always does. `GAMBIT_FLOOR` moves from `scripts/import-study/engineCheck.ts` to
`limits.ts`. Each set-up has one route: the guide's move, unless another candidate's expected result
against the 1400 band beats it by 5 points; the importer stores the choice. So `guideOrder`
(`src/lesson/mistakes.ts`) stops ordering our moves by games, and the gain and Found rate, which
read our side's replies, go.

**Set-up.** A set-up is a position one of our moves enters, with the opponent to move, where a
reply the band plays 5% or more is a mistake (loses `MISTAKE_LOSS` or more). Its record sits on the
position, so transpositions share it; its row starts before our entering move (in the London,
6...Ne4 7.Ba6, not 7...Qd7), at the most-reached entering move where several lead there. Positions
of ours with no such reply are routes to set-ups, not rows; set-ups further down a set-up's lines
are rows of their own and branches in its guide. Its score is reach × payoff:

- Reach is the chance that the opponent's moves lead from the board's position to the position
  before our entering move. At the set-up itself it is 1, and the row stays listed as the current
  one. From any position the list looks several moves ahead, over every route of ours, to set-ups
  up to `maxPlies` away while reach stays above `reachFloor`, and each row shows how to get there:
  the route from the board, our moves and the opponent's likely replies, ending with our entering
  move.
- Payoff is our expected score where each line ends, minus a baseline: the higher of our best-play
  score at the board's position and our best-play score before the entering move. So nothing counts
  until we are ahead of where we started, whatever our own worse moves on the way gave up is paid
  back first (a gambit that costs 15 points against best play and wins 25 more on average against
  the band pays 10), and an opponent mistake before the entering move, already in reach, is not
  counted again. Every likely mistake after it counts, later ones too, weighted by the chance of its
  whole line. Scores are Stockfish's everywhere, the start included.
- A line ends where its advantage is concrete, at `obviouslyWon` (`src/opportunity/payoff.ts`), or
  at a forced mate for us on sight, since a player at the band's level still has to find the moves.
  A line not concrete within 10 of our moves from the entering move (a setting, default 10,
  replacing Act III's stop at 6) gains nothing but keeps the cost of our own non-best moves in it:
  it counts at the best-play score before the entering move minus those costs, so engine noise
  never turns into loss.
- A set-up reached through our own concession scores at most the set-up that concession entered,
  so games that leave the route after the concession are charged too.
- The list shows the score as Set up (reach) × Trapped × Gain. Trapped is the chance of a line
  that ends above the baseline; Gain is payoff ÷ Trapped (what each such line is worth once the
  others have paid back our own worse moves), so Trapped × Gain is the payoff. A set-up with
  Trapped 0 makes no row, except a saved one: its row stays, at 0, so the learner can see it and
  unsave it.

Playing a concession raises every set-up below it, since the cost is then behind the board (5...Bc5
goes from about +8 on the board before 3...Nc6 to +20 on the board at 5.d3).

**Stored and live.** Each side's moves and counts are stored once, by side, so one record serves
both colors' lessons. The importer stores per band a set-up's concrete share and its mean score, the
other lines' share and their mean cost, and the best-play score before the entering move, and stores
the best-play score on each set-up and each guide position a set-up lies ahead of; from these any
board's payoff follows. A set-up's lines keep the counts of the opponent's replies and, where some
band has fewer than `MIN_GAMES` games at a position, Maia's share per band (`SetupMove.estimate`),
which `bandShare` reads for the thin bands. The lesson's own positions store it the same way
(`LessonMove.estimate`), at each position fewer than `MIN_GAMES` of some band's games reach,
counting a question the answer store lacks as no games. A position no band has measured yet splits
its games equally among the guide's moves.
In a set-up's lines, a band is not asked for counts below a move fewer than `MIN_GAMES` of its games
play; it stores no games there, and Maia's share stands in. The importer first selects set-ups whose
payoff from the position before the entering move is over 1 point in some rating band, plus the measured set-ups
already marked as study traps or finds, then leaves out the least worth (piece M). (It used 10
points, `MISTAKE_LOSS`, until Nathaniel's call on 2026-12-30: that floor ignores reach, and dropped
the Vienna's 4.e5, which 6.4% of games reach and which pays just under 10 points.) The live list
("From this position") sorts by score and shows any set-up with a payoff over 1 point, always
including the best few ahead of the board. Payoffs the live finder estimates from sketches are
labeled estimates and never ranked with stored ones. Besides `GAMBIT_FLOOR`, the share floor,
`MIN_GAMES`, the reach floor and this 1-point payoff floor, nothing decides a set-up:
`cueGain`, the Found rate, `minGain`, `estimateCoverage` and `keepScore` go.

**Opportunity guide.** The set-up's guide, explored like an opening guide, shows each opponent
reply the payoff follows, as far as an opponent mistake or a win for us still lies ahead
(opportunity-guide.md, Shape), and the opponent's best reply, walked through to our move limit to
show where an advantage would come from or that none does. Our moves in it are added to the guide,
not the lesson's book.

**Traps.** A trap our side can fall into is the other color's set-up, found the same way for that
color; it is scored reach × the mistake's cost (it stores only the cost) and never ranked with
opportunities.

**Lessons.** A new mark on our entering move holds the stored numbers per band (a new row in the
Shape table), while the marks on the opponent's mistakes stay as the cues. Act I ends with our
entering move, and a set-up can hold several cues, each its own "Your cue." In Practice the opponent
steers to the position before our entering move, then plays every reply 10% or more of games
(`countedReplies`, over every band), and the learner must pass each. Saved finds move to a new
format version (saved set-ups, `opportunity-guide.md` piece 10); a readable version-1 save is
measured again when opened, not dropped. The study traps measured in D3's first part get their set-ups measured
this way.

## Rules

The gate settings are in `limits.ts`, set at piece B's gate; `MIN_GAMES` is in
`src/lesson/share.ts` (Minimum games). The cost floor is `MISTAKE_LOSS` (`quality.ts`), the app's
mistake limit, and is not a gate setting.

- **Reach** of a position: the share of games that reach it when the punishing side steers toward
  it, from 1 where the finder opens or the board stands (`reachOf`). The erring side's replies add
  up, weighted by share; where the punishing side has several moves (two book moves), it takes the
  one that gets there most, since it chooses. Every move order counts, worked back ply by ply up to
  the walk's bound (the finder's `maxPlies`; a lesson's list, twice its walk's depth), and a game
  counts where it first gets there, so a repetition adds nothing. A find on the guide counts only the moves the guide plays. Each find assumes the
  punishing side steers toward it, so finds after different book moves at one position each show
  their full reach: they are alternatives, not additive. Reach is derived, never stored.
- **On the guide**: a find is on the guide (`Find.onGuide`) when the guide's moves reach a position
  where the erring side plays a mistake into its cue. Only these are ranked, kept and written into
  lessons; the rest come back apart (`FinderResult.offGuide`), as evidence.
- **Score** of an opportunity for a band: set up × trapped × gain if known (`findScore`), the three
  numbers its row shows. Set up is the reach of a position one move from the cue (any of them, for
  a find; the mistake's own, for a lesson row) and trapped the share of those games that play into
  the cue, so for a find the product is the cue's reach × gain. A cue several mistakes lead to is
  one find, shown by the mistake most games play. A gain under `minGain` makes no find, since nearly everyone punishes the mistake, and
  the walk goes on past it; an estimated gain is exempt. A find without a gain (a migrated trap not
  yet measured) has no score and lists last. Ties break by reach, then by the line. Found rate is
  shown but breaks no ties: the gain already counts who misses the punishment.
- **Gain if known**: at the cue, each reply the band plays over the share floor, weighted by its
  share, times what it gives away beside the best reply (`moveLoss` in `quality.ts`, the signed loss
  `judgement` labels by, as for cost, floored at 0 so a reply a search rates above the first line
  gives nothing), over the shares of the replies measured; where the finder measures no reply the
  gain is 0 and marked an estimate. It is what a player at the cue scores more by knowing the
  punishment than by playing as the band does: a recapture everyone finds gains nothing (6.Bxd5
  Qxd5), a cue whose natural reply is wrong gains most (5.Nxf7 Kxf7). Replies under the share floor
  are left out and the rest renormalised. Where the measured replies cover under the coverage mark
  (`estimateCoverage`) of the cue's games, the gain is an estimate and the report marks it. Each
  measured reply the cue's final analysis doesn't list takes one full search (about 60 for
  Stafford). Deriving the gain from stored moves instead, by writing each wrong cue reply as a
  marked move, is rejected for now: it would put the learner's wrong replies in the guide tree and
  change Practice's lists. A migrated trap's gain is absent, not 0, until the importer measures it
  (piece D1 for Stafford, D3 for the rest).
- **Clearly better**: a find is kept only where the learner's expected score at Act III's end is at
  least `keepScore` (0.6, a `limits.ts` gate setting). Act III follows the band's likely replies, so
  a practical trap survives where best defence would hold (6.Bc4 Ng4 is 0.58 against best defence,
  yet the replies 1400s play walk into mate). The report marks each kept find "holds" (the cue's
  best reply alone reaches `keepScore` against best defence) or "practical" (only the band's likely
  replies get there), and lists each dropped find with its Act III end.
- **Cost**: the expected score the erring side gives away beside its best move, by `judgement` in
  `src/analysis/quality.ts`. The floor is that module's mistake limit (0.10), so every opportunity's
  first move labels as a mistake or a blunder. Cost gates a find and is the number the product
  shows; ranking no longer reads it. Screens show the live verdict.
- **Share floor**: a reply played in under 5% of the games at its position (in the band) is not
  screened. It is a bare 5% test on every reply, with none exempt as some of the list's rows are.
  `limits.ts` starts it at `RARE_SHARE` (`src/lesson/select.ts`), the share under which the list
  calls a reply rare; if the gate moves it, `limits.ts` gets its own number.
- **Minimum games**: a position fewer than 100 games reach (in the band) is too thin to judge by its
  counts: where the lichess host marks it thin (`repliesFrom`), or, without asking, where the counts
  along the way show fewer play into it (the most any way in has shown so far). There Maia's
  estimate for the band stands in (`repliesAt`, in both finders and in the importer's gain per band
  at a cue; a set-up's stored tree keeps Maia's share per band for it, `SetupMove.estimate`, read by
  `bandShare`); the walk carries the count down, so the positions after it ask Maia alone. A later
  way in that shows enough lifts it: the walk walks it again by its counts and forgets the moves it
  took there and the positions only those reached (`Walk.holds`). A Maia run has no thin positions;
  its walk ends at the reach floor and the ply cap.
- **Line to pass**: an opportunity whose mistake `countedReplies` counts (`src/lesson/cleanRun.ts`:
  10% over all bands, or the most played reply). Other finds show in the list and the finder but are
  never required. Piece C adds one exception to `countedReplies`, beside `COUNTED_SHARE`: a marked
  move without counts never counts (today a move without counts does). Today's traps are notes, not
  moves a clean run plays, so this keeps the migrated trap lines out of Practice's clean runs and
  steering, as they are now; without it each would become a required line. Once the importer writes
  its counts, the 10% rule applies to it like any other move.
- **The cue's accepted replies**: the punishing side's moves in the cue position's final analysis
  that label best or good beside its first line and still win at least the cost floor over the
  punishing side's score before the mistake (`acceptedReplies`). The punishing side's moves (its
  accepted replies and its Act III moves) are book moves where the punishing side is `Lesson.side`,
  else ordinary moves (a migrated trap that `Lesson.side` falls into): only `Lesson.side`, the side
  the learner plays, has book moves (`lesson.ts`, `check.ts`). A guide move at a cue that isn't one
  of them is listed in the report (`Find.guideReply`) for a person to check before merge.
- **The erring side's Act III moves** stay ordinary moves. Where the guide already has moves at one
  of its positions, Act III follows the first of them by the choice rule (`guideOrder`, below) and
  adds nothing, so the tree stays the one source for that line. Only where the guide has none does
  it add one reply: the most played, which `countedReplies` keeps, or, where the position is thin,
  Maia's likeliest. That reply is then the only one in the tree there, so a clean run plays through
  it, and it never adds a second line to pass (where the erring side is `Lesson.side`, a migrated
  trap, that move is not a book move, so a clean run never plays it and it adds no line to pass
  either). Where the guide's move is a better defence than the payoff assumed, Act III ends (its
  ends below); it never adds a competing move to force the payoff. These guide moves are every move
  the guide has at the erring side's position, book or not.
- **The punishing side's Act III moves** also prefer the guide, by a different test: where the
  choice rule (`guideOrder`, below) gives the punishing side a guide move there, Act III follows its
  first as long as that move gives back less than `MISTAKE_LOSS` beside Stockfish's best in the same
  position, so the tree stays the one source for the line; otherwise, or where the guide has none,
  it plays Stockfish's best, which the importer writes into the tree beside the guide's (a book move
  where the punishing side is `Lesson.side`, an ordinary move otherwise, so the tree stays the one
  source there too). Piece B's report counts how often Act III kept the guide's move and lists each
  override (`Find.disagreements`), as the lesson's D1 or D3 pull request does: the guide's own move
  costs a mistake's worth there, so a person looks at it before merge.
- **Act III** follows those moves for both sides. It ends where the game is over (`gameResult`; its
  end score is then the result), at an obvious win, after six of the punishing side's moves, or
  where, after an erring-side guide move, the punishment wins less than `MISTAKE_LOSS` over the
  punishing side's score before the mistake (both signed by `forSide`, unrounded, as `judgement`
  measures). The win is obvious (`obviouslyWon`) when the punishing side scores at least 0.8
  (`scoreFor`), has no mate to play out, isn't behind in material (`balance`), and either its
  second-best move also wins or it is three points up. `keepScore` judges the find at that end. The
  0.8, the three points and the six moves are `limits.ts` settings.
- **Sketch and full**: a sketch is a search that reached at least `SKETCH_DEPTH`
  (`src/evaluation/evaluation.ts`); full is the app's search (`APP_SEARCH`). Sketches screen
  replies; only full searches confirm a find or set a stored cost or gain; the live list's gain may
  rest on sketches until full results arrive. Analyses stay keyed as the store keys them.

## Pieces

### Piece A: Finder core

`src/opportunity/`, pure like `src/review/`: no React, lichess, Stockfish builds or file access.
Tests use hand-made fixture answers, including the Stafford 6.Bg5 find.

- One function of the answers known so far, like the review's `nextSearch`: it takes the start line,
  the side looking for opportunities, the limits, and lookups for the replies (each move's share of
  the games at the position, and whether the position is too thin to judge; `repliesFrom` turns
  lichess counts into that, dropping moves `recordedMove` rejects but counting their games), Maia's
  estimate where the counts are thin, analyses (sketch or final) and the guide's moves (a lesson's
  moves at a position, by the choice rule `guideOrder`) that the host has so far. It returns the
  finds so far (kept, dropped as not clearly better, and off the guide; Rules) and the requests
  still missing, most useful first: a position's replies (its counts, or Maia's estimate), a sketch,
  or a full search, each naming its line and position. It takes no band, since the host's answers
  belong to one. The script loops over it; the app derives it from the store. No async generator and
  no queue. The hosts take the guide's moves from `guideOrder`.
- The walk is best-first by reach from the start (reach 1), on `LikeliestFirst`
  (`src/lesson/likeliestFirst.ts`, made generic over what it holds). At the erring side's turn it
  screens every reply over the share floor with a sketch, confirms each reply at or over the cost
  floor with full searches, then asks for the cue position's replies (found rate) and has Act III
  built from there (Act III is not part of the walk). Replies under the cost floor, and mistakes
  whose gain is under `minGain`, continue the walk. At the punishing side's turn it follows the
  guide's moves, else Stockfish's best. The walk stops where the game is over, below the reach floor
  (along the path it arrived by, since it is best-first by that), or past the ply cap (counted in
  full); at a thin position it and Act III read Maia's estimate (Rules). One find per cue; a
  position reached again isn't walked again unless another way in lifts it from thin, but its reach
  counts every way in (Rules). Every move goes through `legalChild` (`walk.ts`), which throws on an
  illegal one, since every source promises legal moves.
- Its own floors and caps are named settings in `src/opportunity/limits.ts`, set at piece B's gate:
  the share floor (`RARE_SHARE`), the estimate's coverage mark, `keepScore` and `minGain` from
  Rules, the Act III caps, a reach floor (0.5%) and a ply cap (24 plies past where the finder
  opens). `MIN_GAMES` is in `src/lesson/share.ts` (Rules).
- The cost floor has no value of its own: the finder reads `MISTAKE_LOSS` from `quality.ts`, where
  piece A exports it and `moveLoss` (the signed loss `judgement` labels by) and builds
  `LEAST_LOSS`'s mistake entry from it, so 0.10 lives in one place. The gate does not change it,
  since that would change the app's mistake label too.

### Piece B: Report script

A script that runs the core over the Stafford lesson only, with the importer's lichess explorer
(`lichessExplorer`, `scripts/import-study/popularity.ts`) and Node Stockfish, and writes a ranked
report to the project files. It changes no lesson file. Its answers go in the shared answer stores
(`scripts/import-study/answerStore.ts`), where piece D1 reads them; commit them. It runs on lichess,
with Maia's estimate at thin positions (Rules, Minimum games).

Gate: Nathaniel reads the top 20 finds and the dropped ones and sets the `limits.ts` settings that
Rules and piece A name (not the cost floor) before any lesson file changes. The report prints the
limits it ran with. Set 2026-11-24 (Decisions).

### Piece C: Lesson data

- Format: `LessonPosition.games` (games reaching the position, per band of
  `Lesson.popularity.ratingBands`; absent means not measured) and `LessonMove.mistake` (`{ cost?,
  gain?, name?, verdict?, line? }`: cost (one value) and gain (one per band of
  `Lesson.popularity.ratingBands`) as above, absent only on migrated guide traps until the importer
  step measures them (piece D1 for Stafford, D3 for the rest; a study's trap may cost under the
  floor, D3); `name` a short title for the list;
  `verdict` the `Trap` verdict it replaces; `line` below). Format 4: a note's trap idea becomes a
  `mistake` idea naming the marked move, which an older app can't read.
- The `Trap` idea goes. Each existing trap idea (254: 172 in position notes, 82 in move notes)
  becomes guide-tree moves with the marker on its first move. A guide trap's line is the author's
  content and is kept exactly: every move of it goes into the tree where it isn't there yet, the
  learner's punishing moves as book moves where the guide books no other (as Act III writes them),
  every other move as an ordinary one. Only a trap that keeps its mark writes moves: of two traps
  with one first move, the first in file order, and none whose mark the engine check or the checker
  takes off (the importer builds the lesson again keeping only the marks that survived, until no
  other goes), so the lesson behaves as before apart from its kept traps. The line a marked move
  starts is read from the tree (`mistakeLine`, `src/lesson/mistakes.ts`): the marker's `line` (the
  moves after it, each a guide move at its position) where stored, else at each position the first
  move by Act III's choice rule, ending where the tree does or on a repetition. That rule
  (`guideOrder`) picks the moves a line may play: where the learner punishes, its book moves, or its
  unmarked moves where it has no book move; where the opponent punishes, its unmarked moves; where
  either side errs, every move. It sorts the opponent's moves most played first over all bands,
  uncounted moves last, ties in the file's order, and keeps the learner's in the file's order, since
  the learner can play whichever move it learns. `line` is stored exactly where that rule wouldn't
  give the intended line (it would play another branch, or go on past its end), and the importer
  keeps it so when popularity counts change the rule's pick. The same rule covers the lines the
  finder builds (D1, D3): an Act III that ends before the tree does, or leaves the rule's branch,
  stores `line`, so piece E reads one stored end for both. Where one first move has two study lines,
  the mark keeps the first note's, and the PR lists the other. The note stays where it was, and its
  trap idea becomes a `{ type: 'mistake', move }` idea naming the marked move, from which the app
  derives the trap card's line. The engine judges each marker on its study line; the importer
  reports each trap whose line comes out other than the study wrote it, and each whose mark the
  engine overruled or whose verdict its line contradicts. An overruled mark goes with the notes
  naming it. A contradicted one goes too, unless the engine still calls the move a mistake or
  blunder and the punishing side is ahead at the line's end: then the mark stays with the engine's
  verdict, and only the notes that repeat the guide's side (or equal) and not the engine's go.
  A marked move of the learner's side is not a book move, so the checker's traversal (book moves for
  the learner, every opponent move) does not follow it; a position a book line also reaches still
  needs a book move, and there is no exemption for positions after a marked move. A marked move
  never satisfies or cancels the need for a book move: a learner position inside the book whose
  other moves are all marked still needs one, which `fillBook` picks as usual (`needsBookMove`,
  `src/lesson/cleanRun.ts`; decided with the planning thread in #224).
- The app reads the new shape. The trap card, its playback and landing (`LandedTrap`) behave as
  before, except for the "show traps" scope in Decisions (before, it hid every trap). The marker
  takes over two call sites of the `Trap` idea: a landed trap still explains itself with show traps
  off (`guidance.ts`), and a marked move stays out of the rare rows (`trapStarts` in
  `src/lesson/select.ts`).
- `src/lesson/share.ts` above, with `gamesPlayed` moved into it, and every caller it names moved
  onto it: `candidates` and `countedReplies` gain the position's total as a parameter, `moveShares`
  keeps its floor and book-only scaling, and `repliesFrom` and `coverOpponent.ts` drop their own
  ratio. Also `countedReplies`' exception for a marked move without counts (Rules).
- Checker rules for marked moves (legal; not a book move; `cost` at or over the floor when present,
  from 0 on a study's trap (D3);
  `line` made of guide moves and stored only where the choice rule plays another; a `losesMaterial`
  verdict holds on the line; a `mistake` idea names a marked move at its position; an opponent's
  mark whose cue a clean Practice run reaches (the book-move walk: learner book moves, any opponent
  move) must book its line's reply). README for
  `assets/lessons/` and `AGENTS.md` updated.
- No new finds: shipped lessons change only by the migration, rebuilt by the importer from committed
  answers.

### Piece E: Cue and three acts

After the side the learner doesn't play plays a marked move, the learner answers it at the cue.
Revised 2026-11-25 (Nathaniel's decision card: "Explore reveals, Practice tests"; rules agreed with
the planning thread). The mode is the only switch between revealing and testing: the cue adds no
hiding, no test and no stored state of its own. The first build (#229) hid every hint at an open
cue in Explore, held the board after a wrong try, judged tries from Stockfish's final answers and
offered Retry, Show the move and Skip; the revision removes all of it.

- The cue is not a mode. It is derived from the line (`lineCue`, `src/lesson/cue.ts`, carried
  as `LessonView.cue`): the latest marked guide move, up to the board, played by the side that
  isn't `Lesson.side`. It needs no note naming the mark, so finder marks work. It records the game's
  move at the cue (`tried`) and whether it punishes the mistake (`found`: the line's reply, or a
  move the guide books there). A mark the study already made keeps its moves, so `withFinds` only
  adds `cost` and `gain` there; a find on a new mark books every accepted reply (Rules). The
  checker rule that a mark whose cue a clean Practice run reaches books its line's reply (piece C)
  makes `found` and the clean run agree wherever the run is still clean. A learner-falls trap keeps
  the trap card and `LandedTrap`.
- Explore (`cueActs` in `guidance.ts`): the three acts and the "Your cue." headline beside every
  hint, as on any Explore position, from the cue along the line's moves the game plays, and as news
  of the line's end. A move off the line ends them at once and keeps only its ordinary move label.
  A note before the mistake that names the answer still shows (Nathaniel, 2026-11-25: Explore is
  where the learner reads). Act III: the lesson opponent plays the line's moves (`payoffReplies`,
  since the band's most played can differ from the line).
- Practice: the cue is an ordinary learner turn. Hints hide as on any learner turn, and nothing
  names the cue before the move, since naming it would hint that a punishment exists. The test is
  Practice's own: a book move keeps the run clean, anything else is the usual non-book move. After
  the learner's move a card says found or missed (`Guidance.opportunity`), from that move along the
  line and as news of its last move, the way a trap fallen into shows its card. No hold and no
  extra controls: Practice's take-back and retry apply.
- Where the acts or the Practice card show, the mistake's trap (when a note names it) shows its
  note there rather than on its own card (`Guidance.trapIn`). All of it is decided in `guidance.ts`.
- A haptic tick (`haptic('moveLanded')`) marks the cue in Explore when the opponent plays the
  mistake, not when the screen opens at the cue or the board steps back onto it. A mistake the
  learner plays for the other side ticks as their own move.
- Wide and phone: the acts as chips in a card where the trap card goes (on a phone, above the
  pages, as the trap card is), with the guide's note once the punishment lands; the Practice card
  in the same place.

### Piece F: Practice and marks

The Practice opponent steers into each opportunity that is a line to pass until it is passed
(`steering` in `marks.ts`, the clean run in `cleanRun.ts`); seen and passed marks reuse the progress
store. After E.

### Piece H: Reply-row marks

A red dot and the live cost on a marked move's row in the reply list, in Explore only. After F,
since E, F and H all touch `guidance.ts`, `screen.ts` and the candidate list.

### Piece D1: Importer step on Stafford

An opportunities step in `scripts/import-study`, before the explain step (popularity stays last),
that runs the finder for the lesson's side from the shared answer stores and writes the marked move
with its cost and its gain per band, and the accepted replies and Act III as Rules say. After the
explain step it writes the counts of every position on a find's path: each move's, and
`LessonPosition.games`, the explorer's own count of games reaching the position, never a sum of the
listed moves. Popularity, which runs after it, keeps the counts of a position it skips. The import
never asks lichess's explorer: a question the store lacks counts no games until `yarn stats` asks it
and the lesson is imported again (#450). Stafford only, with B's floors. The D1 PR lists the rows
whose rare-row or counted-reply status changed once the totals change shares, and each Act III
override of a guide move (Rules). Merges after E and F, because new lines change what the Practice
opponent plays.

As built (`scripts/import-study/finds.ts`, on lessons whose recipe sets `opportunities`, settled
with the planning thread 2026-11-25):

- The finds are the kept on-guide finds of one band's run, 1400 (`FIND_BAND`, the report's, where
  B's gate set the limits), so the lesson holds exactly the report's rows; a test pins them. A
  mistake common only in another band is not written yet; that is a known limit. Each find's gain
  is measured in every band, from that band's replies at the cue, or Maia's estimate where too few
  of its games reach it (Rules, Minimum games), and a full search of each reply the cue's analysis
  doesn't list.
- The finder orders the opponent's guide moves by their counts (`guideOrder`), but the step runs
  before popularity, so it reads a copy of the lesson counted from the stored explorer answers, as
  the report reads the shipped file, and writes into the uncounted lesson.
- The counts go on the line each mark plays (`mistakeLine`): the find's own path, except where the
  guide already marked the mistake (a migrated trap), whose mark keeps the guide's line. The counts
  can change the guide's choices, so the step then keeps every mark's line as it was
  (`keepMistakeLines`), and the line counted is the line played.
- The step needs popularity: `--no-popularity` skips it, since gains are per rating band.
- Costs and gains are stored to a thousandth.

### Piece D2: Names and notes

The explain step writes each marker's `name` and one short note per Act III move of the punishing
side, under its current guards; answers in `answers/<id>-explain.jsonl`. An audit sample is graded
before it lands.

### Piece D3: Rollout

The step runs on every lesson; `--no-model` rebuilds each exactly. The PR lists, per lesson, the
rows whose rare-row or counted-reply status changed and each Act III override of a guide move.
Cap finds per lesson by score if the files grow too much for phones (the Caro-Kann file is already
5.3 MB).

As built, first part (measuring the traps the studies drew; turning the finder on for every lesson
comes after):

- Every lesson's marks without a cost are measured in the opportunities step (`measureMarks`,
  `scripts/import-study/finds.ts`), either side's, as the finder measures a find: the cost from full
  searches before and after the mistake, and the gain in every band as a find's, for the side that
  punishes it. A trap the learner falls into holds the opponent's numbers, so the data serves both
  directions. Each mark is reached by the guide's first line to it (`linesTo`).
- Counts with totals go on each such mark's own position and its cue, where its share and gains are
  read, not on its whole path as a find's: the whole paths are about 2,650 positions, 13,000 explorer
  requests (9 hours or more at lichess's pace), against about 500 positions.
- A study's trap keeps the cost Stockfish measures even under `MISTAKE_LOSS` (decided by Nathaniel
  2026-11-26): a practical trap can give away little yet be worth knowing, such as the Queen's
  Gambit's 10...Ne4 (cost 0.054, gain 0.094 at 1400, reached in 9% of games). The checker's floor
  applies to marks without a study verdict, the finder's.

Gate before the second part (Nathaniel, 2026-11-27): the definition of a trap and an opportunity is
reworked before the finder runs on every lesson. Passed 2026-11-29: Definition above. The second
part, which scores every lesson, now waits on piece M.

### Piece M: Set-up opportunities

Builds Definition: the finder ranks set-up positions by reach × payoff and drops the three readers of
our side's shares; the importer marks our entering move and stores its numbers per band (it needs
Stockfish's evaluations, which lessons don't keep) and writes the opportunity guide into the tree;
the list starts each row before our entering move; traps rank by reach × cost. Rules and `limits.ts`
are rewritten to match. One set-up took about 12 explorer requests and 50 full searches (about 35 s
in the cloud) for 7.Ba6 in one band, and the London has about 1,500 book moves across 5 bands, so the
importer shares explorer requests between set-ups and sets a request budget per lesson before it
runs; the live finder (K) estimates payoff from sketches for the set-ups with the highest reach, and
how many opponent moves it looks ahead is set after timing it on a phone.

As built, each set-up position is kept once, from the first line into it that keeps it, except that a
book move's line replaces an exit's (below) (`scripts/import-study/guideSetups.ts`). Book moves and
exits share one order, by the share of games in the band that reaches them most
(`scripts/import-study/setupSources.ts`), and one budget per lesson: after 30,000 answers no more
are started (#475). Example: 9.2% of 1800 games reach the position after the London's 1.d4 d5 2.Bf4
e6 3.e3 Nf6, by any move order, so 4.Nf3 there is measured 9th.

Once measured, a set-up is left out when it is worth too little (Nathaniel, 2026-12-29): in every
band that scores it (at least one), it is among the lowest-scored rows of the lesson's list from the
start, set-ups and marked mistakes together, that add under 1% of all its rows' scores
(`negligibleSetups`). Marked mistakes count toward that total and always stay, and so do study traps
and finds. Example: 58 of the 85 set-ups in Berlin's shipped lesson are this small.

Off the guide (Nathaniel, 2026-12-11; #416): the importer also looks for traps past the exits, the
common opponent moves that leave the guide once the lesson is picked, and writes the lines it keeps
(`setupSources.ts` holds the thresholds). Example: the Italian guide listed only 7...d6 after 7.Nc3,
but 66% of 1800 games play 7...Nxe4. It writes no full answer to an exit (his ruling), so the
repertoire stays the study's.

### Piece G: List page

Opportunities for the lesson and the band, ranked by score (a migrated trap without a gain yet lists
after the scored rows), each row with Set up, Trapped and Gain meters, which multiply to the score, and the
passed mark; reach counts from the board's position, and a mistake the line can't reach isn't listed; tapping a row plays Act I and hands over the board at the cue. A section in the wide panel; on
phones the pager's leftmost page (opportunities, lesson, scoresheet), holding the list and the
finder's "from this position" button and source chip. The band is the opponent setting's, by
`opponentBand` in `src/lesson/select.ts` as Practice picks it. Waits on the redesign's pager and on
D1.

### Piece I: lichess connection

Sign in with lichess from the settings sheet (OAuth for apps without a server), the token kept on
the device under its own storage key (Shape), and a Data Client endpoint for the explorer with the
importer's pacing (one request every 2.5 s, moved from `popularity.ts` into a shared module both
import) and castling conversion (`lineMove` in `src/game/replay.ts`). Starts with a spike: may a
browser page and the Android app call the explorer with a user's token, and does the sign-in
redirect work on GitHub Pages and Android. If not: Maia only in the app, real counts only in shipped
lessons. `/privacy` and the Play listing's Data safety answers updated.

### Piece J: Maia shares

Reply shares from Maia's policy scores for the legal moves (the scores themselves are not shares). J
extracts the legal-move scan from `bestMove` in `src/maia/maia.ts` into a shared helper that yields
each legal move (the chessops move) with its policy slot, rebuilds `bestMove` on it (still returning
that move's UCI, so a castle stays the king taking its rook there), and exports the private
`softmax` from `src/maia/network.ts` to apply to those slots' scores only. Each share is keyed by
`lineMove` of the move (`src/game/replay.ts`), the name lesson lines and the game record, so a
castle's share matches the line. The shares form a host source labeled `maia` for a whole run.
Checks first how close they come to lichess's at the same rating. Maia finds are labeled estimates
and listed after lichess ones, never ranked together. Maia also stands in inside a lichess run at
thin positions (Rules, Minimum games).

### Piece K: Finder in the app

The core run from any position, derived from the store and memoized on its only inputs, the answers
it reads: engine answers through `useAnalysis` and replies through I or J. It has no queue of its
own. Finds join the list page as they are confirmed, each run's source named. The cue
replies' searches for the gain run at sketch depth first, and the ranking updates as full results
arrive, with no stored list.
The finder's engine searches queue behind whatever the board is
watching: they never become the newest request (the engine searches the newest position first) while
the board shows a position, or `decide` would stop the bar's and the lesson's searches. Measures
first how long the first find takes on a phone, with lichess's pacing (one request every 2.5 s) and
with Maia. After A, G, I and J.

### Piece L: Saved finds

A bookmark saves a find on the device as the same lesson fragment the importer writes (the line, the
marked move, the cue's replies and Act III), under its own storage key with its own versioned parser
(Shape; unknown versions are ignored), so it plays back through E's code. `/privacy` and the Play
listing's Data safety answers updated for the new stored value. After K and E.

As built (#260, #263): the board plays the lesson with the saved finds written in; the opportunity
list and the finder read the shipped lesson. A saved find's learner moves in Act I are book moves
where the lesson as given has no moves (past a guide line's end, so a clean Practice run plays on to
the cue) and ordinary moves where the guide has others (so the repertoire Practice tests stays the
guide's). All of a lesson's saved finds are written in one `writeFinds` call, each judged against the
lesson as given, so their order doesn't change what is booked. Reach, share and gain are stored with
the find, since the answers behind them don't outlive the session; the score is their product.
The index's line ends stay the shipped lesson's, so the marks of the rows before a lesson is picked
(`openingMarks`) can disagree with the lesson's own. Replaced by saved set-ups
(`docs/plans/opportunity-guide.md`, piece 10), which store the measured lines (`GuideLines`) in
place of one Act III, and Trapped in place of share.
