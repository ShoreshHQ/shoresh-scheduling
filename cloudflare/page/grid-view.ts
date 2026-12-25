/**
 * One day's grid, drawn as today's screens draw one that can't be edited
 * (force-app/main/default/lwc/scheduleGrid), with their class names and so their styles.
 */
import type {
  CellKind,
  ShownCell,
  ShownColumn,
  ShownDay
} from "../../screens/week/grid.ts";
import { drawing, make, unseen } from "./dom.ts";

const LOOKS: Readonly<Record<CellKind, string>> = {
  activity: "cell_activity",
  setTime: "cell_set-time",
  elective: "cell_event",
  event: "cell_event",
  notSetUp: "cell_not-set-up",
  open: "cell_open",
  away: "cell_away",
  lockedEmpty: "cell_locked-empty"
};

const padlock = (name: string): SVGElement =>
  drawing(
    name,
    "M3.75 5.25h4.5a1.5 1.5 0 0 1 1.5 1.5v2.5a1.5 1.5 0 0 1-1.5 1.5h-4.5a1.5 1.5 0 0 1-1.5-1.5v-2.5a1.5 1.5 0 0 1 1.5-1.5Z",
    "M4 5.25V3.75a2 2 0 0 1 4 0v1.5"
  );
const flag = (): SVGElement =>
  drawing("flag", "M3 10.5V1.75", "M3 2h6l-1.5 2.25L9 6.5H3");
const setMark = (): SVGElement =>
  drawing(
    "flag",
    "M6 11V6.5",
    "M6 6.5 2.5 2.5",
    "M6 6.5l3.5-4",
    "M2.5 5V2.5H5",
    "M7 2.5h2.5V5"
  );

function contents(cell: ShownCell): (Node | null)[] {
  const { kind, locked, note, removed, text } = cell;
  const quiet = kind === "open" || kind === "away" || kind === "lockedEmpty";
  const name = make(
    "span",
    { class: removed ? "cell-name cell-name_gone" : "cell-name" },
    text
  );
  const marked = (mark: SVGElement): HTMLElement =>
    make("span", { class: "event-name" }, mark, name);
  const words = quiet
    ? unseen(text)
    : kind === "event"
      ? marked(flag())
      : kind === "elective"
        ? marked(setMark())
        : name;
  return [
    locked
      ? make(
          "span",
          {
            class: "cell-lock",
            attributes: { title: kind === "lockedEmpty" ? text : "Locked" }
          },
          padlock("lock cell-padlock"),
          // "Locked empty" is said once, as the cell's own words.
          kind === "lockedEmpty" ? null : unseen("Locked ")
        )
      : null,
    kind === "setTime" && !locked
      ? make("span", { class: "set-lock" }, padlock("lock"))
      : null,
    words,
    note === null ? null : unseen(` ${note}`)
  ];
}

function drawCell(cell: ShownCell, slim: boolean): HTMLElement {
  const { column, columns, kind, locked, row, rows, title } = cell;
  const [lock = null, ...rest] = contents(cell);
  return make(
    "div",
    {
      class: [
        "cell",
        LOOKS[kind],
        locked && "cell_locked",
        slim && "cell_slim",
        columns > 1 && "cell_wide"
      ]
        .filter(Boolean)
        .join(" "),
      attributes: {
        role: "cell",
        title,
        "aria-colindex": String(column + 2),
        "aria-rowspan": String(rows),
        "aria-colspan": columns > 1 ? String(columns) : null,
        "data-activity": cell.activity
      },
      style: {
        "grid-row": `${String(row + 1)} / span ${String(rows)}`,
        "grid-column": `${String(column + 2)} / span ${String(columns)}`
      }
    },
    // A cell of several columns keeps its words in one piece, which can stay in view (page.css).
    make(
      "div",
      { class: "cell-inner" },
      ...(columns > 1
        ? [lock, make("span", { class: "cell-words" }, ...rest)]
        : [lock, ...rest])
    )
  );
}

function heading(
  { label, removed, twin }: ShownColumn,
  g: number
): HTMLElement {
  const gone = removed ? " head-name_gone" : "";
  return make(
    "div",
    {
      class: "head",
      attributes: { role: "columnheader", "aria-colindex": String(g + 2) }
    },
    twin === null
      ? make(
          "span",
          { class: `head-name${gone}`, attributes: { title: label } },
          label
        )
      : make(
          "span",
          {
            class: `head-name head-name_two${gone}`,
            attributes: { title: label, "aria-hidden": "true" }
          },
          make("span", { class: "head-line" }, twin.name),
          make("span", { class: "head-line" }, twin.division)
        ),
    twin === null ? null : unseen(label),
    removed ? unseen(" (removed)") : null
  );
}

