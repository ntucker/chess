# Opportunity guide

An opportunity opens like an opening: a tree, shown beside the board, of every line where the
opponent can go wrong after our move. The goal is to learn what is needed to play it. Screens and the
clickable mockup (Stafford Gambit as Black, lichess 1400, after 4…dxc6):
[plan](https://claude.ai/artifact/TvyVSDyL6USJXXMYf1dEjB), version 5. Each piece copies the rules it
builds into its section here, so the plan doesn't depend on that link. The opportunity Definition and
scores are in [opportunities.md](opportunities.md); this plan changes only how they are shown.

## Decisions (Nathaniel, 2026-12-01 to 2026-12-02)

- The opportunities area is a list and one opened opportunity, in place on the board page. The board
  stays on screen. Opening a row is a history entry; Back returns to the game and list as left.
- Hovering a row (holding it on a phone) previews it on the board. A hold never selects text (#319).
- The opened opportunity is a tree. It is the same component as the opening book's tree: open by
  default in an opportunity, folded in the book with only the current line open. Each branch has a
  fold arrow (›).
- Every path where the opponent can go wrong shows, at whatever point. Example: 6.Bg5? and then
  7.Bxd8?; 6.h3 Bxf2+ 7.Kxf2 Nxe4+ and then 8.Kg1?, 8.Ke1? or 8.dxe4?.
- Every opponent move shows its share for the opponent's band (`opponentBand`). Our moves never do.
- Hovering a tree row draws its last three moves at once on the position before them, with numbered
  arrows: 1 our move that led there (dashed), 2 their reply (red when it is a mistake), 3 our answer.
  No animation. Deeper rows carry the line further. Leaving the row puts the board back.
- Clicking a tree row jumps the game to that branch, as the scoresheet does. Hover only previews.
- The pieces that make the trap work are labelled on the board ("bait", "aims at f2", "target").
- Room stays for #288 (a trap's invariant pieces): labels are where those would show.

## Shape

- A list row reads as cause and effect: the name, then the line, e.g.
  "after 5.d3 36%: 5…Bc5 · 6.Bg5? 15% Nxe4! #", a "+n" chip for further mistakes, the progress
  mark, and the three meters (Set up, Trapped, Gain). Set-ups further down a listed set-up sit under
  it as indented rows; the rest collapse into one "n set-ups further down" row.
- The opened opportunity: back button, name, meters; a one-line idea note; then the tree. "Get
  there" is the route to the set-up with its share. "White's replies" (the opponent's) lists each
  reply of 5% or more in some band, walked to its end (mate, concrete, or open): their move (red with "?" when a mistake, ✗ in
  the margin), our answer in green, their share on the right, a cost chip (−53) or # for mate, and a
  shield with "best" on the best defence.
- The address holds the opened opportunity (`opportunity` search param, not a start param); the game
  is `gameReducer`'s; the pointed row is `peek`'s, which holds only the moves the row draws (arrows
  are derived from them). Everything else is derived; a live guide stores no tree. A preview never changes the game. `guidance.ts` alone hides; the mode alone reveals or tests.
- No number reads our own moves' frequency, and our moves are never picked by it: `guideOrder`,
  `mistakeLine` and `punishingReply` (which takes `guideOrder`'s first) must not feed the tree.
- The best defence is the first line of the set-up's full search, which the measure already asks for:
  stored even under 5%, with `bestPlay` on it, walked to the end of that search. The shield is derived
  from our score there (`bestPlay` is White's; read it with `scoreFor`'s side), not a marker.

## Pieces

### Piece 1: Back

Done: #316 (opening a row is `router.push(opportunityHref(…))`; header back via
`useBackFromOpportunity`).

### Piece 2: Row preview

Done: #317 (pointer `setup` variant, `SetupPreview`). #319 (no text selection under a held button on
a touch screen) is open.

### Piece 3: Stored set-ups in the app

Rows are the lesson's positions with `setup` (no shipped lesson has one yet; today
`lessonOpportunities` in `src/lesson/opportunities.ts` ranks marked mistakes by `Mistake.gain`). Set
up is reach to the position before the entering move; Trapped and Gain are `setupTrapped` and
`setupPayoff` over `bestPlay`, per band. `Mistake.gain` and `guideOrder` leave the list. The
`opportunity` param becomes the set-up's position key, and opening a row no longer moves the game
(today it plays the line to the cue). A key that is no set-up in the lesson shows the list. Ships
with a Stafford re-import from the committed answers files.

### Piece 4: Keep the lines

