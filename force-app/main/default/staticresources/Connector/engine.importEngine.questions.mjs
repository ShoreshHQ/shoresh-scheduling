/*
 * The question cards, in the camp's words. Every card must be answered before saving (Greg,
 * 2026-10-16), and every card can be answered "Leave it out for now": that item is not added,
 * the summary lists it, and the next import asks again.
 *
 * Cards follow the desktop's review cards (src/components/reconciliation/reconciliationCards.jsx):
 * a bold question, a grey line saying what the file shows, and the answers. "hold" cards (which
 * kind something is, which program, files that disagree) come first, as the desktop's hold lane.
 */
import { article, capital } from "./engine.terms.terms.mjs";
import {
  numberedWeekday,
  spokenWeekday,
  weekDayText,
  weekdayNumbered
} from "./engine.dayNames.dayNames.mjs";
import { FIELD } from "./engine.schema.schema.mjs";
import {
  ELECTIVES,
  NOT_ELECTIVES,
  ONE_ACTIVITY,
  SEVERAL,
  electiveWord
} from "./engine.importEngine.electives.mjs";
import { shortDate } from "./engine.terms.terms.mjs";
import { LEAVE_OUT } from "./engine.importEngine.reading.mjs";
import { COLOUR_ADD, NO_DIVISION, blocksOf } from "./engine.importEngine.reading-constants.mjs";
import { AROUND as CLASH_AROUND, SPECIAL as CLASH_SPECIAL } from "./engine.importEngine.clashes.mjs";
import { AROUND, NO_PLACE, OTHER_DAYS } from "./engine.importEngine.refusedClashes.mjs";
import { WEEKDAYS, shortClock, weekOrder } from "./engine.importEngine.text.mjs";
import { compareText } from "./engine.importEngine.order.mjs";

function quoted(name) {
  return `“${name}”`;
}

/**
 * "Monday", "Monday and Wednesday", "Monday, Tuesday, and Friday", "Monday to Friday", "Sunday to
 * Thursday", "every day": in the order the week runs, five or six days in a row as a range.
 */
export function dayList(days) {
  const ordered = weekOrder(days);
  if (ordered.length === 7) {
    return "every day";
  }
  const first = WEEKDAYS.indexOf(ordered[0]);
  const inARow = ordered.every((d, i) => WEEKDAYS[(first + i) % 7] === d);
  if (ordered.length >= 5 && inARow) {
    return `${ordered[0]} to ${ordered[ordered.length - 1]}`;
  }
  if (ordered.length <= 2) {
    return ordered.join(" and ");
  }
  return `${ordered.slice(0, -1).join(", ")}, and ${ordered[ordered.length - 1]}`;
}