/** Only the marks on this grid that don't say themselves. */
function legend(day: ShownDay): HTMLElement | null {
  const has = (test: (cell: ShownCell) => boolean): boolean =>
    day.cells.some(test);
  const entries = [
    has(({ kind }) => kind === "away") && ["away", "not at camp"],
    has(({ kind }) => kind === "notSetUp") && ["not-set-up", "not set up yet"],
    (has(({ removed }) => removed) ||
      [...day.columns, ...day.rows].some(({ removed }) => removed)) && [
      "gone",
      "removed"
    ]
  ].filter((entry) => entry !== false);
  return entries.length === 0
    ? null
    : make(
        "p",
        { class: "legend" },
        ...entries.map(([mark = "", words = ""]) =>
          make(
            "span",
            { class: "legend-entry" },
            make("span", {
              class: `legend-mark legend-mark_${mark}`,
              attributes: { "aria-hidden": "true" }
            }),
            words
          )
        )
      );
}

/** The same activity elsewhere in the day is outlined while the pointer is on one. */
function outlineSame(grid: HTMLElement): void {
  const cells = [...grid.querySelectorAll<HTMLElement>(".cell")];
  const outline = (on: Element | null): void => {
    const activity = on?.getAttribute("data-activity") ?? null;
    cells.forEach((cell) => {
      cell.classList.toggle(
        "cell_same",
        activity !== null &&
          cell !== on &&
          cell.getAttribute("data-activity") === activity
      );
    });
  };
  grid.addEventListener("pointerover", ({ target }) => {
    outline(target instanceof Element ? target.closest(".cell") : null);
  });
  grid.addEventListener("pointerleave", () => {
    outline(null);
  });
}

export function drawDay(day: ShownDay): HTMLElement {
  const columns = `var(--scheduler-head-w) repeat(${String(day.columns.length)}, minmax(0, 1fr))`;
  const label = `${day.name.long}, ${day.name.date}`;
  const table = make(
    "div",
    {
      class: "frame",
      attributes: {
        role: "table",
        "aria-label": label,
        "aria-rowcount": String(day.rows.length + 1),
        "aria-colcount": String(day.columns.length + 1)
      },
      style: {
        "min-width": `calc(var(--scheduler-head-w) + ${String(day.columns.length)} * (88px + var(--scheduler-space-cell-gap)))`
      }
    },
    make(
      "div",
      {
        class: "grid grid_header",
        attributes: { role: "rowgroup" },
        style: { "grid-template-columns": columns }
      },
      make(
        "div",
        { class: "row", attributes: { role: "row", "aria-rowindex": "1" } },
        make(
          "div",
          {
            class: "head corner",
            attributes: { role: "columnheader", "aria-colindex": "1" }
          },
          unseen("Time")
        ),
        ...day.columns.map(heading)
      )
    ),
    make(
      "div",
      {
        class: "grid grid_body",
        attributes: { role: "rowgroup" },
        style: {
          "grid-template-columns": columns,
          "grid-template-rows": day.rows
            .map(({ slim }) =>
              slim
                ? "var(--scheduler-short-h)"
                : "minmax(var(--scheduler-tile-h), auto)"
            )
            .join(" ")
        }
      },
      ...day.rows.map((row, r) =>
        make(
          "div",
          {
            class: "row",
            attributes: { role: "row", "aria-rowindex": String(r + 2) }
          },
          make(
            "div",
            {
              class: row.removed ? "row-head row-head_gone" : "row-head",
              attributes: { role: "rowheader", "aria-colindex": "1" },
              style: { "grid-row": String(r + 1), "grid-column": "1" }
            },
            make(
              "span",
              { class: "block-time", attributes: { "aria-hidden": "true" } },
              row.time
            ),
            unseen(row.said)
          ),
          ...day.cells
            .filter((cell) => cell.row === r)
            .map((cell) => drawCell(cell, row.slim))
        )
      )
    )
  );
  outlineSame(table);
  // Reachable by keyboard, so the arrows can scroll to groups past the edge.
  return make(
    "div",
    {
      class: "frame-scroll",
      attributes: { role: "region", tabindex: "0", "aria-label": label }
    },
    table,
    legend(day)
  );
}
