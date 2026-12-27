// The numbers both engines keep, read from both sources. A recorded week shows one is wrong only if
// some camp runs into it, and none recorded is big enough for the search's largest limits
// (weekSearch.js TOTAL_WORK and LOOK_LIMIT).
const fs = require("fs");
const path = require("path");

const LWC = "force-app/main/default/lwc";
const RUST = "core/engine/src";
const root = path.join(__dirname, "..", "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const number = (text) => Number(text.replace(/_/g, ""));

/** Every number a JavaScript file names at its top: its constants, and a frozen object's fields. */
function ofJs(file) {
  const text = read(`${LWC}/${file}`);
  const found = {};
  for (const [, name, n] of text.matchAll(
    /^(?:export )?const (\w+) = ([\d_.]+);/gm
  )) {
    found[name] = number(n);
  }
  for (const [, name, fields] of text.matchAll(
    /^(?:export )?const (\w+) = Object\.freeze\(\{([^}]*)\}\);/gm
  )) {
    for (const [, field, n] of fields.matchAll(/(\w+): ([\d_.]+)(?=,|\s)/g)) {
      found[`${name}.${field}`] = number(n);
    }
  }
  return found;
}

/** Every number a Rust file names. */
function ofRust(file) {
  const [text] = read(`${RUST}/${file}`).split("#[cfg(test)]\nmod ");
  return Object.fromEntries(
    [
      ...text.matchAll(
        /^ *(?:pub(?:\(\w+\))? )?const (\w+): [uif]\w+ = ([\d_.]+);/gm
      )
    ].map(([, name, n]) => [name, number(n)])
  );
}

// Each Rust file's numbers, each with the JavaScript file and name it is the same as.
const SAME = {
  "checks/lines.rs": { WALKS_NOTED: ["engine/checks.js", "WALKS_NOTED"] },
  "learned_screen/pattern_row.rs": {
    SUGGEST_AGAIN_ANSWERS: ["learned/view.js", "SUGGEST_AGAIN_ANSWERS"]
  },
  "notes.rs": {
    NOTES_VERSION: ["engine/notes.js", "NOTES_VERSION"],
    NOTES_MAX: ["engine/notes.js", "NOTES_MAX"]
  },
  "patterns/evaluate.rs": {
    BAR_INSTANCES: ["patterns/patterns.js", "LEARNING_BAR.instances"],
    BAR_IMPORTS: ["patterns/patterns.js", "LEARNING_BAR.imports"],
    BAR_EXPLICIT: ["patterns/patterns.js", "LEARNING_BAR.explicit"]
  },
  "patterns/names.rs": {
    MIN_STEM: ["patterns/patterns.js", "MIN_STEM"],
    MIN_NAME: ["importEngine/names.js", "MIN_STEM"]
  },
  "patterns/wording.rs": {
    SHOWN: ["patterns/patterns.js", "LEARNING_BAR.instances"]
  },
  "progress.rs": {
    ROUNDS: ["engine/week.js", "SHARE.rounds"],
    REPAIR: ["engine/week.js", "SHARE.repair"],
    MIN_REPAIR: ["engine/week.js", "SHARE.minRepair"],
    FILL_REPAIR: ["engine/week.js", "SHARE.fillRepair"],
    NEVER_BLANK: ["engine/week.js", "SHARE.neverBlank"],
    SEARCH: ["engine/week.js", "SHARE.search"]
  },
  "read.rs": { LAST_OPTION: ["engine/engine.js", "LAST_OPTION"] },
  "seats/one_time.rs": {
    UNRANKED_COST: ["electiveEngine/electiveEngine.js", "UNRANKED_COST"]
  },
  "week_across/chain.rs": {
    PAUSE_EVERY: ["engine/weekAcross.js", "PAUSE_EVERY"]
  },
  "week_across/mod.rs": {
    PLACEMENTS: ["engine/weekAcross.js", "CHAIN_STEPS"],
    PAIR_WORK: ["engine/weekAcross.js", "PAIR_WORK"],
    PASS_WORK: ["engine/weekAcross.js", "PASS_WORK"]
  },
  "week_options/fillable.rs": {
    MAX_CONTESTED: ["engine/weekOptions.js", "MAX_CONTESTED"]
  },
  "week_repair/chain.rs": {
    CHAIN_BUDGET: ["engine/weekRepair.js", "MIN_REPAIR_BUDGET"]
  },
  "week_repair/minimums.rs": {
    DEPTH: ["engine/weekRepair.js", "MIN_REPAIR_DEPTH"],
    SPAN_LIFT_WORK: ["engine/weekRepair.js", "SPAN_LIFT_WORK"]
  },
  "week_repair/move_in.rs": {
    DEPTH: ["engine/weekRepair.js", "FILL_REPAIR_DEPTH"]
  },
  "week_repair/reshuffle.rs": {
    DEPTH: ["engine/weekRepair.js", "REPAIR_DEPTH"],
    LIFTS_PER_CELL: ["engine/weekRepair.js", "REPAIR_LIFTS_PER_CELL"]
  },
  "week_run.rs": { RUN_WORK: ["engine/engine.js", "RUN_WORK"] },
  "week_search/days.rs": {
    REGION_WORK: ["engine/weekSearch.js", "REGION_WORK"],
    FIND_WORK: ["engine/weekSearch.js", "FIND_WORK"],
    DAY_WORK: ["engine/weekSearch.js", "DAY_WORK"],
    MINIMUM_WORK: ["engine/weekSearch.js", "MINIMUM_WORK"]
  },
  "week_search/mod.rs": {
    TOTAL_WORK: ["engine/weekSearch.js", "TOTAL_WORK"],
    LOOK_LIMIT: ["engine/weekSearch.js", "LOOK_LIMIT"]
  },
  "week_search/proofs.rs": {
    GROUP_DAY_WORK: ["engine/weekSearch.js", "GROUP_DAY_WORK"]
  },
  "week_search/solver.rs": {
    PAUSE_EVERY: ["engine/weekSearch.js", "PAUSE_EVERY"],
    POLISH_WORK: ["engine/weekSearch.js", "POLISH_WORK"]
  },
  "week_ties.rs": { MOST_TIMES: ["engine/weekTies.js", "MOST_TIMES"] }
};