export function nameList(names, max = 4) {
  if (names.length <= max) {
    return names.length <= 2
      ? names.join(" and ")
      : `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
  }
  return `${names.slice(0, max).join(", ")}, and ${names.length - max} more`;
}

function times(block) {
  return block.start === null
    ? ""
    : `${shortClock(block.start)}–${shortClock(block.end)}`;
}

function blockSpan(timetable, index, length) {
  const first = timetable.blocks[index];
  const last = timetable.blocks[index + length - 1] || first;
  return length > 1 ? `${first.name} to ${last.name}` : first.name;
}

function leaveOut(label) {
  return {
    value: LEAVE_OUT,
    label: "Leave it out for now",
    description: label
  };
}

// ---------- preview: similar names ----------

const SIMILAR_WHY = {
  spelling: "They differ only in capitals, spacing, or punctuation.",
  ending: "Only the ending is different.",
  letter: "One letter is different."
};

function times1(n) {
  return n === 1 ? "once" : `${n} times`;
}

/**
 * What the pattern layer reads from a question (c/patterns, MEMO-3.3): its shape, and
 * for similar names which option "same" is: the camp's name, else the spelling the file uses
 * more (the first on a tie).
 */
function similarLearn(pair) {
  return {
    shape: pair.existing ? "camp" : "file",
    same: pair.existing || pair.bCount > pair.aCount ? "b" : "a"
  };
}

/** A kind question's shape: why it is asked, whether everyone has it, one block or more. */
function kindShape(f) {
  const length = f.patterns.length ? f.patterns[0].length : 1;
  return `${f.reason || "once"}|${f.fixedShaped ? "everyone" : "some"}|${length > 1 ? "long" : "one"}`;
}

const twoOrMore = (n) => (n === 2 ? "two" : "more");

function similarCard(pair, t, answer) {
  const term = t.sIn(
    { group: "Group", division: "Division" }[pair.kind] || "Activity"
  );
  const card = {
    id: pair.id,
    stage: "preview",
    lane: "standard",
    title: `Are ${quoted(pair.a)} and ${quoted(pair.b)} the same ${term}?`,
    subject: pair.existing ? pair.a : `${pair.a} and ${pair.b}`,
    detail:
      pair.reason === "renamed"
        ? `${quoted(pair.b)} was called ${quoted(pair.a)} before it was renamed.`
        : SIMILAR_WHY[pair.reason],
    learn: similarLearn(pair)
  };
  if (pair.existing) {
    return {
      ...card,
      subtitle: `${quoted(pair.b)} is already set up. ${quoted(pair.a)} is in the file ${times1(pair.aCount)}.`,
      options: [
        // MEMO-6.1: the file's two names answered "a" or "b" before the camp had either: both
        // mean the same now the camp has one, so a remembered answer still fills this question.
        {
          value: answer === "a" ? "a" : "b",
          label: `Same: use ${quoted(pair.b)}`
        },
        { value: "different", label: `Different: add ${quoted(pair.a)}` },
        leaveOut(`${quoted(pair.a)} is not added this time.`)
      ]
    };
  }
  return {
    ...card,
    subtitle: `In the file: ${quoted(pair.a)} ${times1(pair.aCount)}, ${quoted(pair.b)} ${times1(pair.bCount)}.`,
    options: [
      { value: "a", label: `Same: call it ${quoted(pair.a)}` },
      { value: "b", label: `Same: call it ${quoted(pair.b)}` },
      { value: "different", label: "Different: keep both" },
      leaveOut("Neither is added this time.")
    ]
  };
}

/**
 * INGEST-2.31: a card per asked pair, except the pairs of three spellings or more, which are one
 * card that names them all and asks which one to call them (coordinator's call 2026-11-27, Greg
 * can change).
 */
function pairCards(reading, t, answers) {
  const groups = reading.spellings || [];
  const grouped = new Set(groups.flatMap((g) => g.pairs.map((p) => p.id)));
  return [
    ...reading.pairs
      .filter((pair) => !grouped.has(pair.id))
      .map((pair) => similarCard(pair, t, answers[pair.id])),
    ...groups.map((g) => spellingCard(g, t))
  ];
}

function spellingCard(group, t) {
  const term = t.sIn(
    { group: "Group", division: "Division" }[group.kind] || "Activity"
  );
  // Most used first, then by name.
  const names = [...group.names].sort(
    (a, b) => group.counts[b] - group.counts[a] || compareText(a, b)
  );
  return {
    id: group.id,
    stage: "preview",
    lane: "standard",
    title: `Are these the same ${term}?`,
    subject: names.join(", "),
    subtitle: `In the file: ${names.map((n) => `${quoted(n)} ${times1(group.counts[n])}`).join(", ")}.`,
    detail:
      new Set(group.pairs.map((p) => p.reason)).size === 1
        ? SIMILAR_WHY[group.pairs[0].reason]
        : "They are written almost the same.",
    options: [
      ...names.map((n) => ({
        value: n,
        label: `Same: call them all ${quoted(n)}`
      })),
      { value: "different", label: "Different: keep them all" },
      leaveOut("None of them is added this time.")
    ]
  };
}

// ---------- review ----------

function crossCard(d) {
  const week = d.week ? ` (${d.week})` : "";
  return {
    id: d.id,
    stage: "review",
    lane: "hold",
    title: `The files disagree about ${d.group}, ${d.day}, ${d.block}${week}. Which is right?`,
    subject: `${d.group}, ${d.day}, ${d.block}${week}`,
    subtitle: d.versions
      .map((v) => `${quoted(v.text)} in ${v.files.join(", ")}`)
      .join("; "),
    options: [
      ...d.versions.map((v) => ({
        value: v.text,
        label: v.text,
        description: `As in ${v.files.join(", ")}`
      })),
      leaveOut("That cell is left out.")
    ]
  };
}

function patternWho(pattern, facts, t) {
  if (pattern.groups.length === facts.groups.length) {
    return `every ${t.sIn("Group")}`;
  }
  const divisions = [
    ...new Set(pattern.groups.map((g) => facts.divisionOf.get(g)))
  ];
  const whole = divisions.every((d) =>
    facts.groups
      .filter((g) => facts.divisionOf.get(g) === d)
      .every((g) => pattern.groups.includes(g))
  );
  return whole ? nameList(divisions) : nameList(pattern.groups);
}

function patternText(pattern, facts, timetable, t) {
  return `${patternWho(pattern, facts, t)} at ${blockSpan(timetable, pattern.block, pattern.length)} on ${dayList(pattern.days)}`;
}

function kindWhy(ask, t) {
  const f = ask.facts;
  const set = f.patterns.map((p) =>
    patternText(p, ask.timetableFacts, ask.timetable, t)
  );
  const strays = f.strays.reduce(
    (n, p) => n + p.groups.length * p.days.length,
    0
  );
  if (f.reason === "scattered") {
    // INGEST-3.14: a group's moved day is one of its set times, so no other time may be left in
    // the first week; another week may still have it elsewhere.
    if (strays > 0) {
      return `At a set time (${set.join("; ")}), and ${times1(strays)} at other times.`;
    }
    return f.elsewhereLater
      ? `At a set time (${set.join("; ")}), and at other times in another week.`
      : `At a set time (${set.join("; ")}).`;
  }
  if (f.reason === "nearFixed") {
    return `${set.join("; ")}, but not every day: some days it is empty or something else is there.`;
  }
  if (f.reason === "weeks") {
    return `At a set time in some weeks of the files but not in others.`;
  }
  return `${set.join("; ")}. Only one week shows it, so it may or may not be a set time.`;
}

function kindCard(ask, t) {
  const f = ask.facts;
  const options = [];
  if (f.fixedShaped) {
    options.push({
      value: "fixed",
      label: capital(article(t.sIn("FixedActivity"))),
      description: `Every ${t.sIn("Group")}, the same ${t.sIn("TimeBlock")}, every day. The other times are not set up.`
    });
  }
  options.push({
    value: "recurring",
    label: capital(article(t.sIn("RecurringActivity"))),
    description: `At the set time${f.patterns.length > 1 ? "s" : ""} above, every week.${f.strays.length > 0 || f.elsewhereLater ? " The other times are not set up." : ""}`
  });
  options.push({
    value: "activity",
    label: capital(article(t.sIn("Activity"))),
    description: `Placed in the schedule like the other ${t.pIn("Activity")}.`
  });
  options.push(leaveOut(`${quoted(ask.name)} is not added this time.`));
  return {
    id: ask.id,
    stage: "review",
    lane: "hold",
    title: `Is ${quoted(ask.name)} at a set time, or ${article(t.sIn("Activity"))}?`,
    subject: ask.name,
    subtitle: `${ask.several ? `${ask.program}: ` : ""}${kindWhy(ask, t)}`,
    options,
    // INGEST-5.14: an answer given while the programs were otherwise stays chosen.
    ...(ask.carried ? { preselected: ask.carried } : {}),
    learn: { shape: kindShape(f) }
  };
}

/** Shown on the preview as a choice beside the groups: which program they go to. */
function programCard(ask, t) {
  return {
    id: ask.id,
    stage: "preview",
    select: "program",
    lane: "standard",
    title: `${t.sFirst("Program")} for ${nameList(ask.groups)}`,
    subject: nameList(ask.groups),
    preselected: ask.preselected,
    options: [
      ...ask.options.map((name, i) => {
        const start = shortDate((ask.starts || [])[i]);
        return {
          value: name,
          label: start ? `${name} (starts ${start})` : name
        };
      }),
      { value: "new", label: `A new ${t.sIn("Program")}` },
      { value: LEAVE_OUT, label: `Leave these ${t.pIn("Group")} out for now` }
    ]
  };
}

// INGEST-2.33: no usual place, until the director picks one.
const NO_USUAL_PLACE = "none";

/**
 * INGEST-2.33: an item written at two places, one or more of which come in: which is its usual
 * one. An answer no longer among them (its place unticked) is none again.
 */
function usualPlaceCard(ask, t) {
  return {
    id: ask.id,
    stage: "review",
    lane: "standard",
    title: `Where is ${quoted(ask.name)} usually?`,
    subject: ask.name,
    ...(ask.program ? { subtitle: ask.program } : {}),
    preselected: NO_USUAL_PLACE,
    onlyItsOptions: true,
    options: [
      ...ask.options.map((name) => ({ value: name, label: name })),
      { value: NO_USUAL_PLACE, label: `No usual ${t.sIn("Location")}` }
    ]
  };
}

function blockCard(ask, t) {
  const current = `${ask.current.name}, ${times(ask.current)}`;
  return {
    id: ask.id,
    stage: "review",
    lane: "standard",
    title: `${ask.program}: ${ask.current.name} is set up as ${times(ask.current)}. The file has ${times(ask.file)}.`,
    subject: `What the file has in ${ask.file.name}`,
    subtitle: ask.noChange
      ? `The file has more than one ${t.sIn("TimeBlock")} in ${ask.current.name}'s time, so its times cannot simply change.`
      : `Matched by time: the file calls it ${quoted(ask.file.name)}.`,
    options: [
      {
        value: "keep",
        label: `Keep ${current}`,
        description: `What the file has at ${times(ask.file)} goes into ${ask.current.name}.`
      },
      ...(ask.noChange
        ? []
        : [{ value: "change", label: `Change It to ${times(ask.file)}` }]),
      leaveOut(`What the file has in this ${t.sIn("TimeBlock")} is not added.`)
    ]
  };
}

