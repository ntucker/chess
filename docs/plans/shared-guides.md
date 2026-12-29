# Shared guides

A position shows the moves of every guide of the learner's side that has it, whatever order the
moves came in, grouped by the guide they come from, so the learner sees where each move leads and
how openings transpose. Example: after 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5, 4.b4 is under Evans Gambit and
4.c3 under Italian Game. Today a game is in one guide at a time (`guidesOf`): 1.e4 e5 2.Nf3 Nc6
3.Bc4 f5 4.d3 Nf6 lists only the Italian's 5.O-O, and the same board by 2.Bc4 Nc6 3.d3 f5 4.Nf3 Nf6
only the Bishop's System's 5.Ng5. Mockup: https://claude.ai/artifact/6EsWKc6rUHY5kVFPs1XZAZ.

## What was measured (main 312c0cd, 23 lessons)

- 82 of 54,699 positions have moves in more than one guide of a side: 41 a side, 29 of them where
  the opening is still being picked. The other 53 are in two guides, one in three.
- Both sides' files already count games alike. The three positions whose counts differ have zeros
  in one lesson, for questions lichess wasn't asked.
- On the learner's turn past the picking, guides recommend different moves at 2 positions as White
  and none as Black. Of 2,710 line ends a clean run reaches, no two guides of a side share one.
- A table of the 1,231 positions where a guide begins, meets or takes over from another names the
  right guides for all 56,482 guide positions one legal move from a guide position. It costs 0.7 KB
  gzipped more than the `early` and `joins` lists it replaces.
- All the guides' entries at the 41 shared positions, set-up trees included, are 31 KB gzipped for
  White and 30 KB for Black.

## Decisions

Nathaniel, 2026-12-28: one state for everything, with moves grouped by guide. The rest is this
plan's:

