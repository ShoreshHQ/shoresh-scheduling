/**
 * What a change leaves for its Undo, which only the connector holds, while it runs (Apex AgentUndoRecord,
 * read by connect/undo.js): the camp keeps nothing of it (API-1.14).
 */
import type { Row } from "../door/shared/here.ts";
import { textIn, type Body } from "./opened.ts";

/** `kind`: a hand edit, a Lock or Unlock the history goes on past, or Undo's own answer. */
export const leftForUndo = (
  kind: "edit" | "lock" | "undone",
  { schedule, label, seen }: Row,
  more: Row = {}
): Row => ({
  schedule,
  kind,
  label,
  made: new Date().toISOString(),
  seen: seen ?? null,
  ...more
});

const isRow = (value: unknown): value is Body =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What the connector holds for this schedule, or null. */
export function heldFor({ held }: Body, schedule: string): Body | null {
  const mine = isRow(held) ? held[schedule] : undefined;
  return isRow(mine) ? mine : null;
}

/** " It was made on Tuesday, Dec 1, 2026 at 3:42 PM.", so nobody takes back a change they can't place (API-1.176). */
export function madeSaid(held: Body): string {
  const made = new Date(textIn(held, "made"));
  if (Number.isNaN(made.getTime())) {
    return " Shoresh can't tell when that change was made.";
  }
  const day = made.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric"
  });
  const time = made.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit"
  });
  // A plain space before PM, whatever the computer writes.
  return ` It was made on ${day} at ${time.replace(/\s/g, " ")}.`;
}
