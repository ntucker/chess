// A UCI engine that plays Patricia's move the way the app's Patricia
// opponent does (getPatriciaMove, src/stockfish/engine.ts), for the rating
// matches (rate.ts): every move is a fresh search (`ucinewgame`) of the
// step's node limit with no clock, and the move played is the first line of
// the deepest whole depth the search finished, not Patricia's own bestmove.
//
//   tsx scripts/patricia/appSearch.ts <native patricia> <nodes>
//
// Everything else passes through, so a match runner (fastchess) drives it
// like any engine; it ignores the clock it is given.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

import {
  addLine,
  isWholeDepth,
  parseInfo,
  positionCommand,
  type SearchLine,
} from '@/stockfish/uci';

const [binary, nodeArg] = process.argv.slice(2);
const nodes = Number(nodeArg);
if (!binary || !Number.isInteger(nodes) || nodes <= 0)
  throw new Error('Usage: appSearch.ts <native patricia> <nodes>');

const patricia = spawn(binary, [], { stdio: ['pipe', 'pipe', 'inherit'] });
patricia.on('exit', (code) => process.exit(code ?? 1));
const send = (command: string) => patricia.stdin.write(`${command}\n`);

/** The position the runner set last; every search sends it again after `ucinewgame`. */
let position = positionCommand([]);
/** The running search's lines: those it is printing, and its deepest whole depth. */
let search: { printing: SearchLine[]; deepest?: SearchLine } | undefined;

createInterface({ input: process.stdin }).on('line', (command) => {
  if (command.startsWith('position ')) position = command;
  else if (command.startsWith('go')) {
    search = { printing: [] };
    send('ucinewgame');
    send(position);
    send(`go nodes ${nodes}`);
  } else send(command);
});

createInterface({ input: patricia.stdout }).on('line', (line) => {
  if (search && line.startsWith('bestmove')) {
    const move = search.deepest?.move;
    search = undefined;
    // Patricia's own pick only when no depth finished whole, where the app would fail instead.
    console.log(move ? `bestmove ${move}` : line);
    return;
  }
  const info = search && parseInfo(line);
  if (search && info) {
    search.printing = addLine(search.printing, info, info.rank);
    const [first] = search.printing;
    if (isWholeDepth(search.printing, 1, nodes) && first.depth > (search.deepest?.depth ?? 0))
      search.deepest = first;
  }
  console.log(line);
});
