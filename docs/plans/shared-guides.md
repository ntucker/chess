# Shared guides

A position shows the moves of every guide of the learner's side that has it, whatever order the
moves came in, grouped by the guide they come from, so the learner sees where each move leads and
how openings transpose. Example: after 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5, 4.b4 is under Evans Gambit and
4.c3 under Italian Game. Today a game is in one guide at a time (`guidesOf`): 1.e4 e5 2.Nf3 Nc6
3.Bc4 f5 4.d3 Nf6 lists only the Italian's 5.O-O, and the same board by 2.Bc4 Nc6 3.d3 f5 4.Nf3 Nf6
only the Bishop's System's 5.Ng5. Mockup: https://claude.ai/artifact/6EsWKc6rUHY5kVFPs1XZAZ.

## What was measured (main 312c0cd, 23 lessons)

- 82 of 54,699 positions have moves in more than one guide of a side: 41 a side, 29 of them where
  the opening is still being picked. Of the other 53, one is in three guides and the rest in two.
- Where guides share a position their game counts agree, except at three positions where one guide
  has zeros, for questions lichess wasn't asked.
- On the learner's turn past the picking, guides recommend different moves at 2 positions as White
  and none as Black. No two guides of a side share a line end that a steered clean run from the
  start reaches.
- A table of 1,231 positions (`guides`, below) names the right guides after every legal move from
  one guide position to another. With line ends and picking marked, the index grows from 47 to 49
  KB gzipped.
- The shared files, below, are 43 KB gzipped for White and 33 KB for Black.

## Decisions

Nathaniel, 2026-12-28: one state for everything, with moves grouped by guide. The rest is this
plan's. "First guide" means the index's order with branches last (`hostsFirst`).

- **Learner's turn.** A move one guide recommends goes under that guide's name. A move several
  recommend comes before every group, with no heading and their names as its caption. A move none
  recommends goes under the first guide that lists it. Guides that recommend a move of their own
  come before the others, and of those the one with the fewest rows leads, so its move isn't pushed
  out of sight; ties go to the first guide. Each move is listed once. With one guide the list looks
  as it does now.
- **Opponent's turn.** One list, the most played first. Each reply's share is that of the guide
  that counts the most games for the position among those that list the reply. A reply only some of
  the guides list names them.
- **Notes** of every guide show, each under its guide's name where more than one speaks. A drawn
  note stays on its move, and another order leads it with "If 2…d5 came last:", as now.
- **Book.** A move has the Book label where any guide at its position recommends it.
- **Picking** an opening is a fact of the position, not of the moves so far: 1.Nf3 Nc6 2.e4 e5 is
  still picking, as 1.e4 e5 2.Nf3 Nc6 is. There the screen stays as it is now while picking (its
  heading, rows and notes), with one exception: on the learner's turn after the start, where a
  guide lists a move it doesn't recommend, the list, notes and traps are those of a position past
  the picking. The mockup's first position is one.
