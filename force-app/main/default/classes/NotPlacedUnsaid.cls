/**
 * What a day saved with a time block or group twice had no room for (ScheduleGridJoins) is listed
 * whenever it is opened, until the day is saved again, joined. A person sees the list on the
 * screen they save from; an AI may change a week it never read. So this keeps, for one request,
 * the lines of the days it read and then saved over, and the change's answer says them
 * (AgentRequest; CORE-6.1).
 */
public with sharing class NotPlacedUnsaid {
  // By schedule or special day or event, then day (null for a special one's own schedule).
  private static Map<Id, Map<Date, List<String>>> readOf = new Map<Id, Map<Date, List<String>>>();
  private static List<String> unsaid = new List<String>();
  private static Set<String> said = new Set<String>();

  /** Days read, of a schedule or a special day or event; almost always with nothing to keep. */
  public static void wereRead(Id ownerId, List<ScheduleDays.DayGrid> days) {
    for (ScheduleDays.DayGrid day : days) {
      if (!day.leftOut.isEmpty()) {
        if (!readOf.containsKey(ownerId)) {
          readOf.put(ownerId, new Map<Date, List<String>>());
        }
        readOf.get(ownerId)
          .put(day.day, ScheduleGridJoins.said(day.leftOut, day.day));
      }
    }
  }

  /** What the schedule's days had no room for, as read in this request; they still hold it. */
  public static List<String> of(Id ownerId) {
    List<String> lines = new List<String>();
    if (readOf.containsKey(ownerId)) {
      for (List<String> each : readOf.get(ownerId).values()) {
        lines.addAll(each);
      }
    }
    return lines;
  }

  /** A day saved over, or gone: what it had no room for is stored nowhere now. */
  public static void isGone(Id ownerId, Date day) {
    if (readOf.containsKey(ownerId)) {
      unsaid.addAll(readOf.get(ownerId).remove(day) ?? new List<String>());
    }
  }

  /**
   * Lines the change's own answer says. Called as it answers, never for its question, which the
   * answer doesn't repeat.
   */
  public static void areSaid(List<String> lines) {
    said.addAll(lines);
  }

  /** A change's answer with what it doesn't say yet; asked once, for one change. */
  public static String addedTo(String answer) {
    List<String> lines = new List<String>();
    for (String line : unsaid) {
      if (!said.contains(line)) {
        lines.add(line);
      }
    }
    forget();
    return lines.isEmpty()
      ? answer
      : answer +
        ' Not placed before this change, the cell was taken: ' +
        String.join(lines, '; ') +
        '.';
  }

  /** Before a change: nothing read or saved yet. */
  public static void forget() {
    readOf.clear();
    unsaid.clear();
    said.clear();
  }
}