// Numbers no JavaScript file names.
const RUST_ONLY = {
  "learned.rs": ["MAX_ANTECEDENT", "ANSWER_ROOM"], // Apex's (LearnedAnswers, SetupGuessValues)
  "order.rs": ["SHORT"], // which way a list is sorted; the order is the same either way
  "patterns/dates.rs": ["MAX_MS"], // JavaScript's own last date
  "week_search/flow.rs": ["SINK"] // a place in a list
};

const pairs = Object.entries(SAME).flatMap(([file, names]) =>
  Object.entries(names).map(([name, [js, jsName]]) => [file, name, js, jsName])
);

it.each(pairs)("%s %s is %s %s", (file, name, js, jsName) => {
  const theirs = ofJs(js)[jsName];
  expect(theirs).toEqual(expect.any(Number));
  expect(ofRust(file)[name]).toBe(theirs);
});

it("knows every number the Rust engine names", () => {
  const named = {};
  for (const file of fs.readdirSync(path.join(root, RUST), {
    recursive: true
  })) {
    if (
      /\.rs$/.test(file) &&
      !/reference|differential|_invariants/.test(file)
    ) {
      const names = Object.keys(ofRust(file));
      if (names.length) {
        named[file] = names.sort();
      }
    }
  }
  const known = { ...RUST_ONLY };
  for (const [file, names] of Object.entries(SAME)) {
    known[file] = Object.keys(names);
  }
  for (const names of Object.values(known)) {
    names.sort();
  }
  expect(named).toEqual(known);
});

it("pairs every number the JavaScript week engine names", () => {
  const paired = new Set(pairs.map(([, , js, name]) => `${js} ${name}`));
  const files = fs
    .readdirSync(path.join(root, LWC, "engine"))
    .filter((file) => file.endsWith(".js"));
  const all = files.flatMap((file) =>
    Object.keys(ofJs(`engine/${file}`)).map((name) => `engine/${file} ${name}`)
  );
  expect(all.filter((one) => !paired.has(one))).toEqual([]);
});
