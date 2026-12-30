import type { Reply } from "../core/core.ts";

/** The status a web door gives each kind of reply (core-shape.md, section 2). */
export function statusOf(kind: Reply["kind"]): number {
  switch (kind) {
    case "answer":
      return 200;
    case "refused":
      return 400;
    case "changedSince":
      return 409;
  }
}
