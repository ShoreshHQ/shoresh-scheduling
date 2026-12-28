/**
 * Draws the rosters on paper (screens/seats/rosters.ts) in the place today's page leaves for them
 * (build.ts, CUT): a page an offering, its elective times side by side, the names with their bunks. Seen
 * on paper only; its looks are `paper.css`, which says the same as `lwc/rosterPrint/rosterPrint.css`.
 */
import type { Part } from "../../page/redraw.ts";
import type { Paper } from "../../../screens/seats/rosters.ts";
import { keyed, part } from "./part.ts";

export const paperParts = ({ header, pages }: Paper): readonly Part[] => [
  part(
    "div",
    "herecomesthe-print seats-paper",
    pages.map((page) =>
      keyed(
        page.key,
        part(
          "section",
          "paper-roster-page",
          [
            part("header", "paper-head", [
              part("h2", "paper-title", [page.title]),
              part("p", "paper-sub", [header])
            ]),
            part(
              "div",
              "paper-times",
              page.columns.map((column) =>
                keyed(
                  column.key,
                  part("div", "paper-time", [
                    part("h3", "paper-time-head", [
                      part("span", "paper-time-name", [column.label]),
                      part("span", "paper-time-count", [column.count])
                    ]),
                    part(
                      "ul",
                      "paper-names",
                      column.people.map((person) =>
                        keyed(
                          person.key,
                          part("li", "paper-name", [
                            part("span", "", [person.name]),
                            part("span", "paper-bunk", [person.bunk])
                          ])
                        )
                      )
                    )
                  ])
                )
              )
            ),
            part("p", "paper-foot", [page.foot])
          ],
          { "data-page": page.key }
        )
      )
    )
  )
];
