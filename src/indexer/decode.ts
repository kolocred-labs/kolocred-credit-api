import { scValToNative, type rpc } from "@stellar/stellar-sdk";
import type { IndexedEvent, Outcome } from "../db/types.js";

const outcomes: Record<string, Outcome> = {
  OnTime: "on_time",
  Late: "late",
  Missed: "missed",
};

function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function address(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function integer(value: unknown): number | null {
  const parsed = typeof value === "bigint" ? Number(value) : value;
  return typeof parsed === "number" && Number.isInteger(parsed) ? parsed : null;
}

/** The event's stable suffix, unique inside its transaction. */
function eventIndex(id: string): string {
  const separator = id.lastIndexOf("-");
  return separator === -1 ? id : id.slice(separator + 1);
}

/** Return the indexed event, or null for an event this service does not store. */
export function decodeRecordEvent(event: rpc.Api.EventResponse): IndexedEvent | null {
  const name: unknown = event.topic[0] ? scValToNative(event.topic[0]) : undefined;
  if (typeof name !== "string") {
    return null;
  }

  const base = {
    ledger: event.ledger,
    txHash: event.txHash,
    eventIndex: eventIndex(event.id),
  };

  if (name === "circle_registered") {
    const circle = address(event.topic[1] ? scValToNative(event.topic[1]) : undefined);
    return circle ? { kind: "circle_registered", circle, ...base } : null;
  }

  if (name === "logged") {
    const member = address(event.topic[1] ? scValToNative(event.topic[1]) : undefined);
    const circle = address(event.topic[2] ? scValToNative(event.topic[2]) : undefined);
    const data = record(scValToNative(event.value));
    if (!member || !circle || !data) {
      return null;
    }
    const round = integer(data.round);
    const outcome = Array.isArray(data.outcome) ? outcomes[String(data.outcome[0])] : undefined;
    const amount =
      typeof data.amount === "bigint" || typeof data.amount === "number"
        ? String(data.amount)
        : null;
    if (round === null || !outcome || amount === null) {
      return null;
    }
    return { kind: "logged", circle, member, round, outcome, amount, ...base };
  }

  if (name === "finished") {
    const member = address(event.topic[1] ? scValToNative(event.topic[1]) : undefined);
    const circle = address(event.topic[2] ? scValToNative(event.topic[2]) : undefined);
    const data = record(scValToNative(event.value));
    if (!member || !circle || !data || typeof data.defaulted !== "boolean") {
      return null;
    }
    return { kind: "finished", circle, member, defaulted: data.defaulted, ...base };
  }

  return null;
}
