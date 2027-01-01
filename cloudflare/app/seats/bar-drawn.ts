/**
 * Draws the bar of Elective Seats (screens/seats/bar.ts) in the two places today's page leaves for it
 * (build.ts, CUT): its views, Build and Edit between where it is and what it says; and its one main button.
 * The menus are the ones every screen has (c/railPop, c/railSub), made here and given their rows.
 */
import { createElement } from "lwc";
import RailPicker from "c/railPicker";
import RailPop from "c/railPop";
import RailSub from "c/railSub";
import type {
  Bar,
  BuildMenu,
  By,
  MainButton,
  MainMenu,
  PlacedList,
  Press,
  WhySection
} from "../../../screens/seats/bar.ts";
import type { Held, Part } from "../../page/redraw.ts";
import { keyed, part, UNSEEN } from "./part.ts";

/**
 * A menu's rows are put in by code, which a page's shadow of its own making (synthetic) never slots: they stay
 * beside the menu, open or not. In the browser's own shadow they go in its slot, as the page's template does.
 */
class NativePop extends RailPop {
  static shadowSupportMode = "native";
}
class NativeSub extends RailSub {
  static shadowSupportMode = "native";
}

/** What a press does: today's page. */
export interface Presses {
  readonly view: (by: By) => void;
  /** A row of Build with its own words ("bring-in", "assign-again", "clear"). */
  readonly build: (value: string) => void;
  /** Someone in a list opens their time. */
  readonly placed: (camperId: string, opens: string) => void;
  readonly why: (key: string) => void;
  readonly takeBack: (which: "undo" | "redo") => void;
  readonly assign: () => void;
  /** A row of the main button's menu: Finalize, a file, Print, a version. */
  readonly main: (value: string) => void;
}

const yes = (is: boolean): string | null => (is ? "" : null);
const line = (): Part =>
  part("span", "scheduler-rail-line", [], { role: "presentation" });
const heard = (event: Event): string =>
  (event as CustomEvent<{ value: string }>).detail.value;

/** A menu of the bar. */
const pop = (
  has: Readonly<Record<string, unknown>>,
  attributes: Readonly<Record<string, string | null>>,
  holds: readonly Held[],
  select: ((value: string) => void) | null
): Part => ({
  is: () => createElement("c-rail-pop", { is: NativePop }),
  attributes,
  has,
  holds,
  ...(select === null
    ? {}
    : {
        on: {
          select: (event: Event) => {
            select(heard(event));
          }
        }
      })
});
/** Rows under a row of a menu. */
const sub = (
  has: Readonly<Record<string, unknown>>,
  id: string,
  holds: readonly Held[]
): Part => ({
  is: () => createElement("c-rail-sub", { is: NativeSub }),
  attributes: { "data-pop-rows": "", "data-rail-sub": "", "data-id": id },
  has,
  holds
});
const row = (
  looks: string,
  holds: readonly Held[],
  attributes: Readonly<Record<string, string | null>>,
  click: (() => void) | null = null
): Part => ({
  ...part(
    "button",
    `scheduler-pop-row${looks === "" ? "" : ` ${looks}`}`,
    holds,
    {
      type: "button",
      role: "menuitem",
      ...attributes
    }
  ),
  ...(click === null ? {} : { on: { click } })
});
/** A row that says its choice when the menu hears it. */
const choice = (text: string, value: string, id: string): Part =>
  row("", [text], { "data-value": value, "data-id": id });
const head = (text: string, attributes: Record<string, string> = {}): Part =>
  part("div", "scheduler-pop-row scheduler-pop-head", [text], attributes);

/** Its views, shown but not yet to be pressed while what they would show is read. */
export type Views = NonNullable<Bar["views"]> & { readonly isHeld?: boolean };

