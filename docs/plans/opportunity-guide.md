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
- Every opponent move shows its share for the learner's band. Our moves never do.
- Hovering a tree row draws its whole line at once on one board, with numbered arrows: 1 our move
  that led there (dashed), 2 their reply (red when it is a mistake), 3 our answer. No animation.
  Deeper rows carry the line further. Leaving the row puts the board back.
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
  reply of 5% or more, walked to its concrete end: their move (red with "?" when a mistake, ✗ in
  the margin), our answer in green, their share on the right, a cost chip (−53) or # for mate, and a
  shield with "best" on the best defence.
- The address holds the opened opportunity (`opportunity` search param, not a start param); the game
  is `gameReducer`'s; the pointed row is `peek`'s. Everything else is derived. A preview never changes
  the game. `guidance.ts` alone hides; the mode alone reveals or tests.
- No number reads our own moves' frequency (`guideOrder` and `mistakeLine` must not feed the tree).

## Pieces

### Piece 1: Back

Done: #316 (opening a row is `router.push(opportunityHref(…))`; header back via
`useBackFromOpportunity`).

### Piece 2: Row preview

Done: #317 (pointer `setup` variant, `SetupPreview`), #319 (no text selection under a held button on
a touch screen).

### Piece 3: Stored set-ups in the app

Land the app-reads work: rows become the lesson's stored set-ups (`LessonOpportunities`), replacing
the old Gain that reads our side's reply shares. Ships with the Stafford re-import. This is the
setup-importer thread's open work.

### Piece 4: Keep the lines

`setupsFrom` (`src/opportunity/setups.ts`) returns each line it walks, with every opponent mistake on
it and where it ends, not just the `Outcome` sums. Pure, with tests. Can start now.

### Piece 5: Importer writes the tree

Needs 3 and 4. For each stored set-up, the importer writes every opponent reply of 5% or more walked
to its end, the best defence (lowest child `bestPlay`), and our chosen move at each of our turns
where it is not a book move (a new marker; `LessonMove.found` stays book-only).
`guideSetups.ts`, `writeSetups`, `lesson.ts`, `check.ts`. Re-import Stafford. Watch lesson size.

### Piece 6: Shared fold-able tree

Needs 5; can start on fixtures after 4. `src/lesson/opportunityGuide.ts`,
`opportunityGuide(lesson, setupKey, band)`: nodes, shares, best defence, end kind, nested set-ups,
and the list row's cause → effect text. One tree component, extracted from the opening list's branch
rows: open in an opportunity, folded in the book with the current line open. Rows as in Shape; the
opponent's share on every opponent move. Click jumps the game. The detail reads the lesson the board
plays (`withSavedFinds(picked)`). Proving test: on Stafford 5.d3 Bc5, 6.Bg5 and 6.Nc3 are flagged, a
best defence is present, 6.Bg5 Nxe4 is a nested set-up, and no field reads our moves' games.

### Piece 7: Tree row preview and piece labels

Needs 6. Hovering or holding a tree row previews it as in Decisions: the board before our move that
led there, numbered arrows 1–3 drawn together, a ring on the mistake's square. Labels on the key
pieces come from the idea's drawings. Check multi-arrow looks at `/dev/drawings`.

### Piece 8: Names and ideas

Needs 5. A `name` per set-up and its idea as a `Note` on the entering move, with which pieces matter,
written by the explain step at import.

### Piece 9: Practice inside a guide

Needs 6. The opponent steers into the set-up and plays every reply of 10% or more; each branch gets a
progress mark. Open ruling, asked before building: the guide's moves count as book for that run
(recommended), since today a clean run allows no non-book move (`practice.ts`, `cleanRun.ts`).

### Piece 10: Saved and live set-ups

Needs 4 and 6. Saved finds (`saved.ts` version 2) and "From this position" open the same guide. The
first level comes from answers in the store; deeper levels fill in as Stockfish searches
(`measureSetup` behind the board), since a full guide is about 50 searches on a phone.

### Piece 11: Retire the act chips

Needs 6. Inside an opened opportunity the tree replaces Setup / Your cue / Payoff (`ActsCard`);
outside one, a cue card opens the guide.

## Risks

- Phone Back order: `usePages` takes Android back before the router; with a guide open, Back must
  pop the entry. Device check.
- Live guide cost on a phone (piece 10). Estimate, not measured.
- Lesson size and import budget once whole trees are stored (the London has about 1,500 book moves).
