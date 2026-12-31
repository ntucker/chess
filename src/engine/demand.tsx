import {
  createContext,
  type Dispatch,
  type ReactElement,
  type ReactNode,
  type SetStateAction,
  use,
  useEffect,
  useState,
} from 'react';

import { useInFront } from '@/context/inFront';
import { requireProvider } from '@/context/requireProvider';
import type { EvaluationEngine } from '@/evaluation/evaluation';
import { type OpponentEngine, opponentEngine } from '@/opponent/opponent';
import { useKnownOpponent } from '@/opponent/useOpponent';
import { useSettings } from '@/settings/SettingsProvider';

/**
 * How long an engine keeps running once nothing needs it, so stepping out of
 * a lesson and back doesn't start Stockfish again (about 0.75 s on a phone).
 */
export const KEEP_MS = 60_000;

/**
 * The engines that run here, whether they evaluate or play. Maia starts with
 * its first question, in a host of its own (`NetworkHost` in `src/maia/`).
 */
type HostedEngine = Exclude<EvaluationEngine | OpponentEngine['engine'], 'maia'>;

/** What runs each engine. */
type Hosts = Readonly<Record<HostedEngine, ReactElement>>;

/** How many screens need each engine (`useNeedsStockfish`, `useNeedsPatricia`). */
type Screens = Readonly<Partial<Record<HostedEngine, number>>>;

/** Lets a screen add itself to, or take itself off, the count of screens that need an engine. */
const DemandContext = createContext<Dispatch<SetStateAction<Screens>> | null>(null);

/**
 * Runs each engine while something needs it: Stockfish lite while the
 * evaluation bar or the opponent uses it, or a screen calls
 * `useNeedsStockfish()` (a lesson, which always labels moves with it),
 * full Stockfish while it's the opponent, and Patricia while it's the
 * opponent or a screen calls `useNeedsPatricia()`. Once
 * nothing needs one, it stops after `KEEP_MS`, which frees its memory. The
 * root layout renders it once around every screen, with each engine's host
 * in `hosts`; it takes them as a prop so screens calling the hook don't
 * import the engines.
 */
export function EnginesWhileNeeded({
  hosts,
  children,
}: {
  readonly hosts: Hosts;
  readonly children: ReactNode;
}) {
  const [screens, setScreens] = useState<Screens>({});
  return (
    <DemandContext value={setScreens}>
      {children}
      <NeededHosts hosts={hosts} screens={screens} />
    </DemandContext>
  );
}

/** The hosts of the engines something needs: apart, since it draws anew with every change of the store. */
function NeededHosts({ hosts, screens }: { readonly hosts: Hosts; readonly screens: Screens }) {
  const { evaluationEngine } = useSettings();
  const opponent = useKnownOpponent();
  const needed = (engine: HostedEngine) =>
    engine === evaluationEngine ||
    (opponent !== undefined && engine === opponentEngine(opponent).engine) ||
    Boolean(screens[engine]);
  return (Object.keys(hosts) as HostedEngine[]).map((engine) => (
    <Kept key={engine} needed={needed(engine)}>
      {hosts[engine]}
    </Kept>
  ));
}

/** Runs an engine's host, its child, from when it's `needed` until `KEEP_MS` after it no longer is. */
function Kept({ needed, children }: { readonly needed: boolean; readonly children: ReactElement }) {
  const [running, setRunning] = useState(needed);
  if (needed && !running) setRunning(true);
  useEffect(() => {
    if (needed || !running) return;
    const timer = setTimeout(() => setRunning(false), KEEP_MS);
    return () => clearTimeout(timer);
  }, [needed, running]);
  return running ? children : null;
}

/**
 * Keeps Stockfish running while `needed` and the screen is in front
 * (`useInFront`), beside what the settings ask for. A screen whose requests
 * need it says so here rather than the root guessing from routes.
 */
export const useNeedsStockfish = (needed = true) => useNeeds('stockfish', needed);

/** Keeps Patricia running while `needed`, beside what the settings ask for, as `useNeedsStockfish` does Stockfish. */
export const useNeedsPatricia = (needed = true) => useNeeds('patricia', needed);

/** Counts the calling screen among those that need `engine` while `needed` and in front. */
function useNeeds(engine: HostedEngine, needed: boolean) {
  const setScreens = requireProvider(use(DemandContext), 'EnginesWhileNeeded');
  const inFront = useInFront();
  const counts = needed && inFront;
  useEffect(() => {
    if (!counts) return;
    const add = (by: number) =>
      setScreens((screens) => ({ ...screens, [engine]: (screens[engine] ?? 0) + by }));
    add(1);
    return () => add(-1);
  }, [engine, counts, setScreens]);
}
