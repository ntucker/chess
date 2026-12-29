# Shared guides

A position shows the moves of every guide of the learner's side that has it, whatever order the
moves came in, grouped by the guide they come from, so the learner sees where each move leads and
how openings transpose. Example: after 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5, 4.b4 is under Evans Gambit and
4.c3 under Italian Game. Before #532 a game was in one guide at a time (`guidesOf`): 1.e4 e5 2.Nf3
Nc6 3.Bc4 f5 4.d3 Nf6 listed only the Italian's 5.O-O, and the same board by 2.Bc4 Nc6 3.d3 f5 4.Nf3
Nf6 only the Bishop's System's 5.Ng5. Mockup: https://claude.ai/artifact/6EsWKc6rUHY5kVFPs1XZAZ.

## What was measured (main 312c0cd, 23 lessons)

- 82 of 54,699 positions have moves in more than one guide of a side: 41 a side, 29 of them on the
  lines that pick an opening.
- Where guides share a position their game counts agree, except at three positions where one guide
  has zeros, for questions lichess wasn't asked.
- On the learner's turn, off the lines that pick an opening, guides recommend different moves at 2
  positions as White and none as Black. On those lines, White has one more: 1.e4 e5 2.Nf3 Nc6 3.Bc4
  Bc5, with the Italian's 4.c3 and the Evans Gambit's 4.b4. No two guides of a side share a line end
  that a steered clean run from the start reaches.
- As built in #527, the table of guides (below) has 1,290 positions, the index goes from 47 to 48
  KB gzipped once `early` and `joins` go, and the shared files are 53 KB for White and 40 KB for
  Black. With 24 lessons and the line ends piece D added, they are 72 KB and 60 KB.

## Decisions

Nathaniel, 2026-12-28: one state for everything, with moves grouped by guide. The rest is this
plan's, but where it says so. "First guide" means the index's order with branches last (`hostsFirst`).

