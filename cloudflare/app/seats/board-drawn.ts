/**
 * Draws what stands under the seats screen's bar (screens/seats/shown.ts) in the place today's page leaves
 * for it (build.ts, CUT). Its styles, the padlock, a camper's panel and the empty state are today's still.
 */
import { createElement } from "lwc";
import AskedFor from "c/askedFor";
import EmptyState from "c/emptyState";
import Lock from "c/lock";
import type {
  BoardShown,
  CellShown,
  GroupShown,
  PlaceShown,
  Shown
} from "../../../screens/seats/shown.ts";
import type { Held, Part } from "../../page/redraw.ts";
import {
  couldNotRead,
  keyed,
  part,
  saysWaiting,
  UNSEEN,
  waitingBlocks
} from "./part.ts";

/** What a press on the board does. */
export interface Presses {
  readonly again: () => void;
  readonly cell: (key: string) => void;
  readonly name: (camperId: string) => void;
  /** `isBack`: closed by a key, so the cursor goes back to the name. */
  readonly closed: (camperId: string, isBack: boolean) => void;
  readonly unlock: (seatId: string) => void;
}
/** What can be done now, and the camper whose panel is open. */
export interface Now {
  readonly isReading: boolean;
  /** The seats are being read, and nothing of them is here yet. */
  readonly isWaiting: boolean;
  /** They couldn't be. */
  readonly isLost: boolean;
  /** Try Again was pressed here, and the cursor is on the board's place. */
  readonly holdsCursor: boolean;
  /** How many rows it will have. */
  readonly rows: number;
  /** What is said while they come, in the camp's words. */
  readonly waiting: string;
  readonly canUnlock: boolean;
  readonly isBusy: boolean;
  readonly asked: { readonly camperId: string; readonly is: object } | null;
}

const notice = (
  { seatId, words, unlock }: BoardShown["stray"][number],
  { canUnlock, isBusy }: Now,
  presses: Presses
): Part =>
  keyed(
    seatId,
    part(
      "p",
      "notice",
      [
        part("span", "", [words]),
        canUnlock
          ? {
              ...part("button", "scheduler-item", ["Unlock"], {
                type: "button",
                "aria-label": unlock,
                "data-seat": seatId,
                disabled: isBusy ? "" : null
              }),
              on: {
                click: () => {
                  presses.unlock(seatId);
                }
              }
            }
          : null
      ],
      { "data-id": "stray" }
    )
  );

function cell({ key, spoken, seats }: CellShown, presses: Presses): Part {
  const looks =
    seats === null
      ? "seat-cell seat-cell_off"
      : seats.isDropped
        ? "seat-cell seat-cell_dropped"
        : "seat-cell";
  const button: Part = {
    ...part(
      "button",
      looks,
      [
        ...(seats === null
          ? [part("span", "", ["Not offered"])]
          : [
              part("span", "", [
                part("b", "scheduler-num", [seats.count]),
                seats.of === ""
                  ? null
                  : part("span", seats.isDropped ? "of" : "of scheduler-num", [
                      ` ${seats.of}`
                    ])
              ]),
              part(
                "span",
                "dots",
                seats.dots.map((isOn) =>
                  part("span", isOn ? "dot dot_on" : "dot")
                ),
                UNSEEN
              )
            ])
      ],
      {
        type: "button",
        "aria-label": spoken,
        "aria-haspopup": "dialog",
        "data-cell": key,
        disabled: seats === null ? "" : null
      }
    ),
    on: {
      click: () => {
        presses.cell(key);
      }
    }
  };
  return keyed(key, part("td", "", [button], { "data-cell": key }));
}

const timeHead = (key: string, holds: readonly Held[]): Part =>
  keyed(key, part("th", "time-head", holds, { scope: "col" }));

type Rows = BoardShown["rows"];

const byOffering = (
  { times, electives }: Extract<Rows, { by: "offering" }>,
  presses: Presses
): Part =>
  part(
    "table",
    "offer-table",
    [
      part("thead", "", [
        part("tr", "", [
          part("td", "corner"),
          ...times.map(({ key, label, groups }) =>
            timeHead(key, [
              label,
              groups === "" ? null : part("span", "time-groups", [groups])
            ])
          )
        ])
      ]),
      part(
        "tbody",
        "",
        electives.map(({ id, name, subs, cells }) =>
          keyed(
            id,
            part(
              "tr",
              "",
              [
                part(
                  "th",
                  "offer-head",
                  [
                    part("span", "offer-name", [name]),
                    ...subs.map((sub) => part("span", "offer-sub", [sub]))
                  ],
                  { scope: "row" }
                ),
                ...cells.map((one) => cell(one, presses))
              ],
              { "data-offering": id }
            )
          )
        )
      )
    ],
    { "data-id": "by-offering" }
  );

