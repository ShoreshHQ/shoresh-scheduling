/** "Same location?": keeps one, and moves everything at the others to it (Apex LocationMerge). */
import { FIELD } from "c/schema";
import type { Sent } from "../shared/calls.ts";
import type { CampInTab } from "../shared/camp.ts";
import {
  changedFromServer,
  refusalFromServer,
  refuseTheRest
} from "../shared/errors.ts";
import { asRecord, comparable, named, type Row } from "../shared/fields.ts";
import { cantSave, changing } from "../shared/setup-edit.ts";
import { setupWordsOf, type Words } from "../shared/words.ts";

/** What the question showed of each. */
const SHOWN = ["Name", "LocationType", "GroupsThatFit"] as const;
const cantMerge = (words: Words): ReturnType<typeof refusalFromServer> =>
  refusalFromServer(
    `That merge could not be completed — someone may have changed these ${words.pIn("Location")}. Try again.`
  );
const nameKey = (name: string): string =>
  name.replace(/\s+/gu, " ").trim().toLowerCase();

export async function mergeLocations(
  camp: CampInTab,
  sent: Sent
): Promise<null> {
  refuseTheRest(sent, ["keepId", "groupsThatFit", "seen"]);
  const { keepId, groupsThatFit } = sent;
  const seen = new Map(
    (Array.isArray(sent["seen"]) ? (sent["seen"] as Row[]) : []).map((one) => [
      one["Id"],
      one
    ])
  );
  if (!seen.has(keepId)) {
    throw cantSave();
  }
  if (seen.size < 2) {
    throw refusalFromServer("These screens can't merge that.");
  }
  const gone = cantMerge(setupWordsOf(await camp.campWords()));
  await changing(
    camp,
    { of: keepId, gone, named: "" },
    ({ now, words, edit }) => {
      const places = now.locations.filter(({ id }) => seen.has(id));
      const changed = places.filter((place) => {
        const theirs = asRecord("Location", place);
        const was = seen.get(place.id) ?? {};
        return SHOWN.some((field) => {
          const api =
            field === "Name" ? field : named(FIELD, "Location", field);
          return (
            comparable("Location", api, was[api]) !==
            comparable("Location", api, theirs[api])
          );
        });
      });
      if (changed.length > 0) {
        throw changedFromServer(
          `Changed by someone else since you opened it: ${changed.map(({ name }) => `"${name}"`).join(", ")}. These ${words.pIn("Location")} show as they are now.`
        );
      }
      const keep = places.find(({ id }) => id === keepId);
      if (
        keep === undefined ||
        places.length !== seen.size ||
        places.some(({ name }) => nameKey(name) !== nameKey(keep.name))
      ) {
        throw cantMerge(words);
      }
      const others = new Set(places.map(({ id }) => id));
      others.delete(keep.id);
      const atOthers = <T extends { readonly location: string | null }>(
        rows: readonly T[]
      ): T[] => rows.filter(({ location }) => others.has(location ?? ""));
      const moved = { location: keep.id };
      for (const row of atOthers(now.activities)) {
        edit.put("change", "Activity", { ...row, ...moved });
      }
      for (const row of atOthers(now.fixedActivities)) {
        edit.put("change", "FixedActivity", { ...row, ...moved });
      }
      for (const row of atOthers(now.recurringActivities)) {
        edit.put("change", "RecurringActivity", { ...row, ...moved });
      }
      for (const row of atOthers(now.specialEvents)) {
        edit.put("change", "SpecialEvent", { ...row, ...moved });
      }
      // Closed in a week when any of them was; one mark says so.
      const closed = new Set(
        now.weekExceptions
          .filter(({ location }) => location === keep.id)
          .map(({ week }) => week)
      );
      for (const mark of atOthers(now.weekExceptions)) {
        if (closed.has(mark.week)) {
          edit.delete("WeekException", mark.id);
        } else {
          closed.add(mark.week);
          edit.put("change", "WeekException", { ...mark, ...moved });
        }
      }
      edit.put("change", "Location", {
        ...keep,
        groupsThatFit: groupsThatFit ?? null
      });
      // How many fit is the director's pick now, even the number guessed (MEMO-8.2).
      edit.pick(keep.id, "fits");
      for (const id of others) {
        edit.delete("Location", id);
      }
    }
  );
  return null;
}
