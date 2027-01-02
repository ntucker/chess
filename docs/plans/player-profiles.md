# Player profiles

Type a lichess or chess.com name and the app loads that account's games and counts the opening moves
played in them. For an opponent, the board plays that person's moves; for the learner, a page lists
what keeps costing them. Example: in the Stafford Gambit (1.e4 e5 2.Nf3 Nf6) the lesson expects
3.Nxe5, but an opponent whose nine games got there played 3.Bc4 eight times and 3.Nc3 once. Auto
play then plays 3.Bc4, the move list marks 3.Nc3 as played in only one game, and the traps after
3.Nxe5 get no chance of coming up, since none of those games got to them.

Full plan with pictures and measurements: [plan](https://claude.ai/artifact/3dK8EcFLm7A6kwBNaucEVK).
Where it differs from this file, this file wins.

## Decisions (Nathaniel, 2026-12-27 to 2026-12-29)

- **One game is enough** to count a person's move, unlike the 100 a rating band needs, but whatever
  rests on a single game is marked, since they may not play it again. On 16 lichess players, the
  move of their one earlier game was their next move 60% of the time, and Maia's guess 49%.
- **Their counts and their level's show together** in the move list, as one bar for the person with
  a tick for players at their level, so the learner sees where the person strays from what is usual.
  This replaces the plan's first choice, their counts alone.
- **Where an opponent has no game**, their reply and the move list's rows are guessed (from
  positions of theirs like it, or by a network trained on them) and marked as guesses, and the
  engine at their level plays where nothing tells. A trap's chance there is that of the players at
  their level, estimated by Maia where too few were there. Their games cover the first moves: with
  400 loaded, a position they had been in is reached 79% of the time at move 3 and 6% at move 8.
- **Explore plays the likeliest move**; Practice starts with it and then goes through their others,
  so the learner meets each.
- **An opponent may have several accounts**, a lichess and a chess.com one, which count together,
  and the learner can have only one time format of theirs count; guesses still learn from all of
  them. The learner's own page reads one account at a time. Bullet and daily games never count.
- **The app teaches learners their own likely mistakes**, which it first left out
  ([opportunities](opportunities.md)).
- **What the learner's own page lists**: moves they played in 3 or more games that lose at least 5
  points of winning chances, openings they score clearly below what the ratings predict, and the
  traps an opponent could set for them. A move a lesson teaches is never listed as costing them. A
  trap can be one they never met: their games say how often they get near it, and players at their
  level how often such a player falls for it.

## Shape

- A player's games stay on the device. `src/profile/AGENTS.md` says how they are read, and what a
  change there must keep.
- `personLesson` puts a person's counts into a copy of the lesson, so the opportunity list, a guide
  and the traps' chances read it as they read any lesson.
- The learner's own page is `/look-out`, opened from Import. Its traps need no search of their own:
  they are the lessons for the other side, read with the learner's games.

## Pieces

### Piece A: Load a player and play against them

Done: #513. Followed by picking from the players one follows on lichess (#525), several accounts
(#535), one time format (#542), guessed moves (#529, shown in the move list by #539) and training a
network on a person (#541).

### Piece B: Their counts in the move list

Done: #515, and #534 for their level beside them.

### Piece C: Traps by their counts

Done: #516.

### Piece D: What to look out for

Done: #536.

### Piece E: Traps opponents could set for you

Done: #553.

## Limits

- An account first loads about 500 of its newest games, looks for newer ones on each visit and loads
  older ones when asked, up to 2,000. The first 12 moves of each are kept, so a person's counts end
  there.
- chess.com ratings are raised by 150 to compare them with lichess's: a rough amount, since neither
  site publishes a table.
- The learner's own page names traps only from openings the app has a lesson for.