function daysCard(ask) {
  return {
    id: ask.id,
    stage: "review",
    lane: "standard",
    title: `${ask.program} runs ${dayList(ask.current)}. The file also has ${dayList(ask.missing)}.`,
    subject: `What the file has on ${dayList(ask.missing)}`,
    subtitle: `What the file has on those days is only added if ${ask.program} runs then.`,
    options: [
      { value: "keep", label: `Keep ${dayList(ask.current)}` },
      { value: "change", label: `Add ${dayList(ask.missing)}` },
      leaveOut(`What the file has on ${dayList(ask.missing)} is not added.`)
    ]
  };
}

function moveEffects(ask) {
  const parts = [];
  if (ask.loses.length) {
    parts.push(`is no longer in ${nameList(ask.loses)} (for ${ask.from})`);
  }
  if (ask.gains.length) {
    parts.push(`is now in ${nameList(ask.gains)} (for ${ask.to})`);
  }
  return parts.length
    ? `If it moves, ${ask.group} ${parts.join(" and ")}.`
    : `Nothing set up is for ${ask.from} or ${ask.to} by name, so moving changes nothing else.`;
}

/** A group the camp has in another division than the file shows. */
function moveCard(ask, t) {
  const sameProgram = ask.canMove;
  return {
    id: ask.id,
    stage: "review",
    lane: "hold",
    title: sameProgram
      ? `${ask.group} is in ${ask.from}. The file puts it in ${ask.to}.`
      : `${ask.group} is in ${ask.from}, in ${ask.program}. The file puts it in ${ask.to}.`,
    subject: ask.group,
    subtitle: sameProgram
      ? moveEffects(ask)
      : `${ask.program} is another ${t.sIn("Program")}, so this ${t.sIn("Group")} cannot move here or take this schedule.`,
    options: [
      ...(sameProgram
        ? [
            {
              value: "move",
              label: `Move ${ask.group} from ${ask.from} to ${ask.to}`
            },
            {
              value: "keep",
              label: `Keep it in ${ask.from}`,
              description: "Its schedule from the file is added there."
            }
          ]
        : []),
      {
        value: "new",
        label: `Add a new ${ask.group} to ${ask.to}`,
        description: `Two ${t.pIn("Group")} called ${ask.group}, one in each.`
      },
      leaveOut(`${ask.group} and its schedule are not added.`)
    ]
  };
}

