/**
 * Camp Setup's tables, column by column: what each setup list shows and saves, from the season's
 * setup and the camp's words. Every column a table saves names a field its kind's description
 * says the screens save (c/setupKinds; its setupKinds.test.js holds them to it), so no table shows
 * a field the server would refuse.
 */
import { CHILDREN, childRows, FIELD } from "c/schema";
import { article } from "c/terms";
import { areaHeading } from "c/lists";
import { linkedNames } from "c/electiveDetails";
import {
  WEEKDAYS,
  firstDayOf,
  holdsNoDivision,
  programDays,
  realDivisionsOf
} from "c/importEngine";
import {
  briefOf,
  NO_PLACE,
  NO_SCHEDULE,
  placedOnText,
  scheduleText
} from "c/specialDetails";

// Names as the package has them (c/schema).
const WEEK = FIELD.Week;
const LOCATION = FIELD.Location;
const STAFF = FIELD.StaffMember;
const ACTIVITY = FIELD.Activity;
const OFFER = FIELD.Offering;

/** Every day a program can run on, in the order the camp's week runs (its programs' days). */
function campWeek(setup) {
  const first = firstDayOf(programDays(setup));
  return [...WEEKDAYS.slice(first), ...WEEKDAYS.slice(0, first)];
}

export function weekColumns() {
  return [
    { fieldName: "Name", label: "Name", type: "text", required: true },
    {
      fieldName: WEEK.StartDate,
      label: "Start date",
      type: "date",
      required: true
    },
    {
      fieldName: WEEK.EndDate,
      label: "End date",
      type: "date",
      required: true
    }
  ];
}

/**
 * A program's row (programs.png, wiki decision 56): its name, the days it runs as a strip of
 * ticks, then how many divisions, groups and time blocks it has, worked out and never edited
 * here. A program with no time blocks can't be scheduled: the zero is a value and the cell
 * carries the needs-a-look corner.
 */
export function programColumns(setup, terms) {
  const t = terms;
  const entries = new Map(
    ((setup && setup.programs) || []).map((entry) => [entry.program.Id, entry])
  );
  const count = (pick) => (saved) => {
    const entry = entries.get(saved.Id);
    return entry ? String(pick(entry)) : "";
  };
  const divisions = (entry) => realDivisionsOf(entry).length;
  const groups = (entry) =>
    (entry.divisions || []).reduce(
      (sum, d) => sum + (d.groups || []).length,
      0
    );
  const blocks = (entry) => (entry.timeBlocks || []).length;
  const noBlocks = (saved) => {
    const entry = entries.get(saved.Id);
    return !!entry && blocks(entry) === 0;
  };
  return [
    { fieldName: "Name", label: "Name", type: "text", required: true },
    {
      fieldName: "days",
      label: "Runs on",
      type: "days",
      needsADay: true,
      strip: true,
      width: 15,
      days: campWeek(setup).map((day) => ({
        fieldName: FIELD.Program[day],
        label: day
      }))
    },
    {
      fieldName: "divisionCount",
      label: t.p("Division"),
      type: "readonly",
      width: 8,
      textFor: count(divisions)
    },
    {
      fieldName: "groupCount",
      label: t.p("Group"),
      type: "readonly",
      width: 8,
      textFor: count(groups)
    },
    {
      fieldName: "timeBlockCount",
      label: t.p("TimeBlock"),
      type: "readonly",
      width: 8,
      textFor: count(blocks),
      exceptionFor: noBlocks,
      problemFor: (saved) => {
        return noBlocks(saved) ? `No ${t.pIn("TimeBlock")} yet` : null;
      }
    }
  ];
}

export function locationTypeColumns() {
  return [{ fieldName: "Name", label: "Name", type: "text", required: true }];
}

/**
 * A place's row: its name, how many groups fit, its area of camp, what is held there (worked
 * out from the activities, never edited here), and its weeks. Its type (the section it sits in) and its
 * notes are its details, opened from the row.
 */
