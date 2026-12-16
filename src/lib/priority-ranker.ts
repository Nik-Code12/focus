export type RankingMode = "pick-first" | "order-all" | "place-new";
export type RankingLens = "leverage" | "consequence" | "momentum";

export const RANKING_LENSES: Record<
  RankingLens,
  { id: RankingLens; label: string; question: string; hint: string }
> = {
  leverage: {
    id: "leverage",
    label: "Leverage",
    question: "Which makes the rest of today easier — or heavier if left for later?",
    hint: "Surface the task that removes mental drag or unlocks momentum",
  },
  consequence: {
    id: "consequence",
    label: "Consequence",
    question: "Which hurts more if it slips to tomorrow?",
    hint: "Break ties on deadline-heavy days",
  },
  momentum: {
    id: "momentum",
    label: "Momentum",
    question: "Which one can you actually start in the next 2 minutes?",
    hint: "Break resistance and get moving fast",
  },
};

export const RANKING_LENS_ORDER: RankingLens[] = ["leverage", "consequence", "momentum"];

type PickFirstCore = {
  kind: "pick-first";
  kingId: string | null;
  challengers: string[];
  beatenIds: string[];
};

type InsertionCore = {
  kind: "insertion";
  sorted: string[];
  queue: string[];
  low: number;
  high: number;
};

type CoreState = PickFirstCore | InsertionCore;

type SessionSnapshot = {
  core: CoreState;
  deferredIds: string[];
  comparisonsDone: number;
};

export type RankingSession = {
  mode: RankingMode;
  core: CoreState;
  deferredIds: string[];
  comparisonsDone: number;
  history: SessionSnapshot[];
  done: boolean;
  currentPair: [string, string] | null;
  estimatedRemaining: number;
  orderedIds: string[];
  rankedIds: string[];
};

function estimateInsertionRemaining(core: InsertionCore): number {
  if (core.queue.length === 0) return 0;
  const currentRange = Math.max(1, core.high - core.low + 1);
  let total = Math.ceil(Math.log2(currentRange));
  for (let i = 1; i < core.queue.length; i += 1) {
    const futureSortedLen = core.sorted.length + i;
    total += Math.ceil(Math.log2(futureSortedLen + 1));
  }
  return total;
}

function finalizeSession(
  mode: RankingMode,
  core: CoreState,
  deferredIds: string[],
  comparisonsDone: number,
  history: SessionSnapshot[],
): RankingSession {
  if (core.kind === "pick-first") {
    const done = !core.kingId || core.challengers.length === 0;
    const currentPair: [string, string] | null =
      !done && core.kingId && core.challengers[0] ? [core.kingId, core.challengers[0]] : null;
    const orderedIds = done
      ? core.kingId
        ? [core.kingId, ...core.beatenIds.slice().reverse()]
        : []
      : [];
    const rankedIds = done && core.kingId ? [core.kingId] : [];

    return {
      mode,
      core,
      deferredIds,
      comparisonsDone,
      history,
      done,
      currentPair,
      estimatedRemaining: done ? 0 : core.challengers.length,
      orderedIds,
      rankedIds,
    };
  }

  const done = core.queue.length === 0;
  const activeItem = core.queue[0];
  const mid = Math.floor((core.low + core.high) / 2);
  const pivot = core.sorted[mid];
  const currentPair: [string, string] | null =
    !done && activeItem && pivot ? [activeItem, pivot] : null;

  return {
    mode,
    core,
    deferredIds,
    comparisonsDone,
    history,
    done,
    currentPair,
    estimatedRemaining: estimateInsertionRemaining(core),
    orderedIds: done ? [...core.sorted] : [],
    rankedIds: done ? [...core.sorted] : [],
  };
}

function advanceInsertionIfConverged(core: InsertionCore): InsertionCore {
  let { sorted, queue, low, high } = core;

  while (queue.length > 0 && low >= high) {
    const item = queue[0]!;
    const insertAt = Math.max(0, Math.min(sorted.length, low));
    sorted = [...sorted.slice(0, insertAt), item, ...sorted.slice(insertAt)];
    queue = queue.slice(1);
    low = 0;
    high = sorted.length;
  }

  return { kind: "insertion", sorted, queue, low, high };
}

/**
 * Create a new pairwise decision session for Today's pending tasks.
 * - `pick-first`: King-of-the-Hill tournament taking exact `N - 1` clicks to crown `#1`.
 * - `order-all`: Binary insertion sort producing a complete `#1 -> #N` order.
 * - `place-new`: Binary-inserts only unranked tasks into already-ranked Today tasks (`O(k log N)`).
 */