/** Shown on the preview beside each new group: the division it goes into. */
function divisionCard(ask, t) {
  return {
    id: ask.id,
    stage: "preview",
    select: "division",
    lane: "standard",
    title: ask.group,
    subject: ask.group,
    preselected: ask.preselected,
    options: [
      ...ask.options.map((name, i) => {
        const start = shortDate((ask.starts || [])[i]);
        return {
          value: name,
          label: start ? `${name} (starts ${start})` : name
        };
      }),
      // DIV-1.1: a group may be in no division.
      { value: NO_DIVISION, label: `No ${t.sIn("Division")}` },
      { value: LEAVE_OUT, label: `Leave it out for now` }
    ],
    placeholder: `Choose ${article(t.sIn("Division"))}`
  };
}

/** A group name used in several divisions, in a file that does not say which. */
function whichGroupCard(ask, t) {
  return {
    id: ask.id,
    stage: "preview",
    lane: "hold",
    title: `Which ${ask.name} is in ${ask.file}?`,
    subject: `${ask.name} in ${ask.file}`,
    subtitle: `There is more than one ${t.sIn("Group")} called ${ask.name}, and the file does not say its ${t.sIn("Division")}.`,
    options: [
      ...ask.options.map((name, i) => {
        const start = shortDate((ask.starts || [])[i]);
        return {
          value: name,
          label: start ? `${name} (starts ${start})` : name
        };
      }),
      leaveOut(`What the file has for ${ask.name} is not added.`)
    ]
  };
}

/**
 * Rule 8: a group read last time as one (its bunks always moved together) whose bunks now do
 * different things. Kept as one group until answered.
 */
function splitCard(ask, t) {
  return {
    id: ask.id,
    stage: "review",
    lane: "hold",
    title: `Split ${ask.group} into its ${t.pIn("Group")}?`,
    subject: ask.group,
    subtitle: `${ask.group} moved together last time; this file has ${ask.bunks.join(" and ")} doing different things.`,
    learn: { shape: twoOrMore(ask.bunks.length) },
    options: [
      {
        value: "split",
        label: `Split into ${ask.bunks.join(", ")}`,
        description: `Each is its own ${t.sIn("Group")} from now on.`
      },
      {
        value: "keep",
        label: `Keep ${ask.group} as one ${t.sIn("Group")}`,
        description: `Its schedule from this file is ${ask.bunks[0]}'s.`
      }
    ]
  };
}

/** The fields of the item a set-time change card is about: fixed or recurring. */
function itemFields(ask) {
  return ask.type === "recurring"
    ? FIELD.RecurringActivity
    : FIELD.FixedActivity;
}

function itemBlockName(ask) {
  const program = ask.timetable.program;
  const timeBlock = itemFields(ask).TimeBlock;
  const block =
    program && program.blocks.find((b) => b.id === ask.record[timeBlock]);
  return block ? block.name : "its time block";
}

function lengthText(length, t) {
  return length > 1 ? `, ${length} ${t.pIn("TimeBlock")} long` : "";
}

