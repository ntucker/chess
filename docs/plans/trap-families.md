# Trap families

Many punished mistakes are one trap on different boards. Teach the trap once by marking the pieces
that make it work, then let the learner find it on boards they haven't seen (#288). Builds on
[opportunity-guide.md](opportunity-guide.md); it changes no score. Boards and options:
[plan](https://claude.ai/artifact/RCTko6kFANxfknFGnuhV8d), version 9.

## Decisions (Nathaniel, 2026-12-04)

- A family is one trap: the mistakes whose answer has the same piece and landing square, the same
  target (the king it checks or mates, or the piece it wins), and the same pieces of ours it can't
  work without, each on its square (Nathaniel, 2026-12-07). Every other piece is irrelevant. Example:
  the Stafford's ...Qh2# boards are two traps: a knight on g4 guards h2 on some, a rook on h8 holds
  the open h-file on others. Their pieces that box the king in must hold, but aren't keyed. An answer
  with no target (a quiet move that wins nothing next) has no family. A chip and Practice order need
  a family of two or more boards.
- The unit is the mistake row ("?") in an opened set-up's tree, not the list row: one set-up holds
  several traps. The list stays as it is.
- Marks: one shape per role, only where the arrows say nothing, in the colors the app already gives
  those meanings. No mark on the attacker, the landing square or the squares the answer crosses.
  Orange crosshair (`target`): what the trap aims at, their king or a piece of theirs the answer hits
  away from the arrow's head. Green plus badge (`main`): our pieces that back the answer; not a
  shield, which means the best defence. Red corner brackets (`danger`): their pieces that box the king
  in; the tooltip says what may stand there. Nothing on pieces the trap doesn't need: faded and
  see-through already mean other things.
- One owner per row: a set-up row's preview keeps piece 8's idea labels; a "?" row's preview shows
  only the trap's parts.
- The report comes first. Marks, chips and Practice order are built once it covers the London and two
  non-gambit lessons.

## Shape

- Derived in the app, nothing stored. `trapParts(position, answer)` reads one board, so it also works
  for live set-ups once their answer is searched.
- A trap's parts come from testing each square of the board: a piece matters by being there (f1 must
  hold a bishop, rook or queen) or by not being something (g2 may be empty but not a rook or queen).
  A family's members need the same pieces by definition, so one board's parts are the family's.
  Testing every board at load is too slow for a large lesson (London: about 6 s), so families form
  from the answer first, and a row's family splits into traps only when the row is on screen. Only
  "being there" pieces get a mark.
- Members come from the stored set-up trees as `src/lesson/setupTree.ts` reads them, keyed with the
  existing position keys, and answers from `punishingReply`; no second derivation.
- Members are ordered by the opponent's reach to them; our moves' frequencies are never read.

## Pieces

### Piece A0: Answer every mistake

Done: #356.

### Piece A1: Family report

Stafford and London done: #379 ([report](https://claude.ai/artifact/RvZL68qhQ5M5j2PxMRiSL3)).
Its key, the answer alone, mixed traps; the trap key replaces it in the app and the report
([study](https://claude.ai/artifact/HYDr2SZf6nMZbbW8R7DrFK)). Still to run: two non-gambit lessons,
once they store set-ups.

### Piece B: Trap marks

The shapes above on a "?" row's preview, from the parts its own board's test finds. Waits on A1's
report.

### Piece C: Family chip

A chip on each "?" row that has a family (its icon, e.g. ♛h2#; the count in its tooltip). Tapping
steps through the members: a cut, never a slide; pieces that differ fade in; no auto-play. Waits on
A1's report.

### Piece D: Families in Practice

No new drill. Practice (opportunity-guide piece 9) orders its branches so a family's members come
together, and shows the marks only after the learner plays the answer. Waits on A1's report and
Piece B (opportunity-guide piece 9 is done).

## Risks

- Two openings so far: the Stafford as Black, a gambit that repeats its tactics, and the London
  6.Qa4 as White.
- Fewer rows get a family: about a third of Stafford mistakes share a trap with another board, and
  quiet set-up moves split into many small traps or none (London's Ne5).
- No box test around a trapped piece other than the king: f3 against a bishop on e4 can't tell a
  caught bishop from one that can retreat.