const views = (
  { keys, chosen, isHeld = false }: Views,
  presses: Presses
): Part =>
  part("div", "bar-part bar-views", [
    line(),
    part(
      "div",
      "bar-group",
      keys.map(({ key, label, isOn }) =>
        keyed(key, {
          ...part(
            "button",
            `scheduler-item view-button${isOn ? " scheduler-raised" : ""}`,
            [label],
            {
              type: "button",
              "aria-pressed": String(isOn),
              "data-view": key,
              "data-word": label,
              ...(isHeld && { disabled: "" })
            }
          ),
          on: {
            click: () => {
              presses.view(key);
            }
          }
        })
      ),
      { role: "group", "aria-label": "View" }
    ),
    {
      is: () => createElement("c-rail-picker", { is: RailPicker }),
      // Held, it is another element: what a part no longer has would stay on the same one.
      ...(isHeld && { key: "held" }),
      attributes: { class: "bar-folded", "data-id": "view-picker" },
      has: {
        label: "View",
        value: chosen,
        options: keys.map(({ key, label }) => ({
          value: key,
          label: label.replace("By ", "")
        })),
        steady: true,
        ...(isHeld && { disabled: true })
      },
      on: {
        change: (event) => {
          presses.view(heard(event) as By);
        }
      }
    }
  ]);

const placedList = (
  { key, head: name, rows }: PlacedList,
  presses: Presses
): Part =>
  keyed(
    key,
    part(
      "div",
      "problem-section",
      [
        head(name, { role: "none" }),
        ...rows.map(({ camperId, opens, name: who, apart }) =>
          keyed(
            camperId,
            row(
              "",
              [
                part("span", "", [who]),
                apart === undefined ? null : part("span", "aside", [apart])
              ],
              {
                "data-pop-row": "",
                "data-camper": camperId,
                "data-opens": opens
              },
              () => {
                if (opens !== null) {
                  presses.placed(camperId, opens);
                }
              }
            )
          )
        )
      ],
      { role: "group", "aria-label": name, "data-list": key }
    )
  );
const whySection = (
  { key, head: name, rows }: WhySection,
  presses: Presses
): Part =>
  keyed(
    key,
    part(
      "div",
      "problem-section",
      [
        head(name),
        ...rows.map(({ key: id, text, aside }) =>
          keyed(
            id,
            row(
              "problem-row",
              [
                part("span", "", [text]),
                part("span", "aside scheduler-num", [aside])
              ],
              { "data-pop-row": "", "data-key": id },
              () => {
                presses.why(id);
              }
            )
          )
        )
      ],
      { "data-section": key }
    )
  );

const build = (menu: BuildMenu, presses: Presses): Part =>
  part("div", "bar-part", [
    line(),
    keyed(
      "build",
      pop(
        {
          label: menu.label,
          alternativeText: menu.name,
          menu: true,
          disabled: menu.isHeld
        },
        { "data-id": "build-menu" },
        [
          menu.placed === null
            ? null
            : menu.placed.lists.length > 0
              ? keyed(
                  "placed",
                  sub(
                    { label: menu.placed.words },
                    "placed",
                    menu.placed.lists.map((list) => placedList(list, presses))
                  )
                )
              : keyed(
                  "all-placed",
                  head(menu.placed.words ?? "", {
                    role: "none",
                    "data-id": "all-placed"
                  })
                ),
          menu.why.length === 0
            ? null
            : keyed(
                "why",
                sub(
                  { label: "Why" },
                  "why",
                  menu.why.map((section) => whySection(section, presses))
                )
              ),
          menu.bringIn === null
            ? null
            : keyed("bring-in", choice(menu.bringIn, "bring-in", "bring-in")),
          menu.hasAssignAgain
            ? keyed(
                "assign-again",
                choice("Assign Again", "assign-again", "assign-again")
              )
            : null,
          menu.hasClear
            ? keyed("clear", choice("Clear…", "clear", "clear-open"))
            : null
        ],
        presses.build
      )
    )
  ]);

const takeBack = (
  which: "undo" | "redo",
  word: string,
  { isDisabled, title, keys }: Press,
  presses: Presses
): Part =>
  keyed(
    which,
    row(
      "",
      [
        part("span", "", [word]),
        part("span", "scheduler-pop-end", [keys.hint], UNSEEN)
      ],
      {
        title,
        "aria-label": title,
        "aria-keyshortcuts": keys.shortcuts,
        disabled: yes(isDisabled),
        "data-id": which
      },
      () => {
        presses.takeBack(which);
      }
    )
  );

