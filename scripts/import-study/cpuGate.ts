/**
 * The CPU work of one process (Stockfish's searches and Maia's estimates)
 * under one limit: `cpuTurns` hands out an engine or a thread only with a
 * free slot of the process's `CpuGate`. A run with no gate (`limitCpu` never
 * called) is unlimited, so the import keeps every engine busy; the stats
 * step (`yarn stats`) shares a gate across the lessons it builds side by
 * side, and closes it while the machine is in use (./idleGate.ts).
 */
import { takeTurns } from './takeTurns';

/** Slots for CPU work: `take` starts `start` once one is free (and the gate open); `give` frees it. */
export interface CpuGate {
  take(start: () => void): () => void;
  give(): void;
  /** Gives out no slot until `open`; work already running goes on. */
  close(): void;
  open(): void;
}

/** `slots` slots, open. */
export function cpuGate(slots: number): CpuGate {
  if (!Number.isInteger(slots) || slots < 1) throw new Error(`Not a slot count: ${slots}`);
  let free = slots;
  let open = true;
  const waiting: (() => void)[] = [];
  const startWaiting = () => {
    while (open && free > 0 && waiting.length) {
      free--;
      waiting.shift()!();
    }
  };
  return {
    take(start) {
      waiting.push(start);
      startWaiting();
      return () => {
        const queued = waiting.indexOf(start);
        if (queued >= 0) waiting.splice(queued, 1);
      };
    },
    give() {
      free++;
      startWaiting();
    },
    close() {
      open = false;
    },
    open() {
      open = true;
      startWaiting();
    },
  };
}

let current: CpuGate | undefined;

/**
 * Puts this process's CPU work under `gate` (none: no limit): only the
 * engines and threads made after, so call it before making any.
 */
export function limitCpu(gate: CpuGate | undefined): void {
  current = gate;
}

/**
 * `items` (engines, threads) taken in turns as `takeTurns` hands them out,
 * each running only with a slot of the process's gate as it was when the
 * turns were made: an item is taken first and the slot after, so work
 * waiting on a busy engine holds no slot another pool could use. `give`
 * hands back the item and its slot.
 */
export function cpuTurns<T>(items: readonly T[]) {
  const turns = takeTurns(items);
  const gate = current;
  if (!gate) return turns;
  return {
    take(start: (item: T) => void): () => void {
      let state: 'item' | 'slot' | 'running' | 'left' = 'item';
      let item: T;
      let leaveSlot = () => {};
      const leaveItem = turns.take((taken) => {
        item = taken;
        state = 'slot';
        leaveSlot = gate.take(() => {
          state = 'running';
          start(taken);
        });
      });
      return () => {
        if (state === 'item') leaveItem();
        // Left while waiting for its slot: the item goes back.
        if (state === 'slot') {
          leaveSlot();
          turns.give(item);
        }
        if (state !== 'running') state = 'left';
      };
    },
    give(item: T) {
      turns.give(item);
      gate.give();
    },
  };
}