/**
 * INGEST-4.13: ", 1 time block earlier on Friday" for a fixed activity's early day ("on Day 5" in
 * a numbered-days season, WEEK-1.7).
 */
function earlyText(day, by, t) {
  return day && by > 0
    ? `, ${by} ${by === 1 ? t.sIn("TimeBlock") : t.pIn("TimeBlock")} earlier on ${spokenWeekday(day)}`
    : "";
}

function setTimeChangeCard(ask, t) {
  const recurring = ask.type === "recurring";
  const fields = itemFields(ask);
  const currentDays = recurring
    ? ` on ${dayList(WEEKDAYS.filter((d) => ask.record[FIELD.RecurringActivity[d]]))}`
    : "";
  const fileDays = recurring ? ` on ${dayList(ask.days)}` : "";
  const fixed = FIELD.FixedActivity;
  const nowEarly = recurring
    ? ""
    : earlyText(ask.record[fixed.EarlyDay], ask.record[fixed.EarlyBlocks], t);
  // A file without an early day keeps the one set up (INGEST-4.13): said on both sides.
  const fileEarly = recurring
    ? ""
    : ask.earlyDay
      ? earlyText(ask.earlyDay, ask.earlyBlocks, t)
      : nowEarly;
  const now = `${itemBlockName(ask)}${lengthText(ask.record[fields.Length], t)}${currentDays}${nowEarly}`;
  const file = `${ask.block.name}${lengthText(ask.length, t)}${fileDays}${fileEarly}`;
  return {
    id: ask.id,
    stage: "review",
    lane: "standard",
    title: `${quoted(ask.name)} is set up at ${now}. The file has it at ${file}.`,
    subject: `The change to ${ask.name}`,
    subtitle: `${ask.program}, ${recurring ? t.sIn("RecurringActivity") : t.sIn("FixedActivity")}`,
    options: [
      { value: "keep", label: "Keep it as it is" },
      { value: "change", label: `Change It to ${file}` },
      leaveOut("It stays as it is this time.")
    ]
  };
}

function activityChangeCard(ask, t) {
  const blocks = (n) =>
    `${n} ${n === 1 ? t.sIn("TimeBlock") : t.pIn("TimeBlock")}`;
  return {
    id: ask.id,
    stage: "review",
    lane: "standard",
    title: `${quoted(ask.name)} is set up as ${blocks(ask.record[FIELD.Activity.Length])} long. In the file it runs ${blocks(ask.length)}.`,
    subject: `The change to ${ask.name}`,
    options: [
      {
        value: "keep",
        label: `Keep ${blocks(ask.record[FIELD.Activity.Length])}`
      },
      { value: "change", label: `Change It to ${blocks(ask.length)}` },
      leaveOut("It stays as it is this time.")
    ]
  };
}

/** A 5 or 6 o'clock block without AM or PM: morning or evening? */
function ampmCard(ask) {
  const range = (offset) =>
    `${shortClock(ask.start - offset)}\u2013${shortClock(ask.end - offset)}`;
  return {
    id: ask.id,
    stage: "preview",
    lane: "hold",
    title: `Is ${ask.name} ${range(0)} in the morning or the evening?`,
    subject: `${ask.name} ${range(0)}`,
    subtitle: "The file gives no AM or PM.",
    options: [
      { value: "morning", label: `In the morning (${range(12 * 60)} AM)` },
      { value: "evening", label: `In the evening (${range(0)} PM)` },
      leaveOut("This time block and what is in it are not added.")
    ]
  };
}

/** A question about the files' time blocks: morning or evening, or two days of their own. */
function timeCard(ask, t) {
  if (ask.type === "oneDay") {
    return oneDayCard(ask, t);
  }
  if (ask.type === "everyWeek") {
    return everyWeekCard(ask, t);
  }
  return ask.type === "ownDays" ? ownDaysCard(ask, t) : ampmCard(ask);
}

/** INGEST-4.14: a single-day file whose name and title name no day: which day is it? */
function oneDayCard(ask, t) {
  // A numbered-days season offers Day 1 to Day 7, in its own week's order (WEEK-1.7).
  const days = numberedWeekday(WEEKDAYS[0])
    ? WEEKDAYS.map((_, i) => weekdayNumbered(i + 1))
    : WEEKDAYS;
  return {
    id: ask.id,
    stage: "preview",
    lane: "hold",
    title: `This looks like a single-day schedule. Which day is ${ask.file}?`,
    subject: ask.file,
    subtitle: `It comes in as ${article(t.sIn("SpecialDay"))} with its own times.`,
    options: [
      ...days.map((day) => ({ value: day, label: spokenWeekday(day) })),
      leaveOut(`${ask.file} is not added this time.`)
    ]
  };
}

