/**
 * The week's ticket (ADR 0005 §9): each day's revision as one line ("2026-06-29:3,2026-06-30:1"),
 * what a screen or agent was shown, so a change to the week can tell whether anyone saved a day
 * since. Its stamp, whether the week is still as seen for each kind of change, and the ticket a
 * write leaves.
 *
 * What a ticket that wasn't sent means is the kind of change's, never the caller's (Change).
 */
public with sharing class WeekTickets {
  /** The days' ticket: each day's revision, in the order given ('' for no days). */
  public static String stamp(List<ScheduleDays.DayGrid> days) {
    List<String> parts = new List<String>();
    for (ScheduleDays.DayGrid day : days) {
      parts.add(String.valueOf(day.day) + ':' + day.revision);
    }
    return String.join(parts, ',');
  }

  /**
   * The ticket after a write: each day at the revision the write gave it (written, as
   * ScheduleDaySaves.write returns it), or as read when the write left it alone.
   */
  public static String afterWrite(
    List<ScheduleDays.DayGrid> read,
    Map<Date, Integer> written
  ) {
    List<ScheduleDays.DayGrid> next = new List<ScheduleDays.DayGrid>();
    for (ScheduleDays.DayGrid day : read) {
      ScheduleDays.DayGrid now = new ScheduleDays.DayGrid();
      now.day = day.day;
      now.revision = written.containsKey(day.day)
        ? written.get(day.day)
        : day.revision;
      next.add(now);
    }
    return stamp(next);
  }

  /**
   * The kinds of change to a week, each with what a ticket not sent (null) or sent blank means.
   */
  public enum Change {
    /**
     * A screen's save of its copy of the week's days (Generated Schedule's save, a hand edit):
     * none sent is the ticket of a week with no days; capitals count.
     */
    SAVE,
    /**
     * A change that takes the whole week as it is now, not a screen's copy of it: Publish, and
     * also Restore, Update to match setup and Apply to other weeks. None sent is never as seen;
     * sent empty is a week with no days; capitals are ignored (Apex's == on text).
     */
    WHOLE_WEEK,
    /**
     * A preview read again (Apply to other weeks' own): none sent is not known, so not checked
     * (a preview changes nothing); otherwise as WHOLE_WEEK.
     */
    PREVIEW,
    /**
     * A lock or unlock, or a change the AI makes (LOCK-4.7): it must say what it saw, so none
     * sent, or blank, is never as seen, not even on a week with no days; capitals count.
     */
    LOCK_OR_AI
  }

  /** Whether the week (now: its stamp, or text made from stamps) is still as the ticket says. */
  public static Boolean stillAsSeen(Change change, String now, String ticket) {
    switch on change {
      when SAVE {
        return (ticket ?? '').equals(now);
      }
      when LOCK_OR_AI {
        return SeenSaves.stamp(now, ticket);
      }
      when PREVIEW {
        return ticket == null || now == ticket;
      }
      when WHOLE_WEEK {
        return now == ticket;
      }
    }
    throw new IllegalArgumentException('Say which kind of change this is.');
  }
}
