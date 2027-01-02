import { readdirSync, readFileSync, statSync } from 'node:fs';

import { describe, expect, it } from '@jest/globals';

import { readNetworkFile } from '@/maia/network';
import { atOnce } from '@/slices';

import { parsePersonId } from './person';
import {
  parsePlayer,
  parsePlayerGames,
  parsePlayers,
  playerGamesText,
  PLAYERS_FORMAT,
  playersText,
  type PretrainedPlayer,
  pretrainedId,
} from './pretrained';
import { profileKey } from './profile';
import { game } from './profile.fixture';

const PLAYER: PretrainedPlayer = {
  name: 'Ned (bullet)',
  version: 2,
  date: '2027-01-01',
  file: 'pretrained-ned-bullet-2',
  bytes: 12,
  games: 3,
  rating: 1900,
  accounts: [
    { site: 'lichess', name: 'Ned' },
    { site: 'chess.com', name: 'ned_k' },
  ],
};

describe('a player to download', () => {
  it('reads back from the list, which leaves out what this version of the app cannot read', () => {
    expect(parsePlayers(playersText([PLAYER]))).toEqual([PLAYER]);
    const text = JSON.stringify({
      players: [{ ...PLAYER, file: '../elsewhere' }, { ...PLAYER, rating: 5000 }, null, PLAYER],
    });
    expect(parsePlayers(text)).toEqual([PLAYER]);
    expect(parsePlayer(undefined)).toBeUndefined();
    expect(parsePlayers(playersText([]))).toEqual([]);
    expect(() => parsePlayers('<!doctype html>')).toThrow();
  });

  it('comes with its games, whatever their pace and site', () => {
    const games = [
      { ...game('white', 'e4', 'e5', 'Nf3'), speed: 'bullet' as const, rating: 3100, at: 9 },
      { ...game('black', 'd4', 'd5'), site: 'chess.com' as const, at: 5 },
    ];
    expect(atOnce(parsePlayerGames(playerGamesText(games)))).toMatchObject([
      { site: 'lichess', speed: 'bullet', side: 'white', moves: games[0].moves, rating: 3100 },
      { site: 'chess.com', side: 'black', moves: games[1].moves },
    ]);
  });

  it('keeps reading the files that are out there: once gameToSave changes, pretrained.ts needs a reader and writer of this shape', () => {
    const text = playerGamesText([{ ...game('white', 'e4', 'e5', 'Nf3'), speed: 'bullet', at: 9 }]);
    expect([PLAYERS_FORMAT, text]).toMatchInlineSnapshot(`
     [
       1,
       "[{"at":9,"site":"lichess","speed":"bullet","side":"white","moves":"Мฤʕ","movedIn":"1zrufmh543o 1l50x56omb5","later":""}]",
     ]
    `);
  });

  it('is a person of its own, whoever else has its accounts', () => {
    const id = pretrainedId(PLAYER);
    expect(parsePersonId(JSON.parse(JSON.stringify(id)))).toEqual(id);
    // The store finds each account's answers by this between spaces.
    expect(profileKey(id)).toBe('pretrained/ned-(bullet)');
  });
});

describe('public/players', () => {
  const FOLDER = `public/players/${PLAYERS_FORMAT}`;
  const players = parsePlayers(readFileSync(`${FOLDER}/index.json`, 'utf8'));
  const filesOf = ({ file }: PretrainedPlayer) => [`${file}.bin`, `${file}-games.json`];

  it('has the files of each player listed, whole, and no others', () => {
    expect(players.length).toBeGreaterThan(0);
    for (const player of players) {
      const sizes = filesOf(player).map((file) => statSync(`${FOLDER}/${file}`).size);
      expect(sizes[0] + sizes[1]).toBe(player.bytes);
    }
    expect(readdirSync(FOLDER).sort()).toEqual(['index.json', ...players.flatMap(filesOf)].sort());
  });

  it('has games this app reads, and names it tells apart', () => {
    for (const { file, games } of players) {
      const text = readFileSync(`${FOLDER}/${file}-games.json`, 'utf8');
      expect(atOnce(parsePlayerGames(text)).length).toBe(Math.min(games, 5000));
    }
    const ids = new Set(players.map((player) => profileKey(pretrainedId(player))));
    expect(ids.size).toBe(players.length);
  });

  it('has networks this app runs', () => {
    for (const { file } of players) {
      const network = readNetworkFile(readFileSync(`${FOLDER}/${file}.bin`));
      expect(network.hasValue).toBe(false);
    }
  });
});