- **Practice** accepts a move any guide at the position recommends, and goes on in the guides that
  have the position after it. Any other move leaves the line, even into another guide, and the card
  says both. Example: after 1.e4 e5 2.Nc3 Nf6 3.Bc4, "The Vienna Gambit plays 3.f4. This goes on in
  Bishop's System." The opponent may play any reply that counts in at least one guide
  (`countedReplies` on that guide's own entry), steering to line ends not passed as now. Against a
  chosen person, their own counts apply once, to the list grouped by move: a reply no guide has can
  still come, and one they never played shows "0 of 9".
- **Passed.** A clean run that reaches a guide's line end passes it, also where another guide goes
  on from there. A row is passed when every line end below it is, in each guide whose clean runs
  play the move (`inCleanRun`).
- **Header, address and links** name one opening. The header names the guide the game came through
  if that is among the position's, else the first of them; where the screen stays as it is while
  picking, none. The address and links name the one at the game's latest move, so stepping back
  doesn't change them.
- A row whose move ends its guide's line where another guide goes on (26 positions) says so: "goes
  on in Italian Game".

## Shape

- **Lesson files stay as they are**, one per opening, and stay what the importer writes and checks.
  No lesson is imported again: no AI, lichess or Stockfish runs. `yarn index-lessons` derives the
  rest from the shipped files, and an import runs the same step at its end.
- **`guides` in the index**, per side: position hash to the guides with moves there, those whose
  line ends there, and whether it is picking. It lists the shared positions, the picking ones and
  those `early` and `joins` list now. The guides at a ply are its entry's or, without one, those at
  the ply before (`guidesAt`). It replaces `early`, `joins` and the stretches of `guidesOf`.
- **One shared file per side**, for the 41 shared positions and, for Black, the one picking
  position only one guide has moves at (1.d4 d5 2.Nf3 Nf6). It holds, so that rows, notes, marks
  and steering need no lesson:
  - every guide's entry for the position, exactly as in its lesson;
  - past the picking, the line ends below each move a clean run plays, by guide (the index has
    those of the picking lines);
  - the drawn notes on moves into the position from one the file doesn't have, each with that
    position. Example: the Bishop's System draws 3.Nc3 after 1.e4 e5 2.Bc4 Nc6, and a game by 2.Nc3
    Nc6 3.Bc4 shows it too.
- **Reading.** One lookup answers for a position with what each guide says of it: from the lesson
  where it is loaded, which also holds the learner's saved set-ups, else from the shared file. It
  is the one place that merges guides. The list, notes, move labels, review and Practice read it.
  Walks over a guide's own lines (clean runs, line ends, an opened opportunity) keep taking one
  `Lesson`.
- **Loading.** The screen waits for a lesson only where neither the index nor the shared file has
  the position. On the web, a position's guides load behind the screen where there are three or
  fewer, so the start loads none. On Android, where loading a lesson stalls the app
  (`LESSONS_DOWNLOAD`), only that wait loads one. Until a guide loads, its rows lack the trap
  chances found further down.
- **Data Client.** `getShared(side)` loads like `getLesson`, without a schema: the files never
  change, and storing each position as an entity takes the Caro-Kann's load from 35 ms to 83 ms for
  no update to share.
- **Progress** keeps its storage, so no mark can be lost. A seen mark is saved under the header's
  guide, a passed one under each guide whose line ends there. Rows read the marks of every guide of
  the side as one (`marksOf`, `sideLessons`), since a mark is a fact about a position. "Studied" in
  the review stays per guide.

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

The lookup under today's screens, still listing one guide's moves, with picking by position and
"What goes" removed. `LessonIndexContext`'s provider supplies the shared data too, so tests can
give their own. Tests:

- Each shared or picking position has the same picking state, and each move from it the same Book
  label, by every order the guides reach it in and by one they don't.
- 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 4.Ng1 Nb8 5.Bf1 Nc6 6.Nf3 Ng8 7.Bc4 keeps its Book label.
- A clean run passes a line end where another guide goes on, also where the opening is still being
  picked, which earns no mark today: the Albin's at 1.d4 d5 2.Nf3 Nf6.

### Piece D: Moves grouped by guide

The list, notes, review and Practice across guides, as in the mockup, with loading timed on
Android. Tests:

- Each shared position has the same rows, notes, marks and replies by any order, before another
  guide loads too.
- 1.Nf3 Nc6 2.e4 e5 3.Bc4 Bc5 lists the Italian and the Evans.
- 1.e4 e5 2.Nc3 Nf6 3.Bc4 leaves the Vienna.
- A steered clean run still reaches every line end it does now.
- The rows that pick an opening are passed by the same line ends as now. They count some that
  steering never reaches: the Ruy Lopez's after 1.e4 e5 2.Nf3 f6.

### Piece E: Opportunities and transpositions

The opportunity list takes those of every guide at the position, saved and found ones too, each
set-up once, and rows say where another guide goes on. Where two guides have the same set-up, the
first guide gives its numbers, note and tree, whichever loaded first: the Queen's Gambit and the
Blackmar-Diemer both have "Bishop sacrifice on f7", with different numbers.

## Limits

- Few positions change. They are early ones, so most games pass through some.
- A game that has left its guide is found in another only at a position in the table, as now.
  Listing every position would add about 55,000 entries to the index.