export function locationColumns(setup, terms) {
  const t = terms;
  const activities = (setup && setup.activities) || [];
  return [
    { fieldName: "Name", label: "Name", type: "text", required: true },
    {
      fieldName: LOCATION.GroupsThatFit,
      label: t.s("GroupsThatFit"),
      type: "number",
      min: 1,
      required: true,
      width: 9
    },
    // Areas of camp (ADR 0031 piece C): optional; most camps leave it blank.
    { fieldName: LOCATION.Area, label: areaHeading(t), type: "text" },
    {
      fieldName: "heldHere",
      label: `${t.p("Activity")} held here`,
      type: "readonly",
      textFor: (saved) =>
        activities
          .filter((a) => saved.Id && a[ACTIVITY.Location] === saved.Id)
          .map((a) => a.Name)
          .join(", ")
    },
    {
      fieldName: LOCATION.LocationType,
      label: t.s("LocationType"),
      type: "picklist",
      more: true,
      options: [
        { label: "None", value: "" },
        ...((setup && setup.locationTypes) || []).map((type) => ({
          label: type.Name,
          value: type.Id
        }))
      ]
    },
    { fieldName: LOCATION.Notes, label: "Notes", type: "text", more: true }
  ];
}

/**
 * A staff member's row (ADR 0031 piece B), as a location's: their name, the activities they
 * lead (set on each activity's Who leads it, never edited here), and their notes in the row's
 * details.
 */
export function staffColumns(setup, terms) {
  const t = terms;
  const activities = (setup && setup.activities) || [];
  return [
    { fieldName: "Name", label: "Name", type: "text", required: true },
    {
      fieldName: "leads",
      label: `${t.p("Activity")} led`,
      type: "readonly",
      textFor: (saved) =>
        activities
          .filter(
            (a) =>
              saved.Id &&
              childRows(a, CHILDREN.Activity.Leaders).some(
                (row) => row[FIELD.ActivityLeader.StaffMember] === saved.Id
              )
          )
          .map((a) => a.Name)
          .join(", ")
    },
    { fieldName: STAFF.Notes, label: "Notes", type: "text", more: true }
  ];
}

/**
 * An activity's row, as docs/design/setup/activities.html draws it (ADR 0015 choice 12): its
 * name, where it is held, how often (bars at rest, scaled to the camp's highest weekly count,
 * decision 42), who can do it (quiet "Everyone" unless limited) and its weeks. Everything else
 * is in its details beside the table.
 */
export function activityColumns(setup, terms, who) {
  const t = terms;
  const activities = (setup && setup.activities) || [];
  const whoIds = (saved) =>
    childRows(saved, CHILDREN.Activity.Eligibilities).map(
      (row) =>
        row[FIELD.ActivityEligibility.Division] ||
        row[FIELD.ActivityEligibility.Group]
    );
  return [
    {
      fieldName: "Name",
      label: t.s("Activity"),
      type: "text",
      required: true,
      minWidth: 8
    },
    {
      fieldName: ACTIVITY.Location,
      label: t.s("Location"),
      type: "picklist",
      width: 9,
      options: [
        { label: "None", value: "" },
        ...((setup && setup.locations) || []).map((l) => ({
          label: l.Name,
          value: l.Id
        }))
      ]
    },
    {
      fieldName: ACTIVITY.TimesPerWeekMin,
      type: "often",
      label: t.s("TimesPerWeek"),
      unit: article(t.sIn("Week")),
      minLabel: `${t.s("TimesPerWeek")}: at least`,
      min: 0,
      required: true,
      maxField: ACTIVITY.TimesPerWeekMax,
      maxLabel: `${t.s("TimesPerWeek")}: at most`,
      noMaxField: ACTIVITY.NoWeeklyMax,
      // The camp's highest weekly count: every activity's bars on one scale.
      scale: activities.reduce(
        (most, a) =>
          Math.max(
            most,
            Number(a[ACTIVITY.TimesPerWeekMin]) || 0,
            Number(a[ACTIVITY.TimesPerWeekMax]) || 0
          ),
        1
      )
    },
    {
      fieldName: "whoCanDoIt",
      label: "Who",
      type: "readonly",
      minWidth: 7,
      textFor: (saved) => {
        const ids = whoIds(saved);
        return ids.length
          ? ids
              .map((id) => who.get(id))
              .filter((name) => name)
              .join(", ")
          : "Everyone";
      },
      exceptionFor: (saved) => whoIds(saved).length > 0
    }
  ];
}

export function whoNamesOf(setup) {
  const names = new Map();
  ((setup && setup.programs) || []).forEach((entry) => {
    (entry.divisions || []).forEach((d) => {
      // DIV-1.1: a holding record reads as its group, never by its own name.
      const named = holdsNoDivision(d.division)
        ? ((d.groups || [])[0] || {}).Name
        : d.division.Name;
      if (named) {
        names.set(d.division.Id, named);
      }
      (d.groups || []).forEach((g) => names.set(g.Id, g.Name));
    });
  });
  return names;
}

