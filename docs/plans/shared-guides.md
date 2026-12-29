# Shared guides

A position shows the moves of every guide of the learner's side that has it, whatever order the
moves came in, grouped by guide, so the learner sees where each move leads and how openings
transpose. Example: after 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5, 4.b4 is under Evans Gambit and 4.c3 under
Italian Game. Mockup: https://claude.ai/artifact/6EsWKc6rUHY5kVFPs1XZAZ.

## Decisions

Nathaniel, 2026-12-28: one state for everything, with moves grouped by guide. The rest is this
plan's, but where it says so. "First guide" means the index's order with branches last
(`hostsFirst`).

- **Groups** (Nathaniel, 2026-12-29; #544). Moves of several guides come first, under "Shared", then
  those of the guide the page is on, then each other guide's under its name. A shared move names its
  guides only where another guide at the position doesn't share it. With one guide there are no
  headings.
- **Learner's turn.** A move is shared where several guides recommend it. One that one guide
  recommends goes under that guide, and one none recommends under the first guide that lists it. Of
  the other guides, those that recommend a move of their own come first, and of those the one with
  the fewest rows.
- **Opponent's turn.** A reply is shared where several guides list it. Each group has the most
  played first, and a move no guide has comes last of all. The order is for display only: the reply
  the opponent plays and the one marked as the main one go by how often each is played.
- **Shares.** A list never mixes two guides' estimates, since they can differ for one move (#543).
- **Notes** come from every guide that has the move or the position, under its name where more than
  one speaks.
- **Book.** A move is a book move where any guide at its position recommends it.
- **Picking** an opening is a fact of the position, not of the moves so far: 1.Nf3 Nc6 2.e4 e5 is
  still picking, as 1.e4 e5 2.Nf3 Nc6 is. It ends once one opening and its branches are left: 3.Bc4
  leaves the Italian and its Evans Gambit. An opening already picked goes on where its own guide
  knows the position, so that its opponent still replies: 1.e4 e5 2.Bc4 Bc5 3.Nf3 Nc6 stays in the
  Open Game.
- **Practice** accepts a move any guide at the position recommends. Any other leaves the line, even
  into another guide, and the card says both: after 1.e4 e5 2.Nc3 Nf6 3.Bc4, "The Vienna Gambit
  plays 3.f4. This goes on in Bishop's System." The opponent may play any reply that counts in at
  least one guide.
- **Passed.** Which moves count toward passing comes from each guide alone, never from merged
  counts, which would leave some line ends out of reach.
- **One opening is named** in the header, address and links: the one picked at the position, else
  the one the game came through, else the first guide there. The header follows the position shown,
  the address and links the game's latest move.
- **Credits** list the sources of every guide the page shows or the game came through.
- A row whose move ends its guide's line where another guide goes on says so: "goes on in Italian
  Game".

## Shape

- **Lesson files stay as they are**, one per opening. Only 82 of 54,699 positions are in more than
  one guide of a side, so one store for all would save almost nothing, and every import would
  rewrite parts other lessons use. `yarn index-lessons` derives the rest, with no new import.
- **The table of guides** in the index (`GuidePlaces`) says which guides a game is in at each
  position, before any lesson loads.
- **One shared file per side** (`src/lesson/shared.ts`) holds what each guide says of the shared
  positions, so rows, notes, marks and steering there need no second lesson.
- **One lookup** (`src/lesson/guides.ts`) merges what the guides say of a position, for the list,
  notes, move labels, review and Practice. Walks over one guide's own lines keep taking one
  `Lesson`.
- **Loading.** The screen waits only for what `neededGuides` names. The web then loads the
  position's other guides behind it. Android doesn't, since loading a lesson stalls the app, except
  a guide with a set-up the learner saved. Until a guide loads, its rows lack the trap chances found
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

The opportunity list takes those of every guide at the position, saved and found ones too, each
set-up once, and rows say where another guide goes on. Where two guides have the same set-up, the
first guide gives its numbers, note and tree, whichever loaded first: the Queen's Gambit and the
Blackmar-Diemer both have "Bishop sacrifice on f7", with different numbers.

## Limits

- A game that has left its guide is found in another only at a position in the table. Listing every
  position would add about 55,000 entries to the index.
- At a position the table doesn't list, the header names the opening that has it once its lesson
  has loaded, but the address keeps the one before: 1.e4 e6 2.d4 c5 3.e5 d5 4.Nf3 as Black is headed
  French at `/lesson/sicilian`. The link opens the same game.