export function createRankingSession(
  mode: RankingMode,
  pendingIds: string[],
  alreadyRankedIds: string[] = [],
): RankingSession {
  const uniquePending = Array.from(new Set(pendingIds));

  if (mode === "pick-first") {
    const core: PickFirstCore = {
      kind: "pick-first",
      kingId: uniquePending[0] ?? null,
      challengers: uniquePending.slice(1),
      beatenIds: [],
    };
    return finalizeSession(mode, core, [], 0, []);
  }

  if (mode === "place-new") {
    const rankedSet = new Set(alreadyRankedIds);
    const sorted = uniquePending.filter((id) => rankedSet.has(id));
    const unranked = uniquePending.filter((id) => !rankedSet.has(id));

    if (sorted.length > 0 && unranked.length > 0) {
      const core: InsertionCore = advanceInsertionIfConverged({
        kind: "insertion",
        sorted,
        queue: unranked,
        low: 0,
        high: sorted.length,
      });
      return finalizeSession(mode, core, [], 0, []);
    }
  }

  // `order-all` (or fallback when `place-new` has nothing split)
  const initialSorted = uniquePending.length > 0 ? [uniquePending[0]!] : [];
  const initialQueue = uniquePending.slice(1);
  const core: InsertionCore = advanceInsertionIfConverged({
    kind: "insertion",
    sorted: initialSorted,
    queue: initialQueue,
    low: 0,
    high: initialSorted.length,
  });
  return finalizeSession(mode, core, [], 0, []);
}

/** Record the user's choice between Left (`'left'`) and Right (`'right'`) in the current pair. */
export function answerRankingComparison(
  session: RankingSession,
  winner: "left" | "right",
): RankingSession {
  if (session.done || !session.currentPair) return session;

  const snapshot: SessionSnapshot = {
    core: session.core,
    deferredIds: session.deferredIds,
    comparisonsDone: session.comparisonsDone,
  };
  const nextHistory = [...session.history, snapshot];

  if (session.core.kind === "pick-first") {
    const { kingId, challengers, beatenIds } = session.core;
    const challenger = challengers[0];
    if (!kingId || !challenger) return session;

    const nextCore: PickFirstCore =
      winner === "left"
        ? {
            kind: "pick-first",
            kingId,
            challengers: challengers.slice(1),
            beatenIds: [...beatenIds, challenger],
          }
        : {
            kind: "pick-first",
            kingId: challenger,
            challengers: challengers.slice(1),
            beatenIds: [...beatenIds, kingId],
          };

    return finalizeSession(
      session.mode,
      nextCore,
      session.deferredIds,
      session.comparisonsDone + 1,
      nextHistory,
    );
  }

  const { sorted, queue, low, high } = session.core;
  const mid = Math.floor((low + high) / 2);
  // Left is `queue[0]` (new/active item); Right is `sorted[mid]` (existing pivot).
  const nextBounds = winner === "left" ? { low, high: mid } : { low: mid + 1, high };
  const nextCore = advanceInsertionIfConverged({
    kind: "insertion",
    sorted,
    queue,
    low: nextBounds.low,
    high: nextBounds.high,
  });

  return finalizeSession(
    session.mode,
    nextCore,
    session.deferredIds,
    session.comparisonsDone + 1,
    nextHistory,
  );
}

/** Push one of the two currently compared tasks out of Today (deferred to Tomorrow). */
export function deferTaskInSession(
  session: RankingSession,
  side: "left" | "right",
): RankingSession {
  if (session.done || !session.currentPair) return session;
  const targetId = side === "left" ? session.currentPair[0] : session.currentPair[1];

  const snapshot: SessionSnapshot = {
    core: session.core,
    deferredIds: session.deferredIds,
    comparisonsDone: session.comparisonsDone,
  };
  const nextHistory = [...session.history, snapshot];
  const nextDeferred = [...session.deferredIds, targetId];

  if (session.core.kind === "pick-first") {
    const { kingId, challengers, beatenIds } = session.core;
    const nextCore: PickFirstCore =
      side === "left"
        ? {
            kind: "pick-first",
            kingId: challengers[0] ?? null,
            challengers: challengers.slice(1),
            beatenIds,
          }
        : {
            kind: "pick-first",
            kingId,
            challengers: challengers.slice(1),
            beatenIds,
          };

    return finalizeSession(
      session.mode,
      nextCore,
      nextDeferred,
      session.comparisonsDone,
      nextHistory,
    );
  }

  const { sorted, queue, low, high } = session.core;
  if (side === "left") {
    // Drop the active queue item and move to the next item in queue.
    const nextQueue = queue.slice(1);
    const nextCore = advanceInsertionIfConverged({
      kind: "insertion",
      sorted,
      queue: nextQueue,
      low: 0,
      high: sorted.length,
    });
    return finalizeSession(
      session.mode,
      nextCore,
      nextDeferred,
      session.comparisonsDone,
      nextHistory,
    );
  }

  // Drop the pivot `sorted[mid]` and keep placing `queue[0]` into the remaining range.
  const mid = Math.floor((low + high) / 2);
  const nextSorted = [...sorted.slice(0, mid), ...sorted.slice(mid + 1)];
  const nextHigh = Math.max(low, Math.min(high - 1, nextSorted.length));
  const nextCore = advanceInsertionIfConverged({
    kind: "insertion",
    sorted: nextSorted,
    queue,
    low,
    high: nextHigh,
  });

  return finalizeSession(
    session.mode,
    nextCore,
    nextDeferred,
    session.comparisonsDone,
    nextHistory,
  );
}

/** Step back one decision (including undoing a mid-duel deferral). */
export function undoRankingStep(session: RankingSession): RankingSession {
  if (session.history.length === 0) return session;
  const previous = session.history[session.history.length - 1]!;
  return finalizeSession(
    session.mode,
    previous.core,
    previous.deferredIds,
    previous.comparisonsDone,
    session.history.slice(0, -1),
  );
}