/** Everything between where it is and what it says. */
export const middleParts = (
  { views: how, build: menu, edit }: Bar,
  presses: Presses
): readonly Part[] =>
  [
    part("span", "", [], { hidden: "" }),
    how === null ? null : keyed("views", views(how, presses)),
    menu === null ? null : keyed("build-part", build(menu, presses)),
    edit === null
      ? null
      : keyed(
          "edit",
          part("div", "bar-part", [
            line(),
            pop(
              { label: "Edit", menu: true },
              { "data-id": "edit-menu" },
              [
                takeBack("undo", "Undo", edit.undo, presses),
                takeBack("redo", "Redo", edit.redo, presses)
              ],
              null
            )
          ])
        ),
    part("span", "", [], { hidden: "" })
  ].filter((one): one is Part => one !== null);

const menuOf = (menu: MainMenu, presses: Presses): Part =>
  keyed(
    "menu",
    pop(
      {
        label: menu.label,
        mark: menu.mark,
        alternativeText: menu.name,
        primary: true,
        menu: true,
        align: "right",
        disabled: menu.isHeld
      },
      { "data-id": "primary" },
      [
        menu.note === null
          ? null
          : keyed(
              "state-note",
              part("div", "scheduler-pop-head", [menu.note], {
                role: "none",
                "data-id": "state-note"
              })
            ),
        menu.finalize === null
          ? null
          : keyed("finalize", choice(menu.finalize, "finalize", "finalize")),
        menu.newVersion === null
          ? null
          : keyed("new-version", choice(menu.newVersion, "new", "new-version")),
        menu.downloads === null
          ? null
          : keyed("print", choice("Print Rosters", "print", "download-print")),
        menu.downloads === null
          ? null
          : keyed(
              "download",
              sub(
                { label: "Download" },
                "download",
                menu.downloads.map(({ value, label, aside, dataId, name }) =>
                  keyed(
                    value,
                    row(
                      "download-row",
                      [
                        part("span", "", [label]),
                        aside === "" ? null : part("span", "aside", [aside])
                      ],
                      {
                        "data-pop-row": "",
                        "data-value": value,
                        "data-id": dataId,
                        "aria-label": name
                      }
                    )
                  )
                )
              )
            ),
        keyed(
          "versions",
          sub(
            { label: "Versions" },
            "versions",
            menu.versions.map(({ key, isChosen, label, aside }) =>
              keyed(
                key,
                row(
                  "run-row",
                  [
                    part("span", "", [label]),
                    part("span", "aside scheduler-num", [aside])
                  ],
                  {
                    role: "menuitemradio",
                    "aria-checked": String(isChosen),
                    "data-pop-row": "",
                    "data-value": key
                  }
                )
              )
            )
          )
        )
      ],
      presses.main
    )
  );

/** The main button, in the room its widest word needs. */
export const mainParts = (
  { room, does }: MainButton,
  presses: Presses
): readonly Part[] => [
  part("span", "primary-room", [
    ...room.map(({ word, more }) =>
      keyed(
        word,
        part(
          "span",
          "scheduler-item scheduler-item_primary scheduler-steady-room",
          [
            part("span", "", [
              word,
              part("span", "assigns-what", more === undefined ? [] : [more])
            ])
          ],
          UNSEEN
        )
      )
    ),
    does === null
      ? null
      : does.is === "menu"
        ? menuOf(does, presses)
        : keyed("assign", {
            ...part(
              "button",
              "scheduler-item scheduler-item_primary",
              does.more === null
                ? [does.label]
                : ["Assign", part("span", "assigns-what", [does.more])],
              {
                type: "button",
                disabled: yes(does.isHeld),
                "data-id": "primary"
              }
            ),
            on: { click: presses.assign }
          })
  ])
];
