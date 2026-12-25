/** Deleting a row of setup: what to ask first, or why it can't be yet, and the delete (Apex SetupDelete). */
import { setupKind } from "c/setupKinds";
import type { Sent } from "./calls.ts";
import type { CampInTab } from "./camp.ts";
import { refusalFromServer, refuseTheRest } from "./errors.ts";
import type { Term } from "./fields.ts";
import type { Built, Here } from "./here.ts";
import { changing, found, type Whole } from "./setup-edit.ts";
import { whyInUse } from "./setup-in-use.ts";
import { fullSetup, type FullSetup } from "./setup-rows.ts";
import { isNamedIn } from "./setup-placed.ts";
import { setupWordsOf, type Words } from "./words.ts";

interface Preview {
  readonly refusal: string | null;
  readonly label: string;
  readonly confirmLabel: string;
  readonly message: string;
  readonly lines: readonly string[];
  readonly archivable: boolean;
}

function toDelete(now: FullSetup, id: unknown): { term: Term; row: Whole } {
  const there = found(now, id);
  if (there === null) {
    throw refusalFromServer("That is no longer there. Reload the page.");
  }
  if (there.term === "Season") {
    throw refusalFromServer("This copy can't delete a season yet.");
  }
  if (setupKind(there.term) === undefined) {
    throw refusalFromServer("These screens can't delete that.");
  }
  return there;
}

const counted = (words: Words, count: number, term: string): string =>
  `${String(count)} ${count === 1 ? words.sIn(term) : words.pIn(term)}`;

/** Its name, with what it is part of when another of the season has the same one. */
function shown(now: FullSetup, term: Term, row: Whole): string {
  const name = String(row["name"]);
  const isRepeated = (rows: readonly { readonly name: string }[]): boolean =>
    rows.filter((one) => one.name === name).length > 1;
  const parent =
    term === "Group" && isRepeated(now.groups)
      ? now.divisions.find(({ id }) => id === row["division"])
      : term === "Division" &&
          isRepeated(now.divisions.filter((one) => !one.noDivision))
        ? now.programs.find(({ id }) => id === row["program"])
        : undefined;
  return parent === undefined ? name : `${name} (${parent.name})`;
}

export const andList = (parts: readonly string[]): string =>
  parts.length < 2
    ? parts.join("")
    : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1) ?? ""}`;

function savedSchedules(words: Words, schedules: readonly Built[]): string {
  const count = (
    of: (one: Built) => boolean,
    one: string,
    many: string
  ): string[] => {
    const { length } = schedules.filter(of);
    return length === 0
      ? []
      : [length === 1 ? one : `${String(length)} ${many}`];
  };
  const isDraft =
    (origin: string) =>
    (one: Built): boolean =>
      one.status === "Draft" && one.origin === origin;
  const parts = [
    ...count(isDraft("Manual"), "its Manual Build", "Manual Builds"),
    ...count(
      isDraft("Generated"),
      "its Generated Schedule",
      "Generated Schedules"
    ),
    ...count(
      ({ status }) => status === "Version",
      `1 saved ${words.sIn("Version")}`,
      `saved ${words.pIn("Version")}`
    )
  ];
  return parts.length === 0 ? "" : ` That includes ${andList(parts)}.`;
}

/** What else goes, or stays without it. */
function inside(
  now: FullSetup,
  words: Words,
  term: Term,
  id: string,
  schedules: readonly Built[]
): string {
  if (term === "Division") {
    const { length } = now.groups.filter(({ division }) => division === id);
    return length === 0
      ? ""
      : `Its ${counted(words, length, "Group")} ${length === 1 ? "is" : "are"} deleted too.`;
  }
  if (term === "LocationType") {
    const { length } = now.locations.filter(
      ({ locationType }) => locationType === id
    );
    return length === 0
      ? ""
      : `Its ${counted(words, length, "Location")} ${length === 1 ? "stays" : "stay"}, with no ${words.sIn("LocationType")}.`;
  }
  if (term === "ElectiveSet") {
    return "Anything inside it is deleted too.";
  }
  return term === "Program" || term === "Week"
    ? `Anything inside it is deleted too.${savedSchedules(
        words,
        schedules.filter(({ program, week }) => [program, week].includes(id))
      )}`
    : "";
}

export async function deletePreview(
  { camp, schedules }: Here,
  sent: Sent
): Promise<Preview> {
  refuseTheRest(sent, ["recordId"]);
  const setup = await camp.setup();
  const now = fullSetup(setup, camp);
  const words = setupWordsOf(setup.campWords);
  const { term, row } = toDelete(now, sent["recordId"]);
  const refusal = whyInUse(now, words, term, row.id);
  const asked = (label: string, confirmLabel: string, happens: string) => ({
    refusal,
    label,
    confirmLabel,
    message: `${label} ${happens}`.trim(),
    lines: happens === "" ? [] : [happens],
    archivable: false
  });
  if (term === "Offering") {
    const activity =
      now.activities.find(({ id }) => id === row["activity"])?.name ?? "";
    const set =
      now.electiveSets.find(({ id }) => id === row["electiveSet"])?.name ?? "";
    const kept = `The ${words.sIn("Activity")} is kept.`;
    return {
      ...asked(`Take ${activity} off ${set}?`, `Take ${activity} off`, kept),
      message: `Take "${activity}" off "${set}"? ${kept}`
    };
  }
  const name = shown(now, term, row);
  const all = await schedules();
  const question = asked(
    `Delete ${name}?`,
    `Delete ${name}`,
    inside(now, words, term, row.id, all)
  );
  const isIn =
    term === "Group" || term === "Activity"
      ? all.filter(({ days }) => isNamedIn(days, row.id)).length
      : 0;
  if (isIn === 0) {
    return question;
  }
  const used = `${name} is in ${String(isIn)} ${isIn === 1 ? "schedule" : "schedules"}. Delete anyway?`;
  return { ...question, message: used, lines: [used] };
}

export async function deleteRecord(camp: CampInTab, sent: Sent): Promise<null> {
  refuseTheRest(sent, ["recordId"]);
  await changing(camp, ({ now, words, edit }) => {
    const { term, row } = toDelete(now, sent["recordId"]);
    const why = whyInUse(now, words, term, row.id);
    if (why !== null) {
      throw refusalFromServer(why);
    }
    edit.delete(term, row.id);
    if (term === "LocationType") {
      for (const place of now.locations.filter(
        ({ locationType }) => locationType === row.id
      )) {
        edit.put("change", "Location", { ...place, locationType: null });
      }
    }
  });
  return null;
}
