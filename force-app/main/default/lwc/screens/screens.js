/**
 * The screens of the Shoresh page and the left-hand menu that reaches them, following Shoresh
 * desktop's sidebar (navSections.js): Roots (home), then Camp, then Activities & Events, then
 * Schedules: Generated Schedule and Manual Build (by name, as the desktop lists them: the two
 * are equal and the order means nothing), Elective seats, and Saved versions (key "schedules").
 * Section titles are the desktop's NAV_SECTIONS titles. At the foot, Settings, where the desktop
 * has its footer link: it holds only What Shoresh has learned for now (repo ADR 0023, Greg
 * 2026-10-28; the screen keeps its key, "learned"). Every label is in the camp's own words.
 *
 * The Schedules title is itself a doorway (wiki decision 61): it opens the season's weeks
 * (screen "scheduleWeeks"), each with Generated Schedule and Manual Build. The desktop draws that
 * title as a plain label (Sidebar.jsx, the pinned section); its nearest door is App.jsx's neutral
 * "schedule" entry, which picks neither route and offers both. The other titles stay plain.
 */
import { article, electiveSeatsTitle } from "c/terms";

// A screen the page's address may open (repo ADR 0018 choices 12 and 59: ?c__preview=electives,
// ?c__preview=electiveSeats; ADR 0017 choice 19: ?c__preview=bringInChoices; API-1.28:
// ?c__preview=schedules, a chat's link to a published week). The checks reach Bring in choices
// this way; the others are in the menu, so their address opens what the menu does. Nothing else
// is opened from the address.
const PREVIEWABLE = new Set([
  "electives",
  "bringInChoices",
  "electiveSeats",
  "schedules"
]);
// The only screens that open before there is a season; every other needs one first.
const WITHOUT_SEASON = new Set(["campWords", "learned"]);

/** The season menu's New Season and the form's Create Season, in the camp's own word (Camp Setup draws them, and Getting Started's step clicks them). */
export const newSeasonLabel = (t) => `New ${t.s("Season")}`;
export const createSeasonLabel = (t) => `Create ${t.s("Season")}`;

/** Each screen's name, in the camp's words. */
export function screenLabels(t) {
  return {
    roots: "Roots",
    weeks: t.p("Week"),
    programs: t.p("Program"),
    divisions: t.p("Division"),
    groups: t.p("Group"),
    timeBlocks: t.p("TimeBlock"),
    locations: t.p("Location"),
    staff: t.p("StaffMember"),
    campWords: "Camp Words",
    activities: t.p("Activity"),
    fixedActivities: t.p("FixedActivity"),
    recurringActivities: t.p("RecurringActivity"),
    specialEvents: t.p("SpecialEvent"),
    // The camp's word for electives too (wiki decision 66): "Chugim", "Chug spots".
    electives: t.p("Elective"),
    electiveSeats: electiveSeatsTitle(t),
    manualBuild: "Manual Build",
    generatedSchedule: "Generated Schedule",
    schedules: "Saved Versions",
    scheduleWeeks: "Schedules",
    import: "Import Last Year",
    learned: "Settings"
  };
}

const SECTIONS = [
  { key: "home", screens: ["roots"] },
  {
    key: "camp",
    title: () => "Camp",
    screens: [
      "weeks",
      "programs",
      "divisions",
      "groups",
      "timeBlocks",
      "locations",
      "staff",
      "campWords"
    ]
  },
  {
    key: "activities",
    title: (t) => `${t.p("Activity")} & Events`,
    screens: [
      "activities",
      "fixedActivities",
      "recurringActivities",
      "specialEvents",
      "electives"
    ]
  },
  {
    key: "schedules",
    title: () => "Schedules",
    door: "scheduleWeeks",
    screens: ["generatedSchedule", "manualBuild", "electiveSeats", "schedules"]
  },
  // At the foot of the menu, as the desktop's sidebar footer link (Sidebar.jsx): no title.
  // Settings, which opens straight onto What Shoresh has learned (repo ADR 0023).
  { key: "settings", foot: true, screens: ["learned"] }
];

