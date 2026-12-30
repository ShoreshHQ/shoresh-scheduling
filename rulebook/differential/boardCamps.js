/**
 * Seeded random synthetic elective runs, whole, as the seats screen is given them: choiceCamps.js's times,
 * choices and linked choices, with the camp around them. For `cloudflare/test/seat-boards.test.ts`, which
 * holds the online page's typed board (`screens/seats/`) to today's.
 *
 * What is added: bunks in divisions or in none, some of one name; campers in a bunk or in none, some of
 * one name, and names of every kind; seats where they belong, elsewhere, in something closed, not offered
 * then or gone, twice at one time, locked or by hand; electives with a limit, without, or not chosen yet;
 * what was dropped (a list, as the online door gives it); a final run's kept names; the camp's own words; and days by name or by number.
 */
import { runOfSeed } from "./choiceCamps";
import { Draw } from "./draw";

const NAMES = [
  "Ari Brookfield",
  "ari brookfield ",
  "Bea O'Stone",
  "חיים",
  "Zoë 🌲",
  "<b>Kit</b>",
  "constructor",
  'Lu "Lulu" Fern',
  "Élan",
  "|",
  "=1+1"
];
const BUNKS = ["Cedar", "Cedar", "Willow", "Oak 1", "<i>Fir</i>", "toString"];
// Said apart from the draws above, so what each seed made before is what it still makes: some of these names
// a spreadsheet would take for a formula (the files guard them).
const FORMULA_BUNKS = ["=Pine", "+Elm", "-Ash", "@Birch"];
const FORMULA_WORDS = [
  ["Camper", "=Kid", "+Kids"],
  ["Activity", "@Act", "-Acts"]
];
const WORDS = [
  ["Group", "Edah", "Edot"],
  ["Seats", "Makom", "Mekomot"],
  ["TimeBlock", "Hour", "Hours"],
  ["LinkedChoice", "Kesher", "Ksharim"],
  ["Division", "Unit", "Units"],
  ["Elective", "Chug", "Chugim"],
  ["Week", "Shavua", "Shavuot"]
];

export function runViewOfSeed(seed) {
  const { saved, offerings: offered } = runOfSeed(seed);
  const r = new Draw(seed + 0x20000000);
  const divisions = [...new Set(saved.times.map((time) => time.divisionId))];
  const groupsDrawn = divisions.flatMap((divisionId, d) =>
    Array.from({ length: 1 + r.below(3) }, (_, i) => ({
      id: `g${d}-${i}`,
      name: r.pick(BUNKS),
      divisionId,
      divisionName:
        divisionId && r.chance(0.9) ? `Division ${divisionId}` : null
    }))
  );
  const f = new Draw(seed + 0x50000000);
  const groups = groupsDrawn.map((group) => ({
    ...group,
    name: f.chance(0.15) ? f.pick(FORMULA_BUNKS) : group.name,
    divisionName:
      group.divisionName && f.chance(0.15)
        ? `=${group.divisionName}`
        : group.divisionName
  }));
  const isFinal = r.chance(0.2);
  const closed = isFinal || r.chance(0.8) ? [] : [r.pick(["o1", "o2", "o4"])];
  const times = saved.times.map(({ id, ...time }) => ({
    key: id,
    day: time.day,
    blockId: time.blockId,
    blockName: time.blockName,
    startTime: time.startTime,
    blockOrder: 0,
    divisionId: time.divisionId,
    divisionOrder: divisions.indexOf(time.divisionId),
    groupIds: groups
      .filter((one) => one.divisionId === time.divisionId)
      .map((one) => one.id),
    offeringIds: r.chance(0.06)
      ? []
      : offered
          .filter((one) => one.timeId === id)
          .map((one) => one.offeringId)
          .filter((one) => !closed.includes(one))
  }));
  const confirmed = new Set(saved.offerings.map((one) => one.id));
  const offerings = ["a1", "a2", "a3", "a4"].map((activityId, i) => ({
    id: `o${i + 1}`,
    activityId,
    name: r.pick([`Activity ${i + 1}`, "Archery", 'Arts "&" Crafts']),
    seats: r.pick([null, 0, 1, 1, 2, 3, 41]),
    noLimit: r.chance(0.2),
    minimum: r.pick([null, null, 1, 2, 3]),
    proposed: !confirmed.has(`o${i + 1}`)
  }));
  const campers = saved.campers.map(({ id, choices }) => ({
    id,
    name: r.pick(NAMES),
    camperNumber: null,
    comment: r.chance(0.1) ? "A comment" : null,
    groupId: r.chance(0.2) ? null : r.pick(groups).id,
    // As the door writes them: always text.
    choices: choices || "[]"
  }));

  const seats = [];
  const slots = [
    ...new Map(times.map((t) => [`${t.day}|${t.blockId}`, t])).values()
  ];
  campers.forEach(({ id, groupId }) =>
    slots.forEach(({ day, blockId }) => {
      const here = times.filter(
        (one) => one.day === day && one.blockId === blockId
      );
      const own = groupId
        ? here.find((one) => one.groupIds.includes(groupId))
        : here[0];
      const many = r.chance(0.15) ? 0 : r.chance(0.03) ? 2 : 1;
      for (let n = 0; n < many; n++) {
        const fits = own && own.offeringIds.length && r.chance(0.85);
        const locked = r.chance(0.25);
        const offeringId = fits
          ? r.pick(own.offeringIds)
          : r.pick(["o1", "o2", "o3", "o4", "o9", ...closed, ...closed]);
        const activity = offerings.find((one) => one.id === offeringId);
        seats.push({
          id: `s${seats.length + 1}`,
          camperId: r.chance(0.02) ? "left" : id,
          day,
          blockId: r.chance(0.02) ? "gone" : blockId,
          offeringId,
          linkedChoiceId: null,
          locked,
          byHand: locked && r.chance(0.5),
          activityName: isFinal && activity ? `${activity.name} then` : null,
          locationName: null,
          groupName: isFinal ? r.pick(BUNKS) : null
        });
      }
    })
  );
  const dropped = times.flatMap(({ key }) =>
    r.chance(0.3)
      ? [{ t: key, a: r.pick(["a1", "a2", "a3", "a4"]), h: r.below(4), m: 4 }]
      : []
  );
  const words = (
    r.chance(0.5)
      ? []
      : WORDS.filter(() => r.chance(0.6)).map(([term, singular, plural]) => ({
          term,
          singular,
          plural,
          isCustom: true
        }))
  ).concat(
    f.chance(0.2)
      ? FORMULA_WORDS.filter(() => f.chance(0.6)).map(
          ([term, singular, plural]) => ({
            term,
            singular,
            plural,
            isCustom: true
          })
        )
      : []
  );
  const numbered = saved.times.find((time) => time.dayNumber);
  return {
    words,
    naming: numbered ? { numbered: true, firstDay: 1 + r.below(7) } : null,
    view: {
      run: {
        id: "r1",
        name: "Chugim · Week 1",
        status: isFinal ? "Final" : "Committed",
        finalizedAt: isFinal ? "2027-07-01T12:00:00.000Z" : null,
        finalizedBy: null
      },
      revision: 1,
      setName: "Chugim",
      sourceFile: null,
      assigned: true,
      scheduleChanged: r.chance(0.2),
      times,
      closedOfferingIds: closed,
      offerings,
      linkedChoices: saved.linkedChoices,
      groups,
      campers,
      seats,
      dropped,
      unreadable: [],
      save: null
    }
  };
}