/** INGEST-4.12: a mid-week day with its own times in a one-week file. */
function everyWeekCard(ask, t) {
  const one = t.sIn("SpecialDay");
  return {
    id: ask.id,
    stage: "preview",
    lane: "hold",
    title: `${ask.day} has its own times. Every week, or just this once?`,
    subject: ask.day,
    subtitle: `It comes in as ${article(one)} with its own times.`,
    options: [
      {
        value: "every",
        label: "Every week",
        description: `One ${one}, on every ${ask.day} of the season.`
      },
      {
        value: "once",
        label: "Just this once",
        description: `One ${one}, on this week's ${ask.day} only.`
      }
    ]
  };
}

/** INGEST-4.8: a week with two days of their own times. */
function ownDaysCard(ask, t) {
  const days = dayList(ask.days);
  // Each day said as the app says a day of a week, "Week 2 · Thursday and Week 2 · Friday" (SPECIAL-4.5).
  const where = weekOrder(ask.days)
    .map((day) => weekDayText(ask.week, day))
    .join(" and ");
  return {
    id: ask.id,
    stage: "preview",
    lane: "hold",
    title: `Are ${where} ${t.pIn("SpecialDay")}, or a second ${t.sIn("Program")}?`,
    subject: `${ask.week}: ${days}`,
    subtitle: "Both days have their own times in the file.",
    options: [
      {
        value: "special",
        label: capital(t.pIn("SpecialDay")),
        description: `Each comes in as ${article(t.sIn("SpecialDay"))} with its own times.`
      },
      {
        value: "program",
        label: `A second ${t.sIn("Program")}`,
        description: `Those days' ${t.pIn("Group")} are set up in ${article(t.sIn("Program"))} of their own.`
      },
      leaveOut("Those days are not added this time.")
    ]
  };
}

/** INGEST-4.9: two programs' own days on one week's day: a day holds one special day. */
function specialDayClashCard(ask, t) {
  return {
    id: ask.id,
    stage: "review",
    lane: "hold",
    title: `Which ${t.sIn("Program")}'s ${ask.day} is ${ask.week}'s ${t.sIn("SpecialDay")}?`,
    subject: `${ask.week}'s ${ask.day}`,
    subtitle: `${nameList(ask.options)} each have their own times that day; a day holds one ${t.sIn("SpecialDay")}.`,
    options: [
      ...ask.options.map((name) => ({ value: name, label: name })),
      leaveOut(`${ask.week}'s ${ask.day} is not added this time.`)
    ]
  };
}

/** Each week by its name and start date ("Week 1 (starts Jun 28)"); its name is the answer. */
function weekCard(ask, t) {
  return {
    id: ask.id,
    stage: "review",
    lane: "standard",
    title: ask.label
      ? `Which ${t.sIn("Week")} is ${ask.label} of the files?`
      : `Which ${t.sIn("Week")} is last year's schedule?`,
    subject: `Last year's schedule${ask.label ? ` (${ask.label})` : ""} as a version`,
    options: [
      ...ask.options.map((name, i) => {
        const start = shortDate((ask.starts || [])[i]);
        return {
          value: name,
          label: start ? `${name} (starts ${start})` : name
        };
      }),
      leaveOut("Last year's schedule is not saved as a version this time.")
    ]
  };
}

// ---------- electives (slice E9) ----------

function orList(names) {
  return names.length <= 2
    ? names.join(" or ")
    : `${names.slice(0, -1).join(", ")}, or ${names[names.length - 1]}`;
}

/** Where a set sits: its days, its time blocks, and who holds it, as the file printed them. */
function electiveWhere(set, proposal, t) {
  const timetables = proposal.timetables;
  const days = [...new Set(set.cells.map((p) => p.day))];
  const blocks = [];
  set.cells.forEach((p) => {
    // Every block it fills, the second of a double period too.
    for (const b of blocksOf(p)) {
      const block = timetables[p.timetable].blocks[b];
      if (block && !blocks.includes(block.name)) {
        blocks.push(block.name);
      }
    }
  });
  const groups = [...new Set(set.cells.map((p) => p.group))];
  const here = new Set(set.cells.map((p) => p.timetable));
  const all = proposal.groups.filter(
    (g) => !g.leftOut && here.has(g.timetable)
  );
  const who =
    groups.length === all.length ? `every ${t.sIn("Group")}` : nameList(groups);
  return `${dayList(days)}, ${nameList(blocks)}, ${who}`;
}

function electiveDetail(set) {
  const parts = [];
  const n = set.offerings.length;
  if (n > 0) {
    parts.push(
      `${n} ${n === 1 ? "choice" : "choices"} proposed: ${nameList(
        set.offerings.map((o) => o.activityName),
        6
      )}.`
    );
  }
  set.linked
    .filter((c, i, all) => all.findIndex((x) => x.day === c.day) === i)
    .forEach((c) =>
      parts.push(
        `Each choice taken as a set across ${nameList(c.blockNames)} on ${c.day}.`
      )
    );
  return parts.join(" ");
}

/**
 * An elective set read from the file, with the one escape (desktop D1-B): not a question, so it is
 * preselected and listed with the other choices Shoresh made itself, still changeable.
 */
