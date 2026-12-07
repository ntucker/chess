# Trap families

Many punished mistakes are one trap on different boards. Teach the trap once by marking the pieces
that make it work, then let the learner find it on boards they haven't seen (#288). Builds on
[opportunity-guide.md](opportunity-guide.md); it changes no score. Boards and options:
[plan](https://claude.ai/artifact/RCTko6kFANxfknFGnuhV8d), version 9.

## Decisions (Nathaniel, 2026-12-04)

- A family is the mistakes one punishing move answers, by side: our piece, its landing square, what
  it takes, what it promotes to, and check or mate. In the Stafford (42 set-ups), 1,352 of 1,491
  mistakes, counted once per position, share their answer with a mistake at another position. The
  issue's London example splits under this key (Bxb7 after 7.Ba6, Ne5 after 7.Bb5). Grouping by our
  pieces aimed at the target joins them, but most such groups mix answers (piece A1), so this key
  stays.
- A pawn taken by a check or mate is not part of the key: Qxh2# and Qh2# are one family, as are
  Bxf2+ and Bf2+. A quiet move keeps it, since winning the pawn is the point: Qxe5 and Qe5 stay two
  (Nathaniel, 2026-12-05).
- The unit is the mistake row ("?") in an opened set-up's tree, not the list row: 38 of 42 Stafford
  set-ups hold two or more families. The list stays as it is.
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

- Derived in the app, nothing stored. `trapKey(position, answer)` is a few lines from the board, so
  it also works for live set-ups once their answer is searched.
- A trap's parts come from testing each square on every member: a piece matters by being there (f1
  must hold a bishop, rook or queen), by not being something (g2 may be empty but not a rook or queen),
  or on some boards only. Only "being there" pieces get a mark. Parts extend `BoardIdea`
  (`src/lesson/mistakes.ts`) so `ideaDrawings` draws them. The crosshair and corner brackets are new
  `Drawing` kinds; the plus badge generalizes the move badge (a glyph, tone and corner) and sits
  top-left, clear of the move badge's top-right. The material-won part takes its gain from
  `exchangeGain`.
- Members come from the stored set-up trees as `src/lesson/setupTree.ts` reads them, keyed with the
  existing position keys, and answers from `punishingReply`; no second derivation.
- Members are ordered by the opponent's reach to them; our moves' frequencies are never read.

## Pieces

### Piece A0: Answer every mistake

Done: #356.

### Piece A1: Family report

Stafford and London done: #379 ([report](https://claude.ai/artifact/RvZL68qhQ5M5j2PxMRiSL3)).
Stafford: 1,352 of 1,491 mistakes (91%) in 215 families. Grouping by our pieces aimed at the target
joins 65%, but 134 of its 158 groups mix answers. London 6.Qa4: 546 set-ups, 11,406 mistakes, 98% in
567 families; the largest are quiet moves on one weak point (Ne5 on 368 boards, f3 319, Nxe4 309).
Still to run: two non-gambit lessons, once they store set-ups.

### Piece B: Trap marks

The shapes above on a "?" row's preview, from the parts each family's members prove. Waits on A1's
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
