/**
 * Draws Clear (screens/seats/clear.ts) in the bar and the body today's page leaves for it (build.ts, CUT).
 * Its styles and the narrow bar's menu are today's still.
 */
import { createElement } from "lwc";
import RailPicker from "c/railPicker";
import { gridMinWidth } from "c/scheduleViews";
import type { CellShown, ClearShown } from "../../../screens/seats/clear.ts";
import { glyph } from "../../page/dom.ts";
import type { Held, Part } from "../../page/redraw.ts";
import {
  couldNotRead,
  keyed,
  part,
  saysWaiting,
  UNSEEN,
  waitingBlocks
} from "./part.ts";

/** What a press on Clear does. */
export interface Presses {
  readonly again: () => void;
  readonly scope: (key: string) => void;
  readonly cancel: () => void;
  readonly clear: () => void;
}
const NO_UNDO = "Can't be undone";
const WHAT = "What to Clear";
const NO_UNDO_MARK = [
  "M5 6.5H10a3 3 0 0 1 0 6H7M7 4 4.5 6.5 7 9M2.5 2.5l11 11"
];
const TRASH = ["M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5"];

const drawing = (paths: readonly string[]): Part => ({
  is: () => glyph("scheduler-glyph", ...paths)
});
const button = (
  looks: string,
  holds: readonly Held[],
  attributes: Readonly<Record<string, string | null>>,
  click: () => void
): Part => ({
  ...part("button", looks, holds, { type: "button", ...attributes }),
  on: { click }
});

/** `isBusy`: it is being cleared. */
export const barParts = (
  { title, scopes, canClear }: ClearShown,
  isBusy: boolean,
  presses: Presses
): readonly Part[] => [
  part("div", "bar-part clear-lead", [
    part("h2", "clear-title", [title], {
      tabindex: "-1",
      "data-id": "clear-heading"
    })
  ]),
  part("div", "bar-part bar-views bar-gives", [
    part("span", "scheduler-rail-line", [], { role: "presentation" }),
    part(
      "div",
      "bar-group",
      scopes.map(({ key, label, isOn }) =>
        keyed(
          key,
          button(
            `scheduler-item view-button${isOn ? " scheduler-raised" : ""}`,
            [label],
            {
              "aria-pressed": String(isOn),
              "data-scope": key,
              "data-word": label,
              disabled: isBusy ? "" : null
            },
            () => {
              presses.scope(key);
            }
          )
        )
      ),
      { role: "group", "aria-label": WHAT }
    ),
    {
      is: () => createElement("c-rail-picker", { is: RailPicker }),
      attributes: { class: "bar-folded", "data-id": "clear-scope" },
      has: {
        label: WHAT,
        value: scopes.find(({ isOn }) => isOn)?.key ?? null,
        options: scopes.map(({ key, name }) => ({ value: key, label: name })),
        disabled: isBusy
      },
      on: {
        change: (event) => {
          presses.scope((event as CustomEvent<{ value: string }>).detail.value);
        }
      }
    }
  ]),
  part("div", "bar-messages"),
  part("div", "bar-part clear-out", [
    part(
      "span",
      "no-undo",
      [drawing(NO_UNDO_MARK), part("span", "", [NO_UNDO])],
      { "data-id": "no-undo" }
    ),
    button(
      "scheduler-item scheduler-raised",
      ["Cancel"],
      { "data-id": "clear-cancel" },
      presses.cancel
    ),
    button(
      "scheduler-item scheduler-item_danger",
      [drawing(TRASH), part("span", "", ["Clear"])],
      {
        "aria-describedby": "clear-why",
        "data-id": "clear-go",
        disabled: isBusy || !canClear ? "" : null
      },
      presses.clear
    )
  ])
];

const label = (name: string): Part =>
  part(
    "div",
    "clear-label",
    [part("span", "clear-word", [name], { title: name })],
    { role: "rowheader" }
  );
const count = (n: string): Part => part("span", "clear-count", [n], UNSEEN);
const spoken = (words: string): Part =>
  part("span", "slds-assistive-text", [words]);

const cell = ({ key, isGoing, says }: CellShown): Part =>
  keyed(
    key,
    part(
      "div",
      says === null
        ? "clear-cell clear-cell_empty"
        : isGoing
          ? "clear-cell clear-cell_going"
          : "clear-cell",
      says === null
        ? []
        : [
            spoken(says.spoken),
            count(says.count),
            says.stay === null
              ? null
              : part("span", "", [`${says.stay} stay`], {
                  ...UNSEEN,
                  "data-id": "clear-stay"
                })
          ],
      { role: "cell", "data-going": String(isGoing) }
    )
  );

