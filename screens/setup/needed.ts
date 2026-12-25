/**
 * What building a week still needs, and the sentence that says it (Shoresh desktop readiness.js,
 * `c/setupRules` stillNeeded and stillNeededSentence), and each setup menu item's mark (menuMarks).
 *
 * The order is the desktop's: weeks, program, divisions, groups, days, time blocks, activities.
 * Building waits for all of them (coordinator, 2026-10-17).
 */
import type { Setup } from "./setup.ts";
import type { SetupWords } from "./words.ts";

export type SetupScreen =
  "weeks" | "programs" | "divisions" | "groups" | "timeBlocks" | "activities";

export interface Needed {
  readonly screen: SetupScreen;
  readonly label: string;
}

/**
 * What a week still needs, in order; none when building can start. Divisions, groups, days and time
 * blocks are the chosen program's (the first one when none is chosen). A group in no division sits
 * in a division of its own, so groups alone satisfy Divisions.
 */
export function stillNeeded(
  setup: Setup,
  words: SetupWords,
  programId?: string
): Needed[] {
  const needed: Needed[] = [];
  const add = (screen: SetupScreen, label: string): void => {
    needed.push({ screen, label });
  };
  if (setup.weeks.length === 0) {
    add("weeks", words.p("Week"));
  }
  const program =
    setup.programs.find(({ id }) => id === programId) ?? setup.programs[0];
  if (program === undefined) {
    add("programs", words.p("Program"));
  } else {
    const divisions = setup.divisions.filter(
      ({ program: of }) => of === program.id
    );
    if (divisions.length === 0) {
      add("divisions", words.p("Division"));
    }
    // As on the desktop, groups are needed until there are some, units or not.
    if (
      divisions.every(
        ({ id }) => !setup.groups.some(({ division }) => division === id)
      )
    ) {
      add("groups", words.p("Group"));
    }
    if (program.days.length === 0) {
      add("programs", "Days");
    }
    if (!setup.timeBlocks.some(({ program: of }) => of === program.id)) {
      add("timeBlocks", words.p("TimeBlock"));
    }
  }
  if (setup.activities.length === 0) {
    add("activities", words.p("Activity"));
  }
  return needed;
}

export type SentencePart =
  | { readonly key: string; readonly text: string }
  | {
      readonly key: string;
      readonly link: true;
      readonly text: string;
      readonly screen: SetupScreen;
    };

/**
 * "One thing still needed before you can build the schedule: Bunks." or "3 things still needed
 * before you can build the schedule: Units, Bunks and Periods." as parts, each name a link to its
 * screen. No article is built from a camp word, so "a week" reads "the schedule". None needed: no
 * parts.
 */
export function stillNeededSentence(needed: readonly Needed[]): SentencePart[] {
  if (needed.length === 0) {
    return [];
  }
  const count =
    needed.length === 1 ? "One thing" : `${String(needed.length)} things`;
  const parts: SentencePart[] = [
    {
      key: "lead",
      text: `${count} still needed before you can build the schedule: `
    }
  ];
  needed.forEach((item, i) => {
    if (i > 0) {
      parts.push({
        key: `sep${String(i)}`,
        text: i === needed.length - 1 ? " and " : ", "
      });
    }
    parts.push({
      key: `link${String(i)}`,
      link: true,
      text: item.label,
      screen: item.screen
    });
  });
  parts.push({ key: "end", text: "." });
  return parts;
}

export type Mark = "needed" | "done";

/**
 * Each of these setup menu items' mark: "needed" when an area building needs is empty, "done" when
 * it has rows. An area a program owns is done only when every program has it, so the menu never
 * shows a tick on what a week still lists as needed. With no program yet, what a program owns
 * waits for it: only Programs is needed (word walk W6).
 */
export function menuMarks(setup: Setup): Partial<Record<SetupScreen, Mark>> {
  const { programs } = setup;
  const every = (
    test: (program: Setup["programs"][number]) => boolean
  ): boolean => programs.length > 0 && programs.every(test);
  const divisionsOf = (id: string): Setup["divisions"] =>
    setup.divisions.filter(({ program }) => program === id);
  const has: Record<SetupScreen, boolean> = {
    weeks: setup.weeks.length > 0,
    programs: every(({ days }) => days.length > 0),
    divisions: every(({ id }) => divisionsOf(id).length > 0),
    groups: every(({ id }) =>
      divisionsOf(id).some((division) =>
        setup.groups.some(({ division: held }) => held === division.id)
      )
    ),
    timeBlocks: every(({ id }) =>
      setup.timeBlocks.some(({ program }) => program === id)
    ),
    activities: setup.activities.length > 0
  };
  const ownedByAProgram = new Set<SetupScreen>([
    "divisions",
    "groups",
    "timeBlocks"
  ]);
  const marks: Partial<Record<SetupScreen, Mark>> = {};
  for (const screen of Object.keys(has) as SetupScreen[]) {
    if (has[screen]) {
      marks[screen] = "done";
    } else if (programs.length > 0 || !ownedByAProgram.has(screen)) {
      marks[screen] = "needed";
    }
  }
  return marks;
}