/**
 * The columns both lists share, as design-research special-r1 special-events.html draws them:
 * Name, Where, Schedule, Placed on, Notes. Schedule and Placed on are worked out (the plan in
 * brief, the days it is on), quiet while there is none. Widths are fixed so the two lists'
 * columns line up.
 */
export function specialColumns(setup, terms, isEvent) {
  const t = terms;
  const weeks = (setup && setup.weeks) || [];
  const brief = (saved) => briefOf(setup, saved.Id);
  const where = isEvent
    ? {
        fieldName: FIELD.SpecialEvent.Location,
        label: "Where",
        type: "picklist",
        width: 11,
        options: [
          // No place: a dash; "None" read two ways (coordinator's wording, 2026-11-12).
          { label: NO_PLACE, value: "" },
          ...((setup && setup.locations) || []).map((l) => ({
            label: l.Name,
            value: l.Id
          }))
        ]
      }
    : {
        fieldName: "where",
        label: "Where",
        type: "readonly",
        width: 11,
        textFor: () => "Whole camp"
      };
  return [
    { fieldName: "Name", label: "Name", type: "text", required: true },
    where,
    {
      fieldName: "schedule",
      label: "Schedule",
      type: "readonly",
      width: 9,
      // The blank row has nothing to show yet.
      textFor: (saved) => {
        if (!saved.Id) return "";
        return scheduleText(brief(saved), isEvent, t) || NO_SCHEDULE;
      },
      exceptionFor: (saved) => !!saved.Id && brief(saved).planned
    },
    {
      fieldName: "placedOn",
      label: "Placed on",
      type: "readonly",
      width: 11,
      textFor: (saved) => {
        if (!saved.Id) return "";
        return placedOnText(brief(saved), weeks) || "Not placed";
      },
      exceptionFor: (saved) => !!saved.Id && brief(saved).days.length > 0
    },
    {
      fieldName: isEvent ? FIELD.SpecialEvent.Notes : FIELD.SpecialDay.Notes,
      label: "Notes",
      type: "text"
    }
  ];
}

export function electiveSetColumns(setup, terms) {
  const t = terms;
  const programs = (setup && setup.programs) || [];
  const many = programs.length > 1;
  const named = (entry, name) => {
    return many ? `${entry.program.Name} · ${name}` : name;
  };
  const blocks = programs.flatMap((entry) =>
    (entry.timeBlocks || []).map((block) => ({
      label: named(entry, block.Name),
      value: block.Id
    }))
  );
  // Each block's later blocks, in its program's order, and its program.
  const laterThan = new Map();
  const programOf = new Map();
  programs.forEach((entry) => {
    const own = entry.timeBlocks || [];
    own.forEach((block) => programOf.set(block.Id, entry.program.Id));
    own.forEach((block, i) =>
      laterThan.set(
        block.Id,
        own.slice(i + 1).map((later) => ({
          label: named(entry, later.Name),
          value: later.Id
        }))
      )
    );
  });
  const onlyItsBlock = { label: "None", value: "" };
  const who = electiveWhoOptions(programs, terms);
  const SET = FIELD.ElectiveSet;
  return [
    { fieldName: "Name", label: "Name", type: "text", required: true },
    {
      fieldName: SET.TimeBlock,
      label: t.s("TimeBlock"),
      type: "picklist",
      options: blocks
    },
    {
      fieldName: SET.LastTimeBlock,
      label: "Until",
      type: "picklist",
      options: [onlyItsBlock, ...blocks],
      // The later blocks of the time block the row holds now; none without one.
      optionsForValues: (values) => [
        onlyItsBlock,
        ...(laterThan.get(values[SET.TimeBlock]) || [])
      ]
    },
    {
      fieldName: "days",
      label: "Days",
      type: "days",
      // Add waits for a day (word walk W4: never "Tick at least one day.").
      needsADay: true,
      width: 9,
      days: campWeek(setup).map((day) => ({
        fieldName: SET[day],
        label: day
      })),
      every: "Every day",
      none: "No days"
    },
    {
      fieldName: CHILDREN.ElectiveSet.Coverages,
      label: "Who",
      type: "who",
      everyone: "Everyone",
      options: who.all,
      // The divisions and groups of the time block's program (as the save checks); any
      // program's before the set has a block.
      optionsForValues: (values) =>
        who.byProgram.get(programOf.get(values[SET.TimeBlock])) || who.all,
      width: 12
    }
  ];
}

/**
 * An offering's row, as the approved mock-up draws it (setup-a; desktop ElectiveSetDetail.jsx):
 * the activity, its seats (a number, "No limit", or nothing while blank), its minimum ("No minimum"
 * quiet), who can take it and where it happens (the activity's, read only, never typed twice),
 * and its linked choices. An activity is offered once in a set: the choice leaves out those
 * already offered there.
 */
