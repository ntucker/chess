# Google Play listing

What to paste into Play Console for Opening Night. The images beside this file are drawn by
`yarn brand` (`icon-512.png`, `feature-graphic.png`); the phone screenshots in `screenshots/` come
from a release build on the Android emulator. Keep both true to the app: change the text here when
a feature it names changes, retake a screenshot when its screen changes, and upload them again.

## Main store listing

**App name** (30 characters at most)

> Opening Night: Chess Openings

**Short description** (80 at most)

> Learn chess openings by playing them, against an opponent who plays like people.

**Full description** (4,000 at most)

> Opening Night teaches chess openings the way you learn best: by playing them. Pick an opening and
> play your moves on the board. The guide marks the book move, shows the idea behind each move with
> arrows on the board, and answers the way real players at your level answer.
>
> PLAY, DON'T MEMORIZE
> • Explore an opening move by move, or try any move you're curious about and see why the book
> prefers another.
> • Practice a line from memory. A clean run, with no move off the book and no take-back, marks the
> line as learned.
> • Spot the traps: each opening shows the tricks the other side falls for, and the reply that
> punishes them.
>
> AN OPPONENT THAT PLAYS LIKE PEOPLE
> Your opponent is a neural network trained on millions of human games, from 1100 to 1900 rating.
> It answers with the moves players at that level actually choose, so you prepare for the games you
> will really play. Want more? Stockfish takes over at the top.
>
> OPENINGS FOR WHITE AND BLACK
> Caro-Kann, Slav, French, Sicilian and King's Indian Defences; Ruy Lopez, Italian Game, Queen's
> Gambit and London System; the Anti-London and Anti-Sicilian; and gambits like the Stafford,
> Lucchini and Boden-Kieseritzky. Every line is built from respected opening guides and checked by
> Stockfish, and each opening credits its sources.
>
> NO ACCOUNT, NO ADS
> Opening Night is free and open source. It collects no data, needs no sign-up, and works offline:
> the engines run on your phone. Only Full Stockfish, the strongest opponent, and players ready to
> practise against download, once each, when you first pick them.

**App icon**: `icon-512.png`. **Feature graphic**: `feature-graphic.png`. **Phone screenshots**:
every image in `screenshots/`, in name order.

## Store settings

- **App or game**: Game. **Category**: Board.
- **Tags**: Chess, Board, Educational (pick from Play's list; up to five).
- **Contact email**: required, and shown on the listing.
- **Website**: https://ntucker.github.io/chess

## App content (Policy and programs → App content)

- **Privacy policy**: https://ntucker.github.io/chess/privacy
- **Ads**: No, the app contains no ads.
- **App access**: All functionality is available without special access.
- **Content rating**: answer the questionnaire as a board game with no violence, sexual content,
  language, drugs, gambling or user interaction. It should come out as Everyone / PEGI 3.
- **Target audience**: 13 and over. Including under-13 age groups brings in the Families policy's
  extra requirements; the app suits children, but nothing in it is made for them.
- **Data safety**: the app collects no user data and shares none. Answer "No" to "Does your app
  collect or share any of the required user data types?" The developer receives nothing. Four kinds
  of network request leave the device: downloads from GitHub Pages (Full Stockfish, once, and the
  list of players ready to download, with the files of each one picked), which send nothing about
  the user; importing a game from lichess or chess.com, which sends the site the
  game id or player name the user typed, with no account or token, and saves nothing it gets back
  (it stays in memory while the app runs); practising against a lichess or chess.com player, or
  looking at the user's own games there, which sends the site the name of the player the user typed
  or picked (also to the other site, when they go to add that player's account there), of the
  opponent in a game the user imported and plays on from, or, for the user's own games, their
  lichess username or chess.com name, with no account or token, and keeps that player's public games
  on the device until the user removes them, signs out of the account they came from (which leaves
  those of a name they also practise against or picked as their own), or later players' games need
  the room, and what the app works out from a player's games until the user removes that player
  everywhere they added them; and, only for a user who signs in with lichess, the sign-in itself,
  then the opening explorer's counts for the positions the finder and the guide's move lists ask
  about, and who the user follows when they look for a player to practise against (kept only in
  memory), both sent with the token the sign-in gave. The username and token stay on the device, and
  go only to lichess, the service the user chose to sign in to, which Play's form treats as a
  user-initiated transfer rather than sharing. The opportunities a user saves (their moves, the
  numbers the finder measured, and the names of the accounts whose games it counted), what the app's
  engine makes of the moves the user repeats (the oldest go once there are thousands, and all when
  storage needs the room), the chess.com name a user keeps on Import and the names they pick as
  their own stay on the device, like settings and progress; only those names are sent, as the player
  name of an import or of the user's own games.
- **Government apps**, **Financial features**, **Health**, **News**: not applicable (No).
