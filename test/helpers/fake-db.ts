import type { CreditDb } from "../../src/db/index.js";

const notUsed = (method: string): Promise<never> =>
  Promise.reject(new Error(`fake database method ${method} not used in this test`));

export function fakeDb(overrides: Partial<CreditDb> = {}): CreditDb {
  const base: CreditDb = {
    isLender: () => Promise.resolve(false),
    addLender: () => notUsed("addLender"),
    insertConsent: () => notUsed("insertConsent"),
    listConsentsForMember: () => Promise.resolve([]),
    listActiveConsentsForLender: () => Promise.resolve([]),
    findActiveConsent: () => Promise.resolve(null),
    logAccess: () => Promise.resolve(),
    listAccessLog: () => Promise.resolve([]),
    getIndexerState: () => Promise.resolve({ cursor: null, last_ledger: null }),
    getHistory: () => Promise.resolve([]),
    getFinishedCircles: () => Promise.resolve([]),
    getNetworkStats: () => Promise.resolve({ co_members: 0, co_member_circles_median: 0 }),
    applyEvents: () => Promise.resolve(),
    close: () => Promise.resolve(),
  };
  return { ...base, ...overrides };
}