export function offeringColumns(setup, terms, offerings, setId, addActivity) {
  const t = terms;
  const known = setup || {};
  const activities = known.activities || [];
  const byId = new Map(activities.map((a) => [a.Id, a]));
  const offered = new Set(
    offerings
      .filter((o) => o[OFFER.ElectiveSet] === setId)
      .map((o) => o[OFFER.Activity])
  );
  const options = activities.map((a) => ({ label: a.Name, value: a.Id }));
  const locations = new Map((known.locations || []).map((l) => [l.Id, l.Name]));
  const who = whoNamesOf(setup);
  const whoIds = (activity) =>
    childRows(activity, CHILDREN.Activity.Eligibilities).map(
      (row) =>
        row[FIELD.ActivityEligibility.Division] ||
        row[FIELD.ActivityEligibility.Group]
    );
  const activityOf = (saved) => byId.get(saved[OFFER.Activity]);
  // The camp's own word for a minimum, else the mock-up's short "Minimum".
  const minimum =
    t.s("MinimumToRun") === "Minimum to run" ? "Minimum" : t.s("MinimumToRun");
  return [
    {
      fieldName: OFFER.Activity,
      label: t.s("Elective"),
      type: "picklist",
      required: true,
      width: 14,
      options,
      optionsFor: (saved) =>
        options.filter(
          (o) => o.value === saved[OFFER.Activity] || !offered.has(o.value)
        ),
      // Typed, not picked from a list that jumps: a name the season doesn't have is offered as
      // 'Add "Drama" to activities' (UX pass 2026-11-10), as a choices sheet's Add does.
      addName: {
        to: t.pIn("Activity"),
        make: addActivity
      }
    },
    {
      fieldName: OFFER.Seats,
      label: t.p("Seats"),
      type: "seats",
      noLimitField: OFFER.NoSeatLimit,
      noLimitLabel: "No limit",
      min: 0,
      width: 10
    },
    {
      fieldName: OFFER.MinimumToRun,
      label: minimum,
      type: "number",
      min: 1,
      placeholder: "No minimum",
      width: 8.5
    },
    {
      fieldName: "who",
      label: "Who",
      type: "readonly",
      minWidth: 7,
      textFor: (saved) => {
        if (!saved.Id) return "";
        const ids = whoIds(activityOf(saved));
        return ids.length
          ? ids
              .map((id) => who.get(id))
              .filter((name) => name)
              .join(", ")
          : "Everyone";
      },
      exceptionFor: (saved) =>
        !!saved.Id && whoIds(activityOf(saved)).length > 0
    },
    {
      fieldName: "where",
      label: "Where",
      type: "readonly",
      width: 10,
      textFor: (saved) => {
        const activity = saved.Id && activityOf(saved);
        return (activity && locations.get(activity[ACTIVITY.Location])) || "";
      },
      exceptionFor: () => true
    },
    {
      fieldName: "linked",
      label: t.p("LinkedChoice"),
      type: "readonly",
      width: 10,
      textFor: (saved) => {
        return saved.Id ? linkedNames(setup, saved.Id).join(", ") : "";
      },
      exceptionFor: () => true
    }
  ];
}

/**
 * ELECT-7.4: the divisions, then the groups (with their division), as a recurring activity's
 * who (program whoOptions): { all, named with their program when there are several,
 * byProgram: program Id -> its own }.
 */
function electiveWhoOptions(programs, terms) {
  const t = terms;
  const many = programs.length > 1;
  const all = { divisions: [], groups: [] };
  const byProgram = new Map();
  programs.forEach((entry) => {
    const prefix = many ? `${entry.program.Name} · ` : "";
    const own = { divisions: [], groups: [] };
    const add = (kind, label, value) => {
      own[kind].push({ label, value });
      all[kind].push({ label: `${prefix}${label}`, value });
    };
    (entry.divisions || []).forEach((d) => {
      const none = !!d.division[FIELD.Division.NoDivision];
      if (!none) {
        add(
          "divisions",
          `${t.s("Division")}: ${d.division.Name}`,
          d.division.Id
        );
      }
      (d.groups || []).forEach((grp) => {
        add(
          "groups",
          none ? grp.Name : `${grp.Name} (${d.division.Name})`,
          grp.Id
        );
      });
    });
    byProgram.set(entry.program.Id, [...own.divisions, ...own.groups]);
  });
  return { all: [...all.divisions, ...all.groups], byProgram };
}