/** The schedule grid's own columns and rows: the labels', then one a week, all of one width. */
function gridStyle(weeks: number, goes: number, stays: number): string {
  const row = "minmax(var(--scheduler-tile-h), auto)";
  const heights = [
    "var(--scheduler-control-h)",
    ...Array.from({ length: goes }, () => row),
    ...(goes > 0 && stays > 0 ? ["auto"] : []),
    ...Array.from({ length: stays }, () => row)
  ];
  return [
    `grid-template-columns: minmax(var(--scheduler-head-w), max-content) repeat(${String(weeks)}, minmax(0, 1fr))`,
    `grid-template-rows: ${heights.join(" ")}`,
    `min-width: calc(${gridMinWidth(weeks)} + 2 * var(--scheduler-space-pad) + 6px)`
  ].join("; ");
}

function tablePart(
  title: string,
  { weeks, goes, stays }: NonNullable<ClearShown["table"]>
): Part {
  const across = Math.max(weeks.length, 1);
  const table: Part = {
    ...part(
      "div",
      "clear-grid",
      [
        part(
          "div",
          "clear-row",
          [
            part("div", "clear-corner", [spoken("What")], {
              role: "columnheader"
            }),
            ...weeks.map(({ key, name }) =>
              keyed(
                key,
                part(
                  "div",
                  "clear-week",
                  [part("span", "clear-word", [name], { title: name })],
                  { role: "columnheader" }
                )
              )
            )
          ],
          { role: "row" }
        ),
        ...goes.map((row) =>
          keyed(
            row.key,
            part(
              "div",
              "clear-row",
              [label(row.label), ...row.cells.map(cell)],
              {
                role: "row",
                "data-row": row.key
              }
            )
          )
        ),
        goes.length > 0 && stays.length > 0
          ? keyed(
              "line",
              part("div", "scheduler-hairline clear-line", [], {
                role: "presentation"
              })
            )
          : null,
        ...stays.map((stay) =>
          keyed(
            stay.key,
            part(
              "div",
              "clear-row",
              [
                label(stay.label),
                part(
                  "div",
                  "clear-cell clear-cell_across",
                  [spoken(stay.spoken), count(stay.count)],
                  { role: "cell", "aria-colspan": String(across) }
                )
              ],
              { role: "row", "data-stay": stay.key }
            )
          )
        )
      ],
      { role: "table", "aria-label": title, "data-id": "clear-table" }
    ),
    // Not as an attribute, which the page's safety rules refuse.
    has: { style: gridStyle(across, goes.length, stays.length) }
  };
  return part("div", "clear-scroll", [table], {
    role: "region",
    tabindex: "0",
    "aria-label": title,
    "data-id": "clear-scroll"
  });
}

export function bodyParts(
  { title, scopes, problem, why, table }: ClearShown,
  presses: Presses,
  { waiting, isLost }: { readonly waiting: string; readonly isLost: boolean }
): readonly Part[] {
  const what = scopes.find(({ isOn }) => isOn)?.what ?? "";
  const message = (
    words: string,
    attributes: Readonly<Record<string, string>>
  ): Part => part("div", "message", [part("span", "", [words])], attributes);
  return [
    // What a narrow bar has no room for; the title and the warning are read out from the bar.
    part(
      "div",
      "clear-below",
      [
        part("span", "clear-below-title", [title], UNSEEN),
        what === ""
          ? null
          : part("span", "", [what], { "data-id": "clear-what" }),
        part("span", "", [NO_UNDO], UNSEEN)
      ],
      { "data-id": "clear-below" }
    ),
    ...(problem !== null
      ? [
          keyed(
            "problem",
            message(problem, { role: "alert", "data-id": "clear-error" })
          )
        ]
      : why !== null
        ? [
            keyed(
              "why",
              message(why, { id: "clear-why", "data-id": "clear-why" })
            )
          ]
        : []),
    ...(table !== null
      ? [keyed("table", tablePart(title, table))]
      : isLost
        ? [couldNotRead(presses.again)]
        : [keyed("waiting", waitingBlocks("seats-waiting_grid", 24))]),
    saysWaiting(table === null && !isLost ? waiting : "")
  ];
}