- **Groups** (Nathaniel, 2026-12-29; #544). Moves of several guides come first, under the heading
  "Shared", then those of the guide the page is on, then each other guide's under its name. A shared
  move names its guides only where another guide at the position doesn't share it. Each move is
  listed once. With one guide the list has no headings.
- **Learner's turn.** A move is shared where several guides recommend it. One that one guide
  recommends goes under that guide, and one none recommends under the first guide that lists it. Of
  the other guides, those that recommend a move of their own come first, and of those the one with
  the fewest rows; ties go to the first guide.
- **Opponent's turn.** A reply is shared where several guides list it. Under each heading the most
  played comes first, and a move no guide has comes last of all. The reply the opponent plays and
  the one marked as the main one go by how often each is played, whatever its group. Each reply's
  share is that of the guide that counts the most games for the position among those that list the
  reply. The lesson's own estimates come from one guide only, since two guides' can differ (#543): a
  reply that guide lacks gets no estimate from another. Live shares, once in, replace them all:
  lichess's, or Maia's estimates where too few games reach the position.
- **Notes.** The card shows the notes on the move just played from every guide that lists it, also
  one whose line ends here, then drawn notes from another order, led by "If 2…d5 came last:" as
  now, then every guide's notes on the position. Each is under its guide's name where more than one
  speaks. An undrawn note on a move shows only after that move.
- **Book.** A move has the Book label where any guide at its position recommends it.
- **Picking** an opening is a fact of the position, not of the moves so far: 1.Nf3 Nc6 2.e4 e5 is
  still picking, as 1.e4 e5 2.Nf3 Nc6 is. The positions are those on the lines that pick a lesson,
  before their last move, while more than one opening has moves there. A branch (`branchOf`) counts
  as the opening it branches from, so after 1.e4 e5 2.Nf3 Nc6 3.Bc4 the opening is picked: only the
  Italian and its Evans Gambit go on. While picking, the screen stays as it is now. An opening
  already picked goes on at such a position where its own guide has moves or a line end there, so
  its opponent replies: 1.e4 e5 2.Bc4 Bc5 3.Nf3 Nc6 stays in the Open Game. A game that comes back
  to a position it picked at picks again.
- **Practice** accepts a move any guide at the position recommends, and goes on in the guides that
  have the position after it. Any other move leaves the line, even into another guide, and the card
  says both. Example: after 1.e4 e5 2.Nc3 Nf6 3.Bc4, "The Vienna Gambit plays 3.f4. This goes on in
  Bishop's System." Where a reply can still make that move the one to find, the card says "another
  move" instead: after 1.e4 e6 2.Nf3 c5, the French's 2...d5 may come next. The opponent may play
  any reply that counts in at least one guide (`countedReplies` on that guide's own entry), steering
  to line ends not passed as now. Against a chosen person, their own counts apply once, to the list
  grouped by move: a reply no guide has can still come, and one they never played counts 0
  of their 9 games.
- **Passed.** A clean run passes a guide's line end where that guide's own clean runs play the move
  that led there (`inCleanRun`), also where another guide goes on from there. A row is passed when
  every line end below it is, in each guide whose clean runs play the move.
- **Header, address and links** name one opening: the one whose picking line ends at the position
  (`OpeningLine.picked`), else the guide the game came through if that is among the position's,
  else the first of them. While picking they name none. The header is that of the position shown;
  the address and links that of the game's latest move, so stepping back doesn't change them.
- **Credits** list the sources of every guide whose rows or notes the page shows, and of those the
  game came through.
- A row whose move ends its guide's line where another guide goes on (26 positions) says so: "goes
  on in Italian Game".

## Shape

- **Lesson files stay as they are**, one per opening, and stay what the importer writes and checks.
  No lesson is imported again: no AI, lichess or Stockfish runs. `yarn index-lessons` derives the
  rest from the shipped files, and an import runs the same step at its end.
- **The table of guides** (`IndexEntry.guide`) says which guides a game is in. Each lesson lists the
  positions it has moves for and those a line of it ends at, among the positions where a game's
  guides can change. The guides at a position in the table are those with moves there or, where none
  has, those whose line ends there. At any other position they are all those the game came through,
  the latest first, and the opening is the first of them whose loaded lesson has moves there, else
  the one before. Example: as Black, 1.e4 e6 2.d4 c5 ends a line of the Sicilian, and 3.e5 d5 4.Nf3
  is the French again. A change in the table: a Berlin line ends after 1.e4 e5 2.Nf3 Nc6 3.Bb5 Nf6
  4.d4 Bc5, and 5.c3 is the Open Game's. It replaces `early`, `joins` and the stretches of
  `guidesOf`.
- **One shared file per side**, for the positions several guides have moves for. It holds, so that
  rows, notes, marks and steering need no lesson:
  - every guide's entry for the position, exactly as in its lesson, with the guide's variation
    names and rating bands, and the variation each move leads into;
  - the line ends below each move a clean run plays, by guide, on the lines that pick an opening
    too, so a row's mark is the same before and after a guide's lesson loads;
  - after each move, the position it leads to, with its own notes and which moves come next;
  - the drawn notes on moves into the position from one the file doesn't have, each with that
    position. Example: the Bishop's System draws 3.Nc3 after 1.e4 e5 2.Bc4 Nc6, and a game by 2.Nc3
    Nc6 3.Bc4 shows it too.
- **Reading.** One lookup answers for a position with what each guide says of it: from the lesson
  where it is loaded, else from the shared file. It is the one place that merges guides. The list,
  notes, move labels, review and Practice read it. It takes the lessons in the form each reader
  takes now: with the learner's saved set-ups for the board, and as the person played against plays
  them (`personLesson`) for opportunities and trap chances. Walks over a guide's own lines (clean
  runs, line ends, an opened opportunity) keep taking one `Lesson`.
- **Loading.** The screen waits for the lesson of the opening the game is in at each position so
  far, since it labels the moves played there. At a position in the table it also waits for that of
  each other guide the shared file has no entry of (`neededGuides`). While an opening is picked it
  waits only for the lesson the address names. Being in the table is not enough to go without a
  lesson: 1.e4 c6 is there, but its moves are only in the Caro-Kann's. Past the picking, the web
  loads the position's other guides behind the screen. Android doesn't, since loading a lesson
  stalls the app (`LESSONS_DOWNLOAD`), except a guide the learner saved a set-up in: only its lesson
  tells whether the lines past a saved move are passed. Until a guide loads, its rows lack the trap
  chances found further down. The shared file loads at the first position that needs it, not at the
  start.
- **Data Client.** `getShared(side)` loads like `getLesson`, without a schema: the files never
  change, and storing each position as an entity takes the Caro-Kann's load from 35 ms to 83 ms for
  no update to share.
- **Progress** keeps its storage, so no mark can be lost. A seen mark is saved under the header's
  guide, a passed one under each guide whose line end it passes. Rows and Practice's steering read
  the marks of every guide of the side as one (`marksOf`, `sideLessons`), since a mark is a fact
  about a position. "Studied" in the review stays per guide: leaving the guides is a moment to
  retry where one of those that recommended a move there is studied.

What goes: `withPast`, `withPositions`, `shareImpliedEnds`, `LessonViewInput.from`, `placesIn`,
`withOpenings`, and the openings stretch `playedGuides` adds.

## Pieces

### Piece A: Shared files and guide table

`yarn index-lessons` and the importer write both, beside `early` and `joins`, which stay until
piece C. Tests hold them equal to the lesson files. The files' name must not make `shippedIds` take
them for lessons, and Android must ship them as assets. No screen changes.

Done: #527.

### Piece B: Marks by side

Rows and Practice's steering read every guide's marks of the side. Saving stays as it is until
piece C.

Done: #526.

### Piece C: Look up by position

The lookup under today's screens, still listing one guide's moves, with picking by position, marks
saved as under "Progress", credits, and "What goes" removed. Until piece D, every position on the
lines that pick an opening is still picking, and lists the openings' rows. `LessonIndexContext`
gives the index, and `useLoadedGuides` joins to it the lessons and the shared file once loaded
(`GameGuides`). Tests:

- Each shared or picking position has the same picking state, and each move from it the same Book
  label, by every order the guides reach it in and by one they don't, except where an opening
  already picked goes on. While picking, so have the rows, their captions and their marks.
- 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 4.Ng1 Nb8 5.Bf1 Nc6 6.Nf3 Ng8 7.Bc4 has the Book label.
- A link to 1.e4 c6 as Black waits for the Caro-Kann's lesson, on Android too, and one to 1.e4 e5
  2.Nf3 Nf6 3.Bc4 Nc6 4.Ng5 as White still labels 3.Bc4.
- `/lesson/kings-indian`, `/lesson/vienna-gambit` and `/lesson/lucchini` keep their address and
  header, though an earlier guide has their first position too.

Done: #532.

### Piece D: Moves grouped by guide

The list, notes, review and Practice across guides, as in the mockup, with picking ending where one
opening is left, and loading timed on Android. Tests:

- Each shared position has the same rows, notes on the position, drawn notes, marks and replies by
  any order, before another guide loads too.
- 1.Nf3 Nc6 2.e4 e5 3.Bc4 Bc5 lists the Italian and the Evans.
- 1.e4 e5 2.Nc3 Nf6 3.Bc4 leaves the Vienna.
- A clean run passes the Albin's line end at 1.d4 d5 2.Nf3 Nf6, which earns no mark today, and one
  by 1.e4 e5 2.Nf3 Nc6 3.Bc4 doesn't pass the Bishop's System's there, which has no move from the
  position before.
- A steered clean run still reaches every line end it does now.
- The rows that pick an opening are passed by the same line ends as now. They count some that
  steering never reaches: the Ruy Lopez's after 1.e4 e5 2.Nf3 f6.

Done: #538. On Android the app pauses for 273 ms at 3.Bc4 in the Italian, where that lesson loads
(54 ms before, when it loaded later). A second guide's lesson was not timed alone.

### Piece E: Opportunities and transpositions

The opportunity list takes those of every guide at the position, saved and found ones too, each
set-up once, and rows say where another guide goes on. Where two guides have the same set-up, the
first guide gives its numbers, note and tree, whichever loaded first: the Queen's Gambit and the
Blackmar-Diemer both have "Bishop sacrifice on f7", with different numbers.

## Limits

- A game that has left its guide is found in another only at a position in the table, as now.
  Listing every position would add about 55,000 entries to the index.
- At a position the table doesn't list, the header names the opening that has it once its lesson
  has loaded, but the address keeps the one before: 1.e4 e6 2.d4 c5 3.e5 d5 4.Nf3 as Black is headed
  French at `/lesson/sicilian`. The link opens the same game.