function electiveCard(ask, t, proposal) {
  const word = electiveWord(t);
  const set = ask.set;
  return {
    id: ask.id,
    stage: "review",
    lane: "standard",
    flag: true,
    title: set.name,
    subject: set.name,
    subtitle: `Read as ${word}: ${electiveWhere(set, proposal, t)}.`,
    detail: electiveDetail(set),
    preselected: ELECTIVES,
    options: [
      { value: ELECTIVES, label: capital(word) },
      {
        value: NOT_ELECTIVES,
        label: `Not ${word}`,
        description: `Set up as what its cells show: a fixed or recurring ${t.sIn("Activity")}, or ${article(t.sIn("Activity"))}.`
      }
    ]
  };
}

/** A cell that looks like a list but not surely one (desktop D3-C): asked once. */
function listCard(ask, t) {
  if (ask.twoActivities) {
    return twoActivitiesCard(ask, t);
  }
  return {
    id: ask.id,
    stage: "review",
    lane: "hold",
    title: `Is ${quoted(ask.name)} one ${t.sIn("Activity")} or a choice of ${orList(ask.parts)}?`,
    subject: ask.name,
    subtitle: `${ask.parts.length} names in one cell.`,
    learn: { shape: twoOrMore(ask.parts.length) },
    options: [
      { value: ONE_ACTIVITY, label: `One ${t.sIn("Activity")}` },
      {
        value: SEVERAL,
        label: `A choice of ${ask.parts.length}`,
        description: `${capital(electiveWord(t))}, with ${nameList(ask.parts)} proposed as choices.`
      },
      leaveOut(`${quoted(ask.name)} is not added this time.`)
    ]
  };
}

/**
 * INGEST-2.18: two activities in one cell ("Swim/Art"), Greg's wording (2026-10-28). Half the
 * period each comes in as one activity named as the cell (a period is not split in two); the
 * group splitting is a choice of the two, as "A choice of" is.
 */
function twoActivitiesCard(ask, t) {
  const [a, b] = ask.parts;
  return {
    id: ask.id,
    stage: "review",
    lane: "hold",
    title: `Half the ${t.sIn("TimeBlock")} each, or does the ${t.sIn("Group")} split?`,
    subject: ask.name,
    subtitle: `${quoted(ask.name)}: ${ask.group}, ${ask.day}.`,
    learn: { shape: "two" },
    options: [
      {
        value: ONE_ACTIVITY,
        label: `Half the ${t.sIn("TimeBlock")} each`,
        description: `${a}, then ${b}: comes in as one ${t.sIn("Activity")}, ${quoted(ask.name)}.`
      },
      {
        value: SEVERAL,
        label: `The ${t.sIn("Group")} splits`,
        description: `${capital(electiveWord(t))}, with ${a} and ${b} proposed as choices.`
      },
      leaveOut(`${quoted(ask.name)} is not added this time.`)
    ]
  };
}

/** INGEST-2.19: an activity shown only by colour, whose cells came in blank. */
function colourCard(ask) {
  const name = quoted(ask.name);
  return {
    id: ask.id,
    stage: "review",
    lane: "hold",
    title: `Where was ${name}? The file showed it only in ${ask.colour.toLowerCase()}.`,
    subject: ask.name,
    subtitle: `The colour did not come through, so its cells are blank. To bring its times in, type ${ask.name} into those cells and upload the file again.`,
    options: [
      {
        value: COLOUR_ADD,
        label: `Add ${name} with no times yet`,
        description: `Its cells stay empty; place it on the schedule after.`
      },
      leaveOut(`${name} is not added; its cells stay empty.`)
    ]
  };
}

/**
 * INGEST-3.11: a new recurring activity in a fixed activity's time block, named with it. Its
 * answers: recurring at its other time blocks (pre-selected when it has any, as the desktop's
 * event splits around a fixed Lunch), a special day when it fills the day, or left out.
 */
function clashCard(ask, t) {
  const name = quoted(ask.name);
  const fixed = nameList(ask.fixed.map(quoted));
  const blocks = nameList(ask.blocks.map((b) => ask.timetable.blocks[b].name));
  const days = dayList(ask.days);
  const options = [];
  if (ask.around) {
    options.push({
      value: CLASH_AROUND,
      label: `${capital(article(t.sIn("RecurringActivity")))}, not at ${blocks}`,
      description: `${name} comes in at its other ${t.pIn("TimeBlock")}; ${fixed} keeps ${blocks}.`
    });
  }
  if (ask.special) {
    options.push({
      value: CLASH_SPECIAL,
      label: capital(article(t.sIn("SpecialDay"))),
      description: `${name} is noted as ${article(t.sIn("SpecialDay"))} on ${days}, to set up from Roots.`
    });
  }
  options.push(leaveOut(`${name} is not added this time.`));
  return {
    id: ask.id,
    stage: "review",
    lane: "hold",
    title: `What is ${name} at ${blocks} on ${days}, where ${fixed} is?`,
    subject: ask.name,
    subtitle: `${ask.program}: ${fixed} is ${article(t.sIn("FixedActivity"))}, at ${blocks} every day for every ${t.sIn("Group")}.`,
    preselected: ask.preselected,
    options
  };
}