`measureSetup` (`src/opportunity/setups.ts`) also returns its walk as nodes by position, not just the
`Outcome` sums. Today only replies at the set-up are judged (`likelyMistakes`), outcomes are memoised
by position (a graph, not lines), and the unplayed remainder is added to the best move's weight, so
walk weights are not shares. Each node holds: at our turns, the move the walk chose; at theirs, each
walked reply with its true share and, where it loses `MISTAKE_LOSS` (screened then confirmed as at the
set-up), its cost; at a leaf, its end (mate, concrete, or open). An estimate returns no walk. Pure,
with tests. Judging deeper replies adds full searches: report the count on Stafford. Can start now.

### Piece 5: Importer writes the tree

Needs 3 and 4. For each stored set-up, the importer writes Piece 4's walk: every opponent reply of 5%
or more in some band, the best defence (Shape), and our move at each of our turns where it is not a
book move (a new marker; `LessonMove.found` stays book-only). Our move is the walk's choice in the
1400 band, as the route's is. A nested set-up is derived (a node of ours whose position has a flagged
reply), not read from a stored `setup`, since the importer keeps set-ups only at 10 points or more
from before the entering move. `guideSetups.ts`, `writeSetups`, `lesson.ts`, `check.ts`. Re-import
Stafford and report its size and answers asked before and after (the Caro-Kann is already 5.3 MB).
Other lessons wait on a size cap Nathaniel sets.

### Piece 6: Shared fold-able tree

Needs 3 and 5; can start on fixtures after 4. `src/lesson/opportunityGuide.ts`,
`opportunityGuide(lesson, setupKey, band)`: nodes, shares, best defence, end kind, nested set-ups,
and the list row's cause → effect text. One tree component, extracted from the opening list's branch
rows: open in an opportunity, folded in the book with the current line open. Rows as in Shape; the
opponent's share on every opponent move. Until Piece 8, the name is the entering move and there is no
note. Click jumps the game. The detail reads `withSavedFinds(picked, saved)` before `withOpenings`,
which drops counts. Indented list rows are nested set-ups with a stored `setup`; the rest count in
"n further down". While `opportunity` is set, `usePages` leaves Android Back to the router (today it
takes Back whenever the page is not home). Proving test, on shipped Stafford at 1400: 5.d3 Bc5 flags
6.Bg5 and 6.Nc3, has a best defence, and has 6.Bg5 Nxe4 as a nested set-up; built again from the
lesson with `games` removed from every learner move, the guide is deep-equal.

### Piece 7: Tree row preview

Needs 6. Hovering or holding a tree row previews it as in Decisions, with a ring on the mistake's
square. Check multi-arrow looks at `/dev/drawings`.

Built: `guideRowPreview` (`opportunityGuide.ts`) reads a row's last three moves and the position
before them (`GuideRowPreview`); "Get there" draws the learner's move before the opponent's, theirs,
then the entering move. Arrows: 1 in the plan tone, dashed; 2 in the danger tone with its square
ringed where a mistake, else as an alternative; 3 in the main tone. As with the list, the preview
ends when the mouse or focus leaves the tree, or the holding finger lifts. The pointer carries the
row's moves rather than its node key, as the list's carries its set-up, since the guide is built
above `useLesson`.

### Piece 8: Names and ideas

Needs 5. A `name` on the entering move and the set-up's idea as a `Note` there, with which pieces
matter, written by the explain step at import. Once 7 has landed, the preview labels those pieces from
the idea's drawings ("bait", "aims at f2", "target").

### Piece 9: Practice inside a guide

Needs 6. Blocked until Nathaniel rules on both open points. The opponent steers to before the
entering move, then plays `countedReplies` (10% or more, over every band); each branch gets a progress
mark. Open: (a) the guide's moves count as book in the guide's walk only (recommended), since today a
clean run and passed marks walk book moves only (`cleanRun.ts`); the lesson's line ends and the index
stay unchanged. (b) In Practice, where the list is hidden (`listsOpportunities`), an open guide shows
only branch marks, not the tree (recommended), so it doesn't reveal the answers.

### Piece 10: Saved and live set-ups

Needs 4 and 6. Saved finds move to version 2 (`saved.ts`, today version 1), holding the set-up; a
version-1 save is re-measured on load, not dropped. Saved finds and "From this position" open the same
guide. The first level comes from answers in the store; deeper levels fill in as Stockfish searches
(`measureSetup` behind the board). A full guide is about 50 searches at 5–6 s plus about 12 explorer
requests on a phone, roughly 5 minutes.

### Piece 11: Retire the act chips

Needs 6. Inside an opened opportunity the tree replaces Setup / Your cue / Payoff (`ActsCard`);
outside one, a cue card opens the guide.

## Risks

- Phone Back order (fixed in piece 6). Device check.
- Live guide cost on a phone (piece 10). Estimate, not measured.
- Deeper judging adds full searches to every import (piece 4).
- Lesson size and import budget once whole trees are stored (the London has about 1,500 book moves).