const place = ({ key, noSeat, elective, rank, isLocked }: PlaceShown): Part =>
  keyed(
    key,
    noSeat === null
      ? part("td", "camper-cell", [
          part("span", "", [elective]),
          part("span", "rank", [rank]),
          isLocked
            ? part("span", "cell-lock", [
                {
                  is: () => createElement("c-lock", { is: Lock }),
                  has: { label: "Locked" }
                }
              ])
            : null
        ])
      : part("td", "camper-cell camper-cell_empty", [
          part("span", "empty-slot", [
            part("span", "slds-assistive-text", [noSeat.spoken])
          ])
        ])
  );

const camper = (
  { id, name, cells }: GroupShown["campers"][number],
  { asked }: Now,
  presses: Presses
): Part => {
  const panel = asked?.camperId === id ? asked.is : null;
  return keyed(
    id,
    part("tr", "camper-row", [
      part(
        "th",
        "camper-name",
        [
          {
            ...part("button", "name-button", [name], {
              type: "button",
              "aria-expanded": String(panel !== null),
              "aria-haspopup": "dialog",
              "data-camper": id,
              "data-asks": id
            }),
            on: {
              click: () => {
                presses.name(id);
              }
            }
          },
          panel === null
            ? null
            : {
                is: () => createElement("c-asked-for", { is: AskedFor }),
                attributes: { "data-id": "asked", "data-camper": id },
                has: { name, asked: panel },
                on: {
                  close: (event) => {
                    const { detail } = event as CustomEvent<{ back: boolean }>;
                    presses.closed(id, detail.back);
                  }
                }
              }
        ],
        { scope: "row", tabindex: "-1", "data-camper-row": id }
      ),
      ...cells.map(place)
    ])
  );
};

const group = (
  { key, name, count, spoken, isNone, campers }: GroupShown,
  columns: number,
  now: Now,
  presses: Presses
): Part =>
  keyed(
    key,
    part(
      "tbody",
      "",
      [
        part("tr", "", [
          part(
            "th",
            "section-head",
            [
              part("span", "slds-assistive-text", [spoken]),
              part("span", "", [name], UNSEEN),
              part(
                "span",
                "section-count scheduler-num",
                [String(count)],
                UNSEEN
              )
            ],
            {
              scope: "rowgroup",
              colspan: String(columns),
              tabindex: "-1",
              "data-id": isNone ? "no-bunk" : `group-${key}`
            }
          )
        ]),
        ...campers.map((one) => camper(one, now, presses))
      ],
      { "data-section": key }
    )
  );

const byCamper = (
  { times, groups }: Extract<Rows, { by: "camper" }>,
  now: Now,
  presses: Presses
): Part =>
  part(
    "table",
    "camper-table",
    [
      part("thead", "", [
        part("tr", "", [
          part("th", "camper-head", ["Camper"], { scope: "col" }),
          ...times.map(({ key, label }) => timeHead(key, [label]))
        ])
      ]),
      ...groups.map((one) => group(one, times.length + 1, now, presses))
    ],
    { "data-id": "by-camper" }
  );

/** Everything under the bar. `isByCamper`: so it scrolls with nothing in it as with the campers. */
export function boardParts(
  shown: Shown | null,
  isByCamper: boolean,
  now: Now,
  presses: Presses
): readonly Part[] {
  const holds = (): readonly Held[] => {
    if (now.isWaiting) {
      return [
        keyed("waiting", waitingBlocks("seats-waiting_board", 3 * now.rows))
      ];
    }
    if (now.isLost) {
      return [couldNotRead(presses.again)];
    }
    if (shown === null) {
      return [];
    }
    if (shown.is === "words") {
      return [
        {
          is: () => createElement("c-empty-state", { is: EmptyState }),
          key: shown.why,
          attributes: { "data-id": shown.why },
          has: { title: shown.words }
        }
      ];
    }
    const { stray, rows } = shown;
    return [
      ...stray.map((one) => notice(one, now, presses)),
      keyed(
        rows.by,
        rows.by === "offering"
          ? byOffering(rows, presses)
          : byCamper(rows, now, presses)
      )
    ];
  };
  return [
    part(
      "div",
      isByCamper ? "work work_campers" : "work",
      [...holds(), saysWaiting(now.isWaiting ? now.waiting : "")],
      {
        "aria-busy": String(now.isReading),
        "data-id": "work",
        // The cursor comes here when Try Again goes, and stays when the board is there.
        ...((now.isLost || now.holdsCursor) && { tabindex: "-1" })
      }
    )
  ];
}
