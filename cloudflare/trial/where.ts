/**
 * Where the open trial's records are, and which week it opens: a made-up camp, from a file beside
 * the page, kept in this tab. Built in place of `page/where.ts` (build/trial.ts), so the page that
 * reaches a real camp's records has none of this, and this has none of that.
 *
 * Which camp, and which week of it, is on the page it opens from (`<html data-camp data-season
 * data-program data-week>`, build/trial.ts), so each camp has an address of its own and a reload
 * stays where the person was.
 */
import type { Opening } from "../page/where.ts";
import { recordsInThisBrowser } from "../../screens/records/in-browser.ts";
import { campWeek, type CampWeek } from "../../screens/records/records.ts";
import { readAs } from "../../screens/records/shape.ts";

/** The camps' pages are one folder in: the page's files are above them. */
const FILES = "../";

async function fetched(file: string): Promise<CampWeek> {
  const reply = await fetch(new URL(file, location.href), {
    credentials: "omit",
    referrerPolicy: "no-referrer"
  });
  if (!reply.ok) {
    throw new Error("the camp didn't come");
  }
  const read = readAs(campWeek, await reply.json());
  if ("failure" in read) {
    throw new Error("the camp isn't one");
  }
  return read.answer;
}

export function opening(): Opening {
  const { camp, season, program, week } = document.documentElement.dataset;
  let there: Promise<CampWeek> | undefined;
  const name = `shoresh-trial-${camp ?? ""}`;
  return {
    files: FILES,
    what: {
      what: "week",
      season: season ?? "",
      program: program ?? "",
      week: week ?? ""
    },
    records: recordsInThisBrowser(
      () => {
        there ??= fetched(`${FILES}camps/${camp ?? ""}.json`).catch(
          (error: unknown) => {
            // Asked for again at the next read, not held to this failure.
            there = undefined;
            throw error;
          }
        );
        return there;
      },
      {
        // Throws where a browser keeps nothing (a private window, a setting): the records go on.
        read: () => sessionStorage.getItem(name),
        write: (text) => {
          sessionStorage.setItem(name, text);
        }
      }
    )
  };
}
