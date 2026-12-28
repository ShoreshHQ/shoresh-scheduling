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
          "roster-page",
          [
            part("header", "head", [
              part("h2", "title", [page.title]),
              part("p", "sub", [header])
            ]),
            part(
              "div",
              "times",
              page.columns.map((column) =>
                keyed(
                  column.key,
                  part("div", "time", [
                    part("h3", "time-head", [
                      part("span", "time-name", [column.label]),
                      part("span", "time-count", [column.count])
                    ]),
                    part(
                      "ul",
                      "names",
                      column.people.map((person) =>
                        keyed(
                          person.key,
                          part("li", "name", [
                            part("span", "", [person.name]),
                            part("span", "bunk", [person.bunk])
                          ])
                        )
                      )
                    )
                  ])
                )
              )
            ),
            part("p", "foot", [page.foot])
          ],
          { "data-page": page.key }
        )
      )
    )
  )
];