- **Learner's turn.** A move one guide recommends goes under that guide's name. A move several
  recommend comes first, with no heading and their names as its caption. A move none recommends
  goes under the first guide that lists it. Guides that recommend a move come first, the one with
  the fewest rows leading, so every recommended move is in sight without scrolling; ties keep the
  index's order. Each move is listed once. With one guide the list looks as it does now. So it does
  while an opening is being picked and no guide lists a move it doesn't recommend, and at the
  start, which goes on leaving such moves out (the Tennison's 1.Nf3).
- **Opponent's turn.** One list, the most played first, since their replies are one set of shares,
  each from the guide that has the reply and counts the most games there. A reply only some of the
  guides answer names them.
- **Notes** of every guide show, each under its guide's name where more than one speaks. While an
  opening is being picked, only those of the move pointed at. A drawn note stays on its move, and
  another order leads it with "If 2…d5 came last:", as now.
- **Picking** is a fact of the position, not of the moves so far: 1.Nf3 Nc6 2.e4 e5 is still
  picking, as 1.e4 e5 2.Nf3 Nc6 is.
- **Practice** accepts a move any guide at the position recommends, and goes on in the guides that
  have the position after it. Any other move leaves the line, even into another guide, and the card
  says both: "The Vienna Gambit plays 3.f4. This goes on in Bishop's System." The opponent may play
  any reply that counts in at least one guide (`countedReplies` on that guide's own entry),
  steering to line ends not passed as now. Against a chosen person, their own counts apply once, to
  the list grouped by move: a reply no guide has can still come, and one they never played shows "0
  of 9".
- **Passed.** A clean run that reaches a guide's line end passes it, also where another guide goes
  on from there. A row is passed when every end below it is, in each guide that recommends the
  move, or on the opponent's turn answers it.
- **Header, address and links** name one opening: the header the guide the game came through, else
  the first; the address and links the game's last, as now, so stepping back doesn't change them.
- A row whose move ends its guide's line where another guide goes on (26 positions) says so: "goes
  on in Italian Game".

## Shape

- **Lesson files stay as they are**, one per opening, and stay what the importer writes and checks.
  No lesson is imported again: no AI, lichess or Stockfish runs. `yarn index-lessons` derives the
  rest from the shipped files in seconds, and an import runs the same step at its end.
- **`guides` in the index**, per side: position hash to the guides with moves there, those whose
  line ends there and whether it is picking, for the shared positions, the picking ones and those
  `early` and `joins` list now. The guides at a ply are its entry, or without one, those at the ply
  before (`guidesAt`). It replaces `early`, `joins` and the stretches of `guidesOf`.
- **One shared file per side**: for each of its 41 positions, and the one picking position that
  only one guide has moves at (1.d4 d5 2.Nf3 Nf6), every guide's entry exactly as in its lesson,
  and the line ends below each of that guide's moves, so rows are marked and Practice steers
  without loading the lesson. It also holds the drawn notes on the moves into those positions, each
  with the position it is played from, which can be one only that guide has: the Bishop's System
  draws 3.Nc3 after 1.e4 e5 2.Bc4 Nc6, and a game by 2.Nc3 Nc6 3.Bc4 shows it too. Merging happens
  on reading, in one place.
- **Reading.** One lookup answers for a position with what each guide says of it: from the lesson
  where it is loaded, which also holds the learner's saved set-ups, else from the shared file. The
  list, notes, move labels, review and Practice read it. Walks over a guide's own lines (clean
  runs, line ends, an opened opportunity) keep taking one `Lesson`.
- **Loading.** While an opening is being picked no lesson loads, as now: the index gives the
  recommended rows at once, and the shared file adds the rest. Past it the screen waits for a
  lesson only where the shared file doesn't have the position. The other guides there (two at most)
  load behind the screen on the web. On Android, where loading a lesson stalls the app
  (`LESSONS_DOWNLOAD`), one loads when a move goes into it, and until then its rows lack the trap
  chances found further down.
- **Data Client.** `getShared(side)` loads like `getLesson`, without a schema: the files never
  change, and storing each position as an entity takes the Caro-Kann's load from 35 ms to 83 ms for
  no update to share.
- **Progress** keeps its storage, so no mark can be lost: a mark is saved under the guide that
  earned it, and rows read the marks of every guide of the side as one (`marksOf`, `sideLessons`),
  since a mark is a fact about a position. "Studied" in the review stays per guide.

What goes: `withPast`, `withPositions`, `shareImpliedEnds`, `LessonViewInput.from`, `placesIn`,
`withOpenings`, and the openings stretch `playedGuides` adds.

## Pieces

### Piece A: Shared files and guide table

`yarn index-lessons` and the importer write both, with `guides` beside `early` and `joins`, which
stay until piece C. Tests hold them equal to the lesson files. The files' name must not make
`shippedIds` take them for lessons, and Android must ship them as assets. No screen changes.

### Piece B: Marks by side

Rows read every guide's marks of the side.

### Piece C: Look up by position

The lookup under today's screens, one guide shown as now, and what goes, gone.
`LessonIndexContext`'s provider supplies the shared data too, so tests can give their own. Tests,
each by every order the guides reach a shared or picking position in and by one they don't: same
picking state and labels; 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 4.Ng1 Nb8 5.Bf1 Nc6 6.Nf3 Ng8 7.Bc4 keeps its
book label; the line ends where another guide goes on are still earned, the Albin's at 1.d4 d5
2.Nf3 Nf6 too, where the opening is still being picked.

### Piece D: Moves grouped by guide

The list, notes, review and Practice across guides, as in the mockup, with loading timed on
Android. Tests: same rows, notes, marks and replies by any order, before another guide loads too;
1.Nf3 Nc6 2.e4 e5 3.Bc4 Bc5 lists the Italian; a steered clean run still reaches every line end it
does now; opening rows are passed by the same line ends as now, which count more than steering
reaches (the Ruy Lopez's after 2…f6); 3.Bc4 leaves the Vienna.

### Piece E: Opportunities and transpositions

The opportunity list takes those of every guide at the position, saved and found ones too, each
set-up once, and rows say where another guide goes on. Where two guides have the same set-up, the
first in the index's order gives its numbers, note and guide, whichever loaded first: the Queen's
Gambit and the Blackmar-Diemer both have "Bishop sacrifice on f7", with different numbers.

## Limits

- Few positions change. They are early ones, so most games pass through some.
- A game that has been off every guide for two moves or more joins a guide again only at a position
  in the table, as now. Listing every position would add about 55,000 entries to the index.
