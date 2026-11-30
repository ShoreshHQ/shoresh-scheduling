/**
 * INGEST-1.12: whether an import's plan holds only values a setup screen would accept, so a plan
 * the screen never makes (a screen bug, a hand-made AI call) writes nothing: whole numbers in
 * their fields' ranges, a name on every new named record, real days of the week, time blocks whose
 * times run forward, no key twice in a list, and every remembered answer with its question and an
 * answer. ImportPlan refuses any other plan as unreadable.
 */
public with sharing class ImportPlanCheck {
  // The whole numbers an entry may carry, each from its least value to the most its field holds.
  private static final Map<String, List<Integer>> RANGE = new Map<String, List<Integer>>{
    'length' => new List<Integer>{ 1, 99 },
    'min' => new List<Integer>{ 0, 99 },
    'max' => new List<Integer>{ 0, 99 },
    'groupsAtOnce' => new List<Integer>{ 1, 999 },
    'groupsThatFit' => new List<Integer>{ 1, 9999 },
    'earlyBlocks' => new List<Integer>{ 1, 99 },
    'sortOrder' => new List<Integer>{ 0, 9999 }
  };
  // The lists whose new entries are records named on a setup screen.
  private static final List<String> NAMED = new List<String>{
    'programs',
    'timeBlocks',
    'divisions',
    'groups',
    'locations',
    'activities',
    'fixedActivities',
    'recurringActivities',
    'electiveSets',
    'versions',
    'specialDays'
  };
  // The lists whose entries tick days of the week.
  private static final Set<String> WITH_DAYS = new Set<String>{
    'programs',
    'recurringActivities',
    'electiveSets'
  };
  private static final Pattern CLOCK = Pattern.compile(
    '([01]?[0-9]|2[0-4]):[0-5][0-9]'
  );

  /** Whether every entry of the plan holds only what a setup screen would accept. */
  public static Boolean readsAsSent(ImportPlan plan) {
    for (String listName : NAMED) {
      Set<String> keys = new Set<String>();
      for (ImportPlan.Entry entry : plan.entries(listName)) {
        String key = entry.key();
        if (!fits(listName, entry) || (key != null && !keys.add(key))) {
          return false;
        }
      }
    }
    for (ImportPlan.Entry entry : plan.entries('remember')) {
      if (String.isBlank(entry.key()) || entry.text('answer') == null) {
        return false;
      }
    }
    return true;
  }

  /**
   * The name of a time block the plan ends at midnight ("24:00"), or null. A time block's end is a
   * time of day, so midnight would be saved as 00:00, before the block starts; ImportPlan refuses
   * such a plan plainly instead.
   */
  public static String endingAtMidnight(ImportPlan plan) {
    for (ImportPlan.Entry entry : plan.entries('timeBlocks')) {
      if (minutesOf(entry.text('end')) == 24 * 60) {
        String name = entry.text('name');
        return String.isBlank(name) ? 'A time block' : '“' + name + '”';
      }
    }
    return null;
  }

  private static Boolean fits(String listName, ImportPlan.Entry entry) {
    return wholeNumbersFit(entry) &&
      (!entry.isNew() || String.isNotBlank(entry.text('name'))) &&
      (!WITH_DAYS.contains(listName) || daysAreReal(entry)) &&
      (listName != 'timeBlocks' || timesRunForward(entry));
  }

  /** Every whole number it carries is whole and in its field's range. */
  private static Boolean wholeNumbersFit(ImportPlan.Entry entry) {
    for (String name : RANGE.keySet()) {
      Object value = entry.value(name);
      if (value != null && !inRange(value, RANGE.get(name))) {
        return false;
      }
    }
    return true;
  }

  private static Boolean inRange(Object value, List<Integer> range) {
    return value instanceof Integer &&
      (Integer) value >= range[0] &&
      (Integer) value <= range[1];
  }

  /** Every day it ticks is a day of the week ("Monday"). */
  private static Boolean daysAreReal(ImportPlan.Entry entry) {
    Object value = entry.value('days');
    if (value == null) {
      return true;
    }
    if (!(value instanceof List<Object>)) {
      return false;
    }
    for (Object day : (List<Object>) value) {
      if (!SetTimePlan.WEEKDAYS.contains(String.valueOf(day))) {
        return false;
      }
    }
    return true;
  }

  /**
   * Its start and end, when given, are clock times ("09:00"), the end after the start; a block
   * ending at midnight ends at "24:00", as the screen writes it.
   */
  private static Boolean timesRunForward(ImportPlan.Entry entry) {
    if (!entry.has('start') && !entry.has('end')) {
      return true;
    }
    Integer start = minutesOf(entry.text('start'));
    Integer ending = minutesOf(entry.text('end'));
    return start != null && start < 24 * 60 && ending != null && ending > start;
  }

  /** Minutes after midnight of a clock time, "24:00" the most; null for anything else. */
  private static Integer minutesOf(String value) {
    if (value == null || !CLOCK.matcher(value).matches()) {
      return null;
    }
    List<String> parts = value.split(':');
    Integer minutes =
      Integer.valueOf(parts[0]) * 60 + Integer.valueOf(parts[1]);
    return minutes <= 24 * 60 ? minutes : null;
  }
}
