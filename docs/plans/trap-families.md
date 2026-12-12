# Trap families

Many punished mistakes are one trap on different boards. Teach the trap once by marking the pieces
that make it work, then let the learner find it on boards they haven't seen (#288). Builds on
[opportunity-guide.md](opportunity-guide.md); it changes no score. Boards and options:
[plan](https://claude.ai/artifact/RCTko6kFANxfknFGnuhV8d), version 9.

## Decisions (Nathaniel, 2026-12-04)

- A family is one trap: the mistakes whose answer has the same piece and landing square, the same
  aim (mate, check, or winning material), the same targets, and the same pieces of ours it can't work
  without, each on its square (Nathaniel, 2026-12-07). Targets: the king it mates or checks, the
  piece it takes when that wins material, and every piece it leaves to win next. Example: most of the
  Stafford's ...Qh2# boards are two traps: a knight on g4 guards h2 on some, a rook on h8 holds the
  open h-file on others. Their pieces that box the king in differ by board and aren't keyed. An
  answer with no target and no piece of ours it needs (a quiet move that wins nothing next) has no
  family. A chip needs a second board in the lesson; Practice order needs a second board in its clean
  run, and keys only that run's mistakes.
- The unit is the mistake row ("?") in an opened set-up's tree, not the list row: one set-up holds
  several traps. The list stays as it is.
- Marks: one shape per role, only where the arrows say nothing, in the colors the app already gives
  those meanings. No mark on the attacker, the landing square or the squares the answer crosses.
  Orange crosshair (`target`): what the trap aims at, their king or a piece of theirs the answer hits
  away from the arrow's head. Green plus badge (`main`): our pieces that back the answer; not a
  shield, which means the best defence. Red corner brackets (`danger`): their pieces that box the king
  in; the tooltip says what may stand there. Nothing on pieces the trap doesn't need: faded and
  see-through already mean other things.
- One owner per row: with Arrows on, a set-up or "?" row's preview marks its trap's parts in place
  of piece 8's idea labels; a row whose trap marks no piece keeps the labels (Nathaniel, 2026-12-11).
- Marks, chips and Practice order build on the Stafford and London reports (Nathaniel, 2026-12-07).

## Shape

- Derived in the app, nothing stored. `trapParts(position, answer)` (`src/opportunity/trapParts.ts`)
  reads one board, so it also works for live set-ups once their answer is searched.
- A trap's parts come from testing each piece: take it away, and for theirs put another there (f1
  must hold a bishop, rook or queen). Members share targets and our pieces by definition; boxing
  pieces are each board's own. Testing every board at load is too slow for a large lesson (London:
  about 6 s), so boards group by the answer's piece and landing square first (coarser than a trap, so
  no member is lost), and a group splits into traps, each board tested once, only when one of its
  rows is on screen.
- Members come from the stored set-up trees as `src/lesson/setupTree.ts` reads them, keyed with the
  existing position keys, and answers from `punishingReply`; no second derivation.
- Members are ordered by the opponent's reach to them; our moves' frequencies are never read.

## Pieces

### Piece A0: Answer every mistake

Done: #356.

### Piece A1: Family report

Stafford and London done: #379 ([report](https://claude.ai/artifact/RvZL68qhQ5M5j2PxMRiSL3)).
Its key, the answer alone, mixed traps; the trap key replaces it in the app and the report
([study](https://claude.ai/artifact/HYDr2SZf6nMZbbW8R7DrFK)). Non-gambit lessons, on the every-lesson
re-import: Ruy Lopez 62% and Slav 60% of answered mistakes share a trap with another board, like
Stafford 59% and London 65% ([report](https://claude.ai/artifact/QNcxW4gEgNL3xZFAAGJ8xE)).

### Piece B: Trap marks

Done: #384 ("?" rows), #396 (set-up rows). The shapes above on a row's preview, from the parts its
own board's test finds (Nathaniel chose this board's parts over a family's, 2026-12-07). Not as
planned: what may stand in the brackets is in the row's tooltip, not on the brackets, since the
preview ends when the pointer leaves the row. With Arrows on, #396 also marks a trap wherever
Explore shows a mistake whose answer is known: at rest after it or with a piece picked up, a
candidate previewed or dragged, a trap note pointed at or playing back.

### Piece C: Family chip

A chip on each "?" row that has a family (its icon, e.g. ♛h2#; the count in its tooltip). Tapping
steps through the members: a cut, never a slide; pieces that differ fade in; no auto-play. Done:
#383. Not as planned: Explore only, since in Practice a chip gives the answer away; the first tap
shows the likeliest other board, the row's own last.

### Piece D: Families in Practice

No new drill. Practice (opportunity-guide piece 9) orders its branches so a family's members come
together, and shows the marks only after the learner plays the answer. Done: #413, #415. Not as
planned: once a clean run meets one board of a trap, the opponent steers to its other boards, not a
fixed branch order; marks also show after a missed answer and while a trap note plays back.

## Risks

- 35-51% of a lesson's answered mistakes get no chip: no other board shares their trap, or their
  answer has none.
- Fewer rows get a family than under the answer key, and quiet set-up moves split into many small
  traps or none (London's Ne5).
- Nothing tests why a target can't escape: a threat is tested as if they passed. So f3 against a
  bishop on e4 can't tell a caught bishop from one that can retreat, and some families stay as broad
  as the answer (the Stafford's ...Bg4 hitting a queen on e2, 14 boards).
