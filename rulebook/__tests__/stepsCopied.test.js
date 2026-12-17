// Each step's state is the build as it stood at that step, not as it ended (rulebook/js/steps.js
// copies it when reported): no group is in a usage list unless `assigned` has it there already.
import { stepsOf } from "../js/steps";

const fs = require("fs");
const path = require("path");

const WEEK = path.join(__dirname, "..", "cases", "week");
const camps = ["across.json", "rules.json"].flatMap((f) =>
  JSON.parse(fs.readFileSync(path.join(WEEK, f), "utf8"))
    .cases.slice(0, 15)
    .map((c) => [c.id, c.camp])
);

it.each(camps)(
  "%s: usage lists hold only what is assigned at each step",
  (id, camp) => {
    const strays = [];
    for (const { step, build, state } of stepsOf(camp)) {
      if (!state.assigned) {
        continue;
      }
      const assigned = new Map(state.assigned);
      const at = `${id} build ${build} step ${step}`;
      for (const [key, users] of state.activityUsers) {
        const [act, d, b] = key.split("|");
        for (const u of users) {
          if (assigned.get(`${u.groupId}|${d}|${b}`) !== act) {
            strays.push(`${at}: activityUsers ${key} has ${u.groupId}`);
          }
        }
      }
      for (const [key, list] of state.placeUsage) {
        const [, d, b] = key.split("|");
        for (const o of list) {
          if (o.actId && assigned.get(`${o.groupId}|${d}|${b}`) !== o.actId) {
            strays.push(`${at}: placeUsage ${key} has ${o.groupId}`);
          }
        }
      }
    }
    expect(strays).toEqual([]);
  }
);
