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

import { useInFront } from '@/components/inFront';
import { requireProvider } from '@/context/requireProvider';
import { isPatricia } from '@/opponent/opponent';
import { useSettings } from '@/settings/SettingsProvider';

/**
 * How long an engine keeps running once nothing needs it, so stepping out of
 * a lesson and back doesn't start Stockfish again (about 0.75 s on a phone).
 */
export const KEEP_MS = 60_000;

/** The engines a screen can say it needs (`useNeedsStockfish`, `useNeedsPatricia`). */
type Needed = 'stockfish' | 'patricia';

/** How many screens need each engine. */
type Screens = Readonly<Record<Needed, number>>;

/** Lets a screen add itself to, or take itself off, the count of screens that need an engine. */
const DemandContext = createContext<Dispatch<SetStateAction<Screens>> | null>(null);

/**
 * Runs each engine while something needs it: Stockfish lite while the
 * evaluation bar or the opponent uses it, or a screen calls
 * `useNeedsStockfish()` (a lesson, which always labels moves with it),
 * full Stockfish while it's the opponent, and Patricia while it's the
 * opponent or a screen calls `useNeedsPatricia()`. Once
 * nothing needs one, it stops after `KEEP_MS`, which frees its memory. The
 * root layout renders it once around every screen, with `<StockfishHost />`
 * as `liteHost`, `<FullStockfishHost />` as `fullHost` and `<PatriciaHost />` as
 * `patriciaHost`; it takes the hosts as props so screens calling the hook
 * don't import the engines.
 */
export function EnginesWhileNeeded({
  liteHost,
  fullHost,
  patriciaHost,
  children,
}: {
  readonly liteHost: ReactElement;
  readonly fullHost: ReactElement;
  readonly patriciaHost: ReactElement;
  readonly children: ReactNode;
}) {
  const { evaluationEngine, opponent } = useSettings();
  const [screens, setScreens] = useState<Screens>({ stockfish: 0, patricia: 0 });
  const lite = useKept(
    evaluationEngine === 'stockfish' || opponent === 'stockfish' || screens.stockfish > 0,
  );
  const full = useKept(opponent === 'stockfish-full');
  const patricia = useKept(isPatricia(opponent) || screens.patricia > 0);
  return (
    <DemandContext value={setScreens}>
      {children}
      {lite ? liteHost : null}
      {full ? fullHost : null}
      {patricia ? patriciaHost : null}
    </DemandContext>
  );
}

/** Whether to run an engine: from when it's `needed` until `KEEP_MS` after it no longer is. */
function useKept(needed: boolean): boolean {
  const [running, setRunning] = useState(needed);
  if (needed && !running) setRunning(true);
  useEffect(() => {
    if (needed || !running) return;
    const timer = setTimeout(() => setRunning(false), KEEP_MS);
    return () => clearTimeout(timer);
  }, [needed, running]);
  return running;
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
function useNeeds(engine: Needed, needed: boolean) {
  const setScreens = requireProvider(use(DemandContext), 'EnginesWhileNeeded');
  const inFront = useInFront();
  const counts = needed && inFront;
  useEffect(() => {
    if (!counts) return;
    const add = (by: number) =>
      setScreens((screens) => ({ ...screens, [engine]: screens[engine] + by }));
    add(1);
    return () => add(-1);
  }, [engine, counts, setScreens]);
}
