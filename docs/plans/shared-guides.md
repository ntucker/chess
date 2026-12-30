# Shared guides

A position shows the moves of every guide of the learner's side that has it, whatever order the
moves came in, grouped by guide, so the learner sees where each move leads and how openings
transpose. Example: after 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5, 4.b4 is under Evans Gambit and 4.c3 under
Italian Game. Mockup, whose list order is older than Groups below:
https://claude.ai/artifact/6EsWKc6rUHY5kVFPs1XZAZ.

## Decisions

Nathaniel, 2026-12-28: one state for everything, so the guides recommend the same moves at a position
by any move order, grouped by guide "so it's clear the direction of the concept that move is". The
rest is this plan's, except where a rule names Nathaniel. "First guide" means the index's order with
branches last (`hostsFirst`).

- **Groups** (Nathaniel, 2026-12-29; #544). Moves of several guides come first, under "Shared", then
  those of the guide the page is on, then each other guide's under its name. A shared move names its
  guides only where another guide at the position doesn't share it. With one guide there are no
  headings.
- **Learner's turn.** A move is shared where several guides recommend it. One that one guide
  recommends goes under that guide, and one none recommends under the first guide that lists it. Of
  the other guides, those that recommend a move of their own come first, and of those the one with
  the fewest rows.
- **Opponent's turn.** A reply is shared where several guides list it. Each group has the most
  played first. A move no guide has comes last of all, unless a chosen person's own
  order (most played or likeliest first, the newer on a tie) has it before every move the guides
  have: then it leads the list. The order is for display only: the reply the opponent plays and the
  one marked as the main one go by how often each is played.
- **Shares.** A list never mixes two guides' estimates, since they can differ for one move (#543).
- **Notes** come from every guide that has the move or the position, under its name where more than
  one speaks.
- **Book.** A move is a book move where any guide at its position recommends it.
- **Picking** an opening is a fact of the position, not of the moves so far: 1.Nf3 Nc6 2.e4 e5 is
  still picking, as 1.e4 e5 2.Nf3 Nc6 is. It ends once one opening and its branches are left: 3.Bc4
  leaves the Italian and its Evans Gambit. An opening already picked goes on where its own guide
  knows the position, so that its opponent still replies: 1.e4 e5 2.Bc4 Bc5 3.Nf3 Nc6 stays in the
  Open Game. A game back at a position it picked at picks again.
- **Practice** accepts a move any guide at the position recommends. Any other leaves the line, even
  into another guide, and the card says both: after 1.e4 e5 2.Nc3 Nf6 3.Bc4, "The Vienna Gambit
  plays 3.f4. This goes on in Bishop's System (Bowdler)." The opponent may play any reply that
  counts in at least one guide.
- **Passed.** A reply counts toward passing by its own guide's counts (`countedReplies`), not by the
  share the list shows or by merged counts, which could leave a line end no clean run reaches.
  Steering across guides must still reach every line end it reaches in each guide alone. No test
  holds that: #538 simulated clean runs against `main`.
- **One opening is named** in the header, address and links: the one picked at the position, else
  the one the game came through if its guide is there too, else the first guide there. While
  picking, none is. The header follows the position shown, the address and links the game's latest
  move.
- **Credits** list the sources of every guide the page shows or the game came through.
- A row whose move ends its guide's line where another guide goes on says so: "Goes on in Italian
  Game".

## Shape

- **Lesson files stay as they are**, one per opening: a side's guides share about one position in
  500. `yarn index-lessons` derives the rest, with no new import.
- **A game finds its guides before their lessons load** (`guidePath`), from a table in the index of
  the positions where they can change (`GuidePlaces`). One small file per side
  (`src/lesson/shared.ts`) then shows the moves of guides whose lessons aren't loaded.
- **Ask `guidesAt` for the guides at a position**, not the lesson shown. Walks over one guide's own
  lines keep taking one `Lesson`.
- **Loading.** The screen waits only for what `neededGuides` names. The web then loads the
  position's other guides behind it. Android doesn't, except a guide with a set-up the learner
  saved, since loading a lesson pauses the app: 273 ms for the Italian at 3.Bc4 (#538). A second
  guide's lesson was never timed alone. Until a guide loads, its rows lack the trap chances found
  further down.
- **No Data Client schema** for the shared files: they never change, and storing each position as an
  entity more than doubled a lesson's load (35 ms to 83 ms).
- **Progress** stays stored per lesson, so no mark can be lost, and rows and steering read a side's
  marks as one. "Studied" in the review stays per guide.

## Pieces

### Piece A: Shared files and guide table

Done: #527.

### Piece B: Marks by side

Done: #526.

### Piece C: Look up by position

Done: #532.

### Piece D: Moves grouped by guide

Done: #538.

### Piece E: Opportunities and transpositions

One list of the opportunities of every guide at the position, best first; a row from a guide other
than the page's names it. A filter button's menu shows one guide's alone (Nathaniel, 2026-12-29).

- Combining guides ranks no new kinds of row together: set-ups, marked mistakes, saved and found
  ones each keep their own order.
- Saved set-ups come from every guide there, found ones only from the page's, which the finder
  searches. Found ones stay whatever the filter shows, since they answer a search from the board.
  While picking, the list stays as it is.
- Set-ups at the same position are one row, with the numbers, note and tree of the page's guide,
  else of the first guide that has it. The filter applies first: on the Queen's Gambit page, a
  set-up the Blackmar-Diemer shares has the Queen's Gambit's numbers, and the Blackmar-Diemer's once
  filtered to that guide.
- A guide's opportunities join once its lesson has loaded. On Android that starts when the list
  opens.

## Limits

- A game that has left its guide is found in another only at a position in the table. Listing every
  position would put all the lessons' positions in the index.
- At a position the table doesn't list, the header names the opening that has it once its lesson has
  loaded, but the address keeps the one before: 1.e4 e6 2.d4 c5 3.e5 d5 4.Nf3 as Black is headed
  French at `/lesson/sicilian`. The link opens the same game.