/**
 * INGEST-3.16: a new fixed or recurring activity in a clash the save would refuse: another item
 * with one of its groups at once, a day its program doesn't run, past the last time block, or
 * more groups at a place than fit. Its answers: recurring around the other item (as INGEST-3.11),
 * only its days the program runs, without its place, or left out. Nothing is pre-selected: which
 * of two set times keeps the time is the director's.
 */
function refusedCard(ask, t) {
  const name = quoted(ask.name);
  const day = ask.day ? dayList([ask.day]) : "";
  const options = [];
  let title;
  let subtitle;
  if (ask.kind === "SAME_GROUP") {
    const other = quoted(ask.other);
    title = `What is ${name} at ${ask.block} on ${day}, where ${other} is?`;
    subtitle = `${ask.program}: ${other} has ${ask.group} at ${ask.block} on ${day}.`;
    if (ask.around) {
      options.push({
        value: AROUND,
        label: `${capital(article(t.sIn("RecurringActivity")))}, not at ${ask.block}`,
        description: `${name} comes in at its other ${t.pIn("TimeBlock")}; ${other} keeps ${ask.block}.`
      });
    }
  } else if (ask.kind === "CLOSED_DAY") {
    title = `${name} is on ${day}, when ${ask.program} doesn't run`;
    subtitle = `${ask.program} runs on ${dayList(ask.days)} only.`;
    if (ask.otherDays) {
      options.push({
        value: OTHER_DAYS,
        label: `Only on ${dayList(ask.days)}`,
        description: `${name} comes in on the days ${ask.program} runs.`
      });
    }
  } else if (ask.kind === "OVER_LOCATION") {
    title = `${name} at ${ask.place} puts ${ask.count} ${t.pIn("Group")} there at ${ask.block} on ${day}`;
    subtitle = `${ask.place} fits ${ask.fits} at once.`;
    options.push({
      value: NO_PLACE,
      label: `Without ${ask.place}`,
      description: `${name} comes in with no place set.`
    });
  } else {
    title = `${name} runs past the last ${t.sIn("TimeBlock")} of ${ask.program}`;
    subtitle = `${ask.program}: ${name} at ${ask.block} is longer than the day.`;
  }
  options.push(
    leaveOut(
      ask.change
        ? `${name} stays as it is; the file's change to it is not made.`
        : `${name} is not added this time.`
    )
  );
  return {
    id: ask.id,
    stage: "review",
    lane: "hold",
    title,
    subject: ask.name,
    subtitle,
    onlyItsOptions: true,
    options
  };
}

const CARDS = {
  clash: clashCard,
  refused: refusedCard,
  colour: colourCard,
  week: weekCard,
  specialDayClash: specialDayClashCard,
  kind: kindCard,
  program: programCard,
  move: moveCard,
  whichGroup: whichGroupCard,
  block: blockCard,
  days: daysCard,
  division: divisionCard,
  fixed: setTimeChangeCard,
  recurring: setTimeChangeCard,
  activity: activityChangeCard,
  elective: electiveCard,
  list: listCard,
  usualPlace: usualPlaceCard
};

/** Every card, preview cards first, then hold, then the rest, each with its answer. */
export function questionCards(proposal, t, answers) {
  // INGEST-4.14: which day a one-day file is can't wait when nothing else in the files is read:
  // there would be nothing to save but a program with no days.
  const onlyOneDays = proposal.reading.placements.length === 0;
  const cards = [
    ...pairCards(proposal.reading, t, answers),
    ...proposal.reading.timeAsks.map((ask) => timeCard(ask, t)),
    ...proposal.reading.groupAsks.map((ask) => whichGroupCard(ask, t)),
    ...(proposal.reading.splitAsks || []).map((ask) => splitCard(ask, t)),
    ...proposal.reading.disagreements.map(crossCard),
    ...proposal.asks.map((ask) => CARDS[ask.type](ask, t, proposal))
  ];
  const seen = new Set();
  const order = (c) => (c.stage === "preview" ? 0 : c.lane === "hold" ? 1 : 2);
  return cards
    .filter((c) => !seen.has(c.id) && seen.add(c.id))
    .map((c, i) => ({
      ...c,
      answer:
        (c.onlyItsOptions && !c.options.some((o) => o.value === answers[c.id])
          ? null
          : answers[c.id]) ||
        c.preselected ||
        null,
      position: i,
      ...(onlyOneDays && c.id.startsWith("oneDay|") ? { mustAnswer: true } : {})
    }))
    .sort((a, b) => order(a) - order(b) || a.position - b.position);
}
