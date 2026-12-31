/** An activity's details panel, saved: its rules, who can do it, when it runs, and who leads it. */
import { FIELD } from "c/schema";
import { WEEKDAYS } from "../../../../screens/setup/weekdays.ts";
import type { Sent } from "../shared/calls.ts";
import type { CampInTab } from "../shared/camp.ts";
import { refusalFromServer, refuseTheRest } from "../shared/errors.ts";
import { changesIn, named, type Row } from "../shared/fields.ts";
import {
  changing,
  idsIn,
  notFound,
  sameIds,
  whoIn,
  type Now,
  type Whole
} from "../shared/setup-edit.ts";
import { changedByOthers, type Saved } from "./setup-saves.ts";

const saveFirst = (): ReturnType<typeof refusalFromServer> =>
  refusalFromServer("Save the new row in the table first.");
const wasntSaved = (what: string): ReturnType<typeof refusalFromServer> =>
  refusalFromServer(
    `${what} wasn't saved: reload the page and change it again.`
  );

function activityIn(
  { now }: Now,
  id: string
): Whole & Now["now"]["activities"][number] {
  const row = now.activities.find((one) => one.id === id);
  if (row === undefined) {
    throw notFound();
  }
  return row;
}

/** Each rule the panel saves, and what it is called there. */
const RULES = {
  SameDivisionOnly: "together",
  EarlyWeekCount: "Early in the week",
  EarlyWeekByDay: "Early in the week",
  Notes: "Notes"
};

/** ActivityDetails.save */
export async function saveActivityDetails(
  camp: CampInTab,
  sent: Sent
): Promise<Saved> {
  refuseTheRest(sent, ["rules", "whoCanDoIt", "ticket"]);
  const rules = (sent["rules"] ?? {}) as Row;
  const id = rules["Id"];
  if (typeof id !== "string") {
    throw saveFirst();
  }
  const ticket = (sent["ticket"] ?? {}) as Row;
  const seen = (ticket["seen"] ?? {}) as Row;
  const seenWho = ticket["seenWho"];
  const isWhoSeen = Array.isArray(seenWho);
  const who = Array.isArray(sent["whoCanDoIt"])
    ? idsIn(sent["whoCanDoIt"])
    : null;
  // An empty list from a screen that never showed who can do it says nothing of them.
  const wanted = who?.length === 0 && !isWhoSeen ? null : who;
  const { answer } = await changing<Saved>(camp, { of: id }, (at) => {
    const { now, words, edit } = at;
    const row = activityIn(at, id);
    const changes: Record<string, unknown> = {};
    for (const [rule, called] of Object.entries(RULES)) {
      const api = named(FIELD, "Activity", rule);
      if (Object.hasOwn(rules, api)) {
        if (!Object.hasOwn(seen, api)) {
          throw wasntSaved(
            called === "together" ? `${words.p("Group")} together` : called
          );
        }
        changes[api] = rules[api];
      }
    }
    if (wanted !== null && !isWhoSeen) {
      throw wasntSaved("Who can do it");
    }
    const can =
      wanted === null
        ? null
        : whoIn(now, wanted, () =>
            refusalFromServer(
              `Who can do it can only name ${words.pIn("Division")} and ${words.pIn("Group")}.`
            )
          );
    const theirs = changedByOthers(
      now,
      { term: "Activity", row },
      changes,
      seen,
      {
        seen: seenWho,
        wanted
      }
    );
    if (theirs !== null) {
      return theirs;
    }
    edit.put("change", "Activity", {
      ...row,
      ...changesIn("Activity", changes, row)
    });
    if (can !== null) {
      edit.replace(
        "ActivityEligibility",
        now.eligibilities.filter(({ activity }) => activity === id),
        can.map((one) => ({ activity: id, ...one }))
      );
    }
    return { id, changed: [] };
  });
  return answer;
}

/** ActivityOffTimes.save: each box is `<time block>|Monday`, one the activity doesn't run in. */
export async function saveWhenItRuns(
  camp: CampInTab,
  sent: Sent
): Promise<Saved> {
  refuseTheRest(sent, ["activityId", "offTimes", "seen"]);
  const { activityId: id, seen } = sent;
  if (typeof id !== "string") {
    throw saveFirst();
  }
  if (!Array.isArray(seen)) {
    throw wasntSaved("When it runs");
  }
  const boxes = idsIn(sent["offTimes"]);
  const { answer } = await changing<Saved>(camp, { of: id }, (at) => {
    const { now, edit } = at;
    const wanted = boxes.map((box) => {
      const cut = box.indexOf("|");
      const timeBlock = box.slice(0, cut);
      const day = WEEKDAYS.find((one) => one === box.slice(cut + 1));
      if (
        day === undefined ||
        !now.timeBlocks.some((block) => block.id === timeBlock)
      ) {
        throw refusalFromServer(
          "When it runs can only name days and time blocks of this season."
        );
      }
      return { activity: id, day, timeBlock };
    });
    activityIn(at, id);
    const there = now.offTimes.filter(({ activity }) => activity === id);
    const theirs = there.map(({ timeBlock, day }) => `${timeBlock}|${day}`);
    if (!sameIds(idsIn(seen), theirs) && !sameIds(boxes, theirs)) {
      return { id: null, changed: [], theirOffTimes: theirs };
    }
    edit.replace("ActivityOffTime", there, wanted);
    return { id, changed: [] };
  });
  return answer;
}

/** ActivityLeaders.save */
export async function saveWhoLeadsIt(
  camp: CampInTab,
  sent: Sent
): Promise<Saved> {
  refuseTheRest(sent, ["activityId", "leaders", "seen"]);
  const { activityId: id, seen } = sent;
  if (typeof id !== "string") {
    throw saveFirst();
  }
  if (!Array.isArray(seen)) {
    throw wasntSaved("Who leads it");
  }
  const staff = idsIn(sent["leaders"]);
  const { answer } = await changing<Saved>(camp, { of: id }, (at) => {
    const { now, words, edit } = at;
    if (!staff.every((one) => now.staffMembers.some(({ id }) => id === one))) {
      throw refusalFromServer(
        `Who leads it can only name this ${words.sIn("Season")}'s ${words.pIn("StaffMember")}.`
      );
    }
    activityIn(at, id);
    const there = now.leaders.filter(({ activity }) => activity === id);
    const theirs = there.map(({ staffMember }) => staffMember);
    if (!sameIds(idsIn(seen), theirs) && !sameIds(staff, theirs)) {
      return { id: null, changed: [], theirLeaders: theirs };
    }
    edit.replace(
      "ActivityLeader",
      there,
      staff.map((staffMember) => ({ activity: id, staffMember }))
    );
    return { id, changed: [] };
  });
  return answer;
}
