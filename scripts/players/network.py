"""Maia's network (scripts/maia/network.c) for PyTorch, read from and written to the app's .bin files."""

import struct

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

INPUTS, CHANNELS, BLOCKS, SQUEEZED, MOVES = 112, 64, 6, 8, 80


class Block(nn.Module):
    def __init__(self):
        super().__init__()
        self.conv1 = nn.Conv2d(CHANNELS, CHANNELS, 3, padding=1)
        self.conv2 = nn.Conv2d(CHANNELS, CHANNELS, 3, padding=1)
        self.squeeze = nn.Linear(CHANNELS, SQUEEZED)
        self.gate = nn.Linear(SQUEEZED, 2 * CHANNELS)

    def forward(self, x):
        out = self.conv2(F.relu(self.conv1(x)))
        gates = self.gate(F.relu(self.squeeze(out.mean((2, 3)))))
        scale, shift = gates[:, :, None, None].chunk(2, 1)
        return F.relu(x + out * scale.sigmoid() + shift)


class Maia(nn.Module):
    """A score for each of `MOVES` kinds of move from each square (`policySlot` in src/maia/policy.ts)."""

    def __init__(self):
        super().__init__()
        self.input = nn.Conv2d(INPUTS, CHANNELS, 3, padding=1)
        self.blocks = nn.Sequential(*(Block() for _ in range(BLOCKS)))
        self.policy1 = nn.Conv2d(CHANNELS, CHANNELS, 3, padding=1)
        self.policy = nn.Conv2d(CHANNELS, MOVES, 3, padding=1)

    def forward(self, planes):
        x = self.blocks(F.relu(self.input(planes)))
        return self.policy(F.relu(self.policy1(x))).flatten(1)


def read(path):
    """The network in a .bin file, without its value head (`readNetworkFile` in src/maia/network.ts)."""
    data = open(path, 'rb').read()
    assert data[:4] == b'MAIA'
    at, tensors = 12, []
    while at < len(data):
        low, high, count = struct.unpack_from('<ffI', data, at)
        values = np.frombuffer(data, '<u2', count, at + 12).astype(np.float64)
        tensors.append(low + values * ((high - low) / 0xFFFF))
        at += 12 + 2 * count
    maia = Maia()
    assert struct.unpack_from('<3H', data, 6) == (BLOCKS, CHANNELS, SQUEEZED)
    # The parameters are in the order of the file: each layer's weights, then its biases.
    for parameter, tensor in zip(maia.parameters(), tensors):
        parameter.data = torch.tensor(tensor, dtype=torch.float32).reshape(parameter.shape).contiguous()
    return maia


def write(maia, path):
    """Writes what `networkFileBytes` in src/maia/network.ts does."""
    out = [b'MAIA', struct.pack('<4H', 1, BLOCKS, CHANNELS, SQUEEZED)]
    for parameter in maia.parameters():
        values = parameter.detach().numpy().astype(np.float64).ravel()
        # As the file keeps them, in 32 bits, since the app works the values out from those.
        low, high = struct.unpack('<2f', struct.pack('<2f', values.min(), values.max()))
        steps = np.clip(np.round((values - low) / (high - low) * 0xFFFF), 0, 0xFFFF)
        out += [struct.pack('<ffI', low, high, len(values)), steps.astype('<u2').tobytes()]
    with open(path, 'wb') as file:
        file.write(b''.join(out))
