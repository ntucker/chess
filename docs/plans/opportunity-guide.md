# Opportunity guide

An opportunity opens like an opening: a tree, shown beside the board, of every line where the
opponent can go wrong after our move. The goal is to learn what is needed to play it. Screens and the
clickable mockup (Stafford Gambit as Black, lichess 1400, after 4…dxc6):
[plan](https://claude.ai/artifact/TvyVSDyL6USJXXMYf1dEjB), version 5. The opportunity Definition and
scores are in [opportunities.md](opportunities.md); this plan changes only how they are shown.

## Decisions (Nathaniel, 2026-12-01 to 2026-12-03)

- The opportunities area is a list and one opened opportunity, in place on the board page. Opening a
  row is a history entry; Back returns to the game and list as left.
- Hovering a row (holding it on a phone) previews it on the board.
- The opened opportunity is a tree, the same component as the opening book's. It folds as the book
  does and opens each branch as the board plays through it, so playing moves reveals the trap stage
  by stage. Its rows navigate to other traps; on wide screens it sits below the moves.
- While a guide is open, the candidate rows carry the trap's steps: "Sets the trap" on the entering
  move; on an opponent reply its share (and its pawn change among Stockfish's top moves), # or
  best-defence shield, then our answer; on our answer "Punishes …" or "Keeps the trap". A
  mistake's cost is in its "?" badge's tooltip. Explore only, since Practice tests them.
- Every path where the opponent can go wrong shows, at whatever point. Example: 6.Bg5? and then
  7.Bxd8?; 6.h3 Bxf2+ 7.Kxf2 Nxe4+ and then 8.Kg1?, 8.Ke1? or 8.dxe4?.
- Every opponent move shows its share for the opponent's band. Our moves never do, and nothing picks
  our moves by how often we play them.
- Hovering a tree row draws its last three moves at once on the position before them, with numbered
  arrows: 1 our move that led there (dashed), 2 their reply (red when it is a mistake), 3 our answer.
  No animation. Clicking a row jumps the game to that branch, as the scoresheet does.
- The pieces that make the trap work are labelled on the board. Room stays for #288 (a trap's
  invariant pieces): labels are where those would show.
- A guide's move the book doesn't play is its own kind (`LessonMove.guided`, labelled
  "opportunity"), never book. It counts toward a clean run only while that guide is open.

## Shape

- A list row: the set-up's name, its cause → effect line (e.g. "5…Bc5 · 6.Bg5? 15% Nxe4! #"), a
  "+n" chip for further mistakes, the progress mark, and the meters (Set up, Trapped, Gain). Nested
  set-ups sit under it; the rest collapse into one "n set-ups further down" row. Each set-up is
  listed once: the lesson's row, else Saved, else the finder.
- The opened opportunity: back button, name, meters, the idea note, then the tree. "Get there" is
  the route to the set-up with its share. Every opponent reply of 5% or more in some band shows at
  the set-up. Past it, a position's replies all show where one leads to a trap (it is a mistake,
  its line ends in our mate or `obviouslyWon`, or a reply after it leads to one), so the
  alternatives stay in sight; else the line ends. A reply shows their move (red with "?" when a
  mistake), our answer in green, their share, a cost chip (−53) or # for mate, and a shield on the
  best defence.
- In Explore, a candidate move on the way to any of the lesson's traps, ours or theirs, shows the
  chance games reach one once it is played, counting only the opponent's moves; where our next move
  sets one it reads "You set X next" instead (Nathaniel, 2026-12-10; #404–#407, #409).
- The best defence is the first line of the set-up's full search, stored even when no game plays it.
- State: the address holds the opened opportunity, `gameReducer` the game, `peek` the pointed row.
  Everything else is derived. A preview never changes the game. `guidance.ts` alone hides; the mode
  alone reveals or tests.

## Pieces

### Piece 1: Back

Done: #316.

### Piece 2: Row preview

Done: #317, #319.

### Piece 3: Stored set-ups in the app

Done: #322. Not as planned: marked mistakes no set-up row holds keep rows ranked by `Mistake.gain`
until every lesson is re-imported.

### Piece 4: Keep the lines

Done: #324. `measureSetup` returns its walk, judging replies at every depth as at the set-up. A
reply's weight in the walk is still not its share. Stafford: 2,207 → 2,629 answers asked.

### Piece 5: Importer writes the tree

Done: #344, #353. The tree is stored under the set-up (`SetupMeasure.lines`), not in the guide's
moves. It keeps the replies some band's games play plus the best defence; our move is the 1400
band's walk choice. Nested set-ups are derived from the tree. Stafford: 101,639 → 267,763 bytes.
Other lessons wait on a size cap Nathaniel sets.

### Piece 6: Shared fold-able tree

Done: #330. While a guide is open, Back and Escape close it before turning the phone's page.

### Piece 7: Tree row preview

Done: #351. Not as planned: the preview lasts until the pointer or focus leaves the tree or the
finger lifts, as in the list, not per row.

### Piece 8: Names and ideas

A name and an idea note per set-up, on the set-up (`SetupMeasure.name`, `SetupMeasure.idea`), so
move orders that reach it share them; written by the explain step at import. The preview of a list
row, and of the guide's first-level replies, labels the pieces the idea draws: "bait", "→f2",
"pins", "guards", "target". Labels fit one square; a square where a previewed move lands keeps its
number. Done: #350. Practice hides both, since they give the trap away.

### Piece 9: Practice inside a guide

Done: #364. In Practice an open guide lists only the replies a run passes (`countedReplies`), each
with its mark, and no answers, tree or meters. Its walk keeps the lesson's book moves beside the
guide's; one the guide's lines don't go on from ends its line (#369). The opponent steers to before
the entering move. Done also in #371 for saved and found guides. Not as planned: there a reply
counts by its one source's share (10%+ or most played), since that guide has no games over every
band and sources never mix.

### Piece 10: Saved and live set-ups

Done: #354. Not as planned: a saved or live guide has no "Get there" share, and a save whose measure
finds no trap keeps that result, Trapped 0 and Gain 0, so it isn't measured again (#496).

### Piece 11: Retire the act chips

Done: #349. Outside an opened guide, the cue's card opens the guide where its mistake is played.

## Risks

- Live guide cost on a phone (piece 10): about 50 searches at 5–6 s plus about 12 explorer requests,
  roughly 5 minutes. Estimate, not measured.
- Lesson size once every lesson stores trees (the London has about 1,500 book moves).
