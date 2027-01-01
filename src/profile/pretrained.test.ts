import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';

import { describe, expect, it } from '@jest/globals';

import { parsePersonId } from './person';
import {
  parsePlayer,
  parsePlayerGames,
  parsePlayers,
  playerFile,
  playersText,
  type PretrainedPlayer,
  pretrainedId,
  readPlayerFile,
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

const bufferOf = (bytes: Uint8Array) => bytes.slice().buffer as ArrayBuffer;

describe('a player to download', () => {
  it('reads back from the list, which leaves out what this version of the app cannot read', () => {
    expect(parsePlayers(playersText([PLAYER]))).toEqual([PLAYER]);
    const text = JSON.stringify({
      players: [{ ...PLAYER, file: '../elsewhere' }, { ...PLAYER, rating: 5000 }, null, PLAYER],
    });
    expect(parsePlayers(text)).toEqual([PLAYER]);
    expect(parsePlayer(undefined)).toBeUndefined();
    expect(parsePlayers('<!doctype html>')).toEqual([]);
  });

  it('comes with its games, whatever their pace and site, and its network', () => {
    const games = [
      { ...game('white', 'e4', 'e5', 'Nf3'), speed: 'bullet' as const, rating: 3100, at: 9 },
      { ...game('black', 'd4', 'd5'), site: 'chess.com' as const, at: 5 },
    ];
    const file = readPlayerFile(bufferOf(playerFile(games, new Uint8Array([1, 2, 3]))));
    expect([...new Uint8Array(file.network)]).toEqual([1, 2, 3]);
    const read = parsePlayerGames(new TextDecoder().decode(file.games));
    expect(read).toMatchObject([
      { site: 'lichess', speed: 'bullet', side: 'white', moves: games[0].moves, rating: 3100 },
      { site: 'chess.com', side: 'black', moves: games[1].moves },
    ]);
    expect(() => readPlayerFile(bufferOf(new TextEncoder().encode('<!doctype html>')))).toThrow();
  });

  it('is a person of its own, whoever else has its accounts', () => {
    const id = pretrainedId(PLAYER);
    expect(parsePersonId(JSON.parse(JSON.stringify(id)))).toEqual(id);
    // The store finds each account's answers by this between spaces.
    expect(profileKey(id)).toBe('pretrained/ned-(bullet)');
  });
});

describe('public/players', () => {
  const FOLDER = 'public/players';
  const players = parsePlayers(readFileSync(`${FOLDER}/index.json`, 'utf8'));

  it('has the file of each player listed, whole, and no other', () => {
    expect(players.length).toBeGreaterThan(0);
    for (const { file, bytes } of players) {
      expect(existsSync(`${FOLDER}/${file}.bin`)).toBe(true);
      expect(statSync(`${FOLDER}/${file}.bin`).size).toBe(bytes);
    }
    expect(readdirSync(FOLDER).sort()).toEqual(
      ['index.json', ...players.map(({ file }) => `${file}.bin`)].sort(),
    );
  });

  it('has files this app reads', () => {
    for (const { file } of players) {
      const { games, network } = readPlayerFile(bufferOf(readFileSync(`${FOLDER}/${file}.bin`)));
      expect(parsePlayerGames(new TextDecoder().decode(games)).length).toBeGreaterThan(1000);
      expect(network.byteLength).toBeGreaterThan(1_000_000);
    }
  });
});