/** Whether the screen can be opened now: a season exists (camp words and learned need none). */
export function canOpen(screen, hasSeason) {
  return hasSeason || WITHOUT_SEASON.has(screen);
}

/** The screen a page address may open ("electives", "bringInChoices", "electiveSeats", "schedules"), else null. */
export function previewScreen(name) {
  return PREVIEWABLE.has(name) ? name : null;
}

// The setup screens, in menu order (the Camp section, then Activities): each one's "next" button
// walks this list, so following the buttons and reading down the menu take the same path (desktop
// navSections.js SETUP_SCREEN_ORDER, SetupScreenShell.jsx).
const SETUP_ORDER = SECTIONS.filter(
  (section) => section.key === "camp" || section.key === "activities"
).flatMap((section) => section.screens);

/**
 * The setup screen after this one that can be opened now ({ key, label: "Bunks →" }), or null
 * for the last one and for screens that are not setup screens. The desktop's last setup screen
 * leads to a neutral schedule landing; Salesforce has none, and pointing at Generated Schedule
 * or Manual Build would pick one for the director, so the last setup screen has no next.
 */
export function nextScreen(screen, t, hasSeason) {
  const at = SETUP_ORDER.indexOf(screen);
  if (at < 0) {
    return null;
  }
  const next = SETUP_ORDER.slice(at + 1).find((key) => canOpen(key, hasSeason));
  return next ? { key: next, label: `${screenLabels(t)[next]} →` } : null;
}

// The words on each mark (Shoresh desktop Sidebar.jsx: "Done" on "✓"). The desktop's "!"
// (Needed) is the guide's bronze needs-a-look dot, its words on hover and read out (word walk W3).
const MARKS = {
  needed: { symbol: "", label: "Needs a look" },
  done: { symbol: "✓", label: "Done" },
  // A schedule whose week can be updated to match setup: the foot's mark, beside its entry too,
  // where it is seen without scrolling (coordinator call on the UI pass, 2026-11-10). Drawn as
  // words only: the only dot on a schedule screen is Publish's (CORE-6.14, Greg, 2026-12-26).
  changed: { symbol: "", label: "Changed since: setup" }
};

/** Why a screen can't open now, read with it ("Needs a Season"), or null. */
function whyClosed(screen, t, hasSeason) {
  return canOpen(screen, hasSeason)
    ? null
    : `Needs ${article(t.sIn("Season"))}`;
}

/**
 * The menu: sections, each with its items ({ key, label, disabled, reason, mark }). marks:
 * screen -> "needed" | "done" (setupRules.menuMarks) | "changed" (a schedule whose week can
 * be updated to match setup); mark is { kind, symbol, label }.
 * door: the screen a section's title opens ({ key, disabled, reason }), or null (a plain title).
 */
export function menuSections(t, hasSeason, marks = {}) {
  const labels = screenLabels(t);
  return SECTIONS.map((section) => ({
    key: section.key,
    title: section.title ? section.title(t) : null,
    foot: !!section.foot,
    door: section.door
      ? {
          key: section.door,
          disabled: !canOpen(section.door, hasSeason),
          reason: whyClosed(section.door, t, hasSeason)
        }
      : null,
    items: section.screens.map((screen) => {
      const disabled = !canOpen(screen, hasSeason);
      const kind = disabled ? null : marks[screen];
      return {
        key: screen,
        label: labels[screen],
        disabled,
        // Why it can't open, read with it (it stays in the tab order, so keyboard users hear it).
        reason: whyClosed(screen, t, hasSeason),
        mark: kind ? { kind, ...MARKS[kind] } : null
      };
    })
  }));
}

// The screens the menu opens folded on, to its icons (Greg, 2026-12-30): the Schedules section's
// doorway and screens. Every other screen opens with the full menu.
const FOLDED_ON = new Set(
  SECTIONS.filter((section) => section.key === "schedules").flatMap(
    (section) => [section.door, ...section.screens]
  )
);

/** Whether the menu opens folded to its icons on this screen (a schedule screen). */
export function opensFolded(screen) {
  return FOLDED_ON.has(screen);
}
