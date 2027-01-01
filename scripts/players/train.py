"""Has Maia's network learn a player's moves, as src/maia/tuning/tune.ts does on a device.

That learns one position at a time, in WebAssembly; this takes the games of a
career, a few million positions, at some 1,500 a second on 4 cores. Run by index.ts:

    python train.py <maia.bin> <out.bin> <positions> [--test <positions>] [--epochs 1]

The positions are what positions.ts writes. With --test it only prints how
often its likeliest move is the player's there, before and after, and how surprised it is (the
mean of -log of the played move's share): hold newer games back for that.
Setup: pip install -r requirements.txt --index-url https://download.pytorch.org/whl/cpu
"""

import argparse
import math
import time

import numpy as np
import torch
from torch.nn import functional as F

import network

# As positions.ts lays a record out.
BOARDS, WHOLE, LEGAL = 104, 8, 80
RECORD = BOARDS * 8 + WHOLE + LEGAL * 2


def positions(path):
    return np.memmap(path, np.uint8, 'r').reshape(-1, RECORD)


def batch_of(records):
    boards = np.unpackbits(records[:, : BOARDS * 8], axis=1, bitorder='little')
    boards = boards.reshape(-1, BOARDS, 8, 8).astype(np.float32)
    whole = records[:, BOARDS * 8 : BOARDS * 8 + WHOLE].astype(np.float32)
    whole = np.broadcast_to(whole[:, :, None, None], (len(records), WHOLE, 8, 8))
    planes = torch.from_numpy(np.concatenate([boards, whole], 1))
    slots = np.ascontiguousarray(records[:, BOARDS * 8 + WHOLE :]).view('<u2').astype(np.int64)
    return planes.to(memory_format=torch.channels_last), torch.from_numpy(slots)


def scores_of(maia, records):
    """The scores of each position's legal moves, the one played first."""
    planes, slots = batch_of(records)
    none = slots == 0xFFFF
    return maia(planes).gather(1, slots.masked_fill(none, 0)).masked_fill(none, -math.inf)


def judge(maia, records):
    with torch.no_grad():
        scores = torch.cat([scores_of(maia, records[i : i + 1024]) for i in range(0, len(records), 1024)])
    hits = (scores.argmax(1) == 0).float().mean().item()
    loss = F.cross_entropy(scores, torch.zeros(len(scores), dtype=torch.long)).item()
    return f'{100 * hits:.2f}% theirs, {loss:.4f} surprised'


def pace_at(done, climb=0.1):
    """How much of the full rate a step takes: it climbs, then falls along half a cosine wave."""
    if done < climb:
        return done / climb
    return (1 + math.cos(math.pi * (done - climb) / (1 - climb))) / 2


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('maia')
    parser.add_argument('out')
    parser.add_argument('positions')
    parser.add_argument('--test')
    parser.add_argument('--epochs', type=float, default=1)
    parser.add_argument('--batch', type=int, default=256)
    parser.add_argument('--rate', type=float, default=5e-4)
    parser.add_argument('--reach', type=float, default=1)
    parser.add_argument('--seed', type=int, default=1)
    args = parser.parse_args()

    maia = network.read(args.maia).to(memory_format=torch.channels_last)
    before = [p.detach().clone() for p in maia.parameters()]
    test = args.test and np.array(positions(args.test))
    if args.test:
        print('before:', judge(maia, test), flush=True)

    records = positions(args.positions)
    random = np.random.default_rng(args.seed)
    steps = math.ceil(len(records) * args.epochs / args.batch)
    optimizer = torch.optim.Adam(maia.parameters(), args.rate, fused=True)
    order = np.empty(0, np.int64)
    start = told = time.time()
    for step in range(steps):
        while len(order) < args.batch:
            order = np.concatenate([order, random.permutation(len(records))])
        taken, order = order[: args.batch], order[args.batch :]
        for group in optimizer.param_groups:
            group['lr'] = args.rate * pace_at((step + 1) / (steps + 1))
        scores = scores_of(maia, records[np.sort(taken)])
        loss = F.cross_entropy(scores, torch.zeros(len(scores), dtype=torch.long))
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
        if time.time() - told > 60:
            told = time.time()
            print(f'{100 * (step + 1) / steps:.0f}% after {(told - start) / 60:.0f} min', flush=True)

    with torch.no_grad():
        for parameter, was in zip(maia.parameters(), before):
            parameter.copy_(was + args.reach * (parameter - was))
    if args.test:
        print('after:', judge(maia, test), flush=True)
    network.write(maia, args.out)


if __name__ == '__main__':
    main()
