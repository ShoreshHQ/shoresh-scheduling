/**
 * What a change by hand did to the week's checks, in one line (today's weekEditor.js whyNews): the
 * first line about a cell that it brought, or else the first it took away, and how many more.
 */
import type { Checks } from "./checks.ts";
import { ByHand } from "./by-hand.ts";
import type { Week } from "./week.ts";

/** The lines about cells: what is Open and why, and what needs a look. */
function linesOf(checks: Checks | null, kind: "open" | "look"): string[] {
  const section = checks?.sections.find((one) => one.kind === kind);
  return section?.lines.map(({ words }) => words) ?? [];
}

export function newsOf(
  before: Checks | null,
  after: Checks | null,
  week: Week
): string | null {
  if (before === null || after === null) {
    return null;
  }
  const byHand = new ByHand(week);
  const cells = week.opened.schedule.days.flatMap((day, d) =>
    day.groups.flatMap((_, g) =>
      day.blocks.map((_block, b) => {
        const at = { d, g, b };
        const { first, slot } = byHand.placementAt(at);
        return {
          name: byHand.cellName(at),
          isPlaced: slot !== "" && first === b
        };
      })
    )
  );
  const cellOf = (line: string): (typeof cells)[number] | undefined =>
    cells.find(
      ({ name }) =>
        line.startsWith(`${name}: `) || line.startsWith(`${name} · `)
    );
  const now = [...linesOf(after, "open"), ...linesOf(after, "look")];
  const was = [...linesOf(before, "open"), ...linesOf(before, "look")];
  const and = (line: string, more: number): string =>
    more === 0 ? line : `${line}, and ${String(more)} more`;
  const [brought, ...more] = now.filter(
    (line) => !was.includes(line) && cellOf(line) !== undefined
  );
  if (brought !== undefined) {
    return and(brought, more.length);
  }
  // A line gone with its placement, or because its Open cell was filled, is no news. A cell can have
  // two: one about the cell ("…: Over its limit"), one about what is in it ("… · Swim: Twice…").
  const aboutOf = (line: string): string | undefined => {
    const cell = cellOf(line);
    const isOfCell = cell !== undefined && line.startsWith(`${cell.name}: `);
    return cell && `${cell.name}${isOfCell ? "" : " · "}`;
  };
  const stillSaid = new Set(linesOf(after, "look").map(aboutOf));
  const [gone, ...others] = linesOf(before, "look").flatMap((line) => {
    const cell = cellOf(line);
    return cell?.isPlaced === true && !stillSaid.has(aboutOf(line))
      ? [line.slice(0, line.indexOf(": ", cell.name.length))]
      : [];
  });
  return gone === undefined ? null : and(`${gone}: fine now`, others.length);
}
