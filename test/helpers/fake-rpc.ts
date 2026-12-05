import type { RecordRpc } from "../../src/rpc/client.js";

export function fakeRpc(overrides: Partial<RecordRpc> = {}): RecordRpc {
  return {
    getEvents: () => Promise.reject(new Error("fake RPC getEvents not used in this test")),
    getSummary: () => Promise.reject(new Error("fake RPC getSummary not used in this test")),
    ...overrides,
  };
}
