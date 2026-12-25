/**
 * Reads a schedule's days (ScheduleDay__c), each one grid in one or more parts, joined. A day
 * that cannot be read says why instead; one saved with a time block or group twice is read with
 * each once (ScheduleGridJoins). Saving is ScheduleDaySaves. Runs in user mode.
 */
public with sharing class ScheduleDays {
  // Why a saved day or plan can't be read, in the camp's words (a newer Shoresh's is said as it is).
  public static final String DAMAGED = 'what was saved for it is damaged';
  private static final String NEWER = 'it was saved by a newer version of Shoresh';

  /** One day as read: its grid, or why it could not be read. */
  public class DayGrid {
    public Date day;
    public Integer revision;
    public ScheduleGrid grid;
    public String problem;
    // The day's rainy-day marks as stored (RainMarks), when it was read with them.
    public List<String> rain = new List<String>();
    // What its joined cells had no room for (ScheduleGridJoins); almost always nothing.
    public List<ScheduleGridJoins.LeftOut> leftOut = new List<ScheduleGridJoins.LeftOut>();
  }

  /** What the days' joined cells had no room for, a line each: "Art · Bunk 3 · Monday · Morning". */
  public static List<String> notPlaced(List<DayGrid> days) {
    List<String> lines = new List<String>();
    for (DayGrid day : days) {
      lines.addAll(ScheduleGridJoins.said(day.leftOut, day.day));
    }
    return lines;
  }

  /** Those lines as a sentence after an answer (" Not placed, the cell was taken: ..."); '' for none. */
  public static String notPlacedSaid(List<String> lines) {
    NotPlacedUnsaid.areSaid(lines);
    return lines.isEmpty()
      ? ''
      : ' Not placed, the cell was taken: ' + String.join(lines, '; ') + '.';
  }

  /** The schedule's days, in date order. */
  public static List<DayGrid> read(Id scheduleId) {
    return read(new Set<Id>{ scheduleId }).get(scheduleId);
  }

  /**
   * Several schedules' days from one query: each schedule's days in date order, read exactly as
   * read(scheduleId) reads them (a schedule with no days has an empty list).
   */
  public static Map<Id, List<DayGrid>> read(Set<Id> scheduleIds) {
    Map<Id, Map<Date, List<ScheduleDay__c>>> partsBySchedule = new Map<Id, Map<Date, List<ScheduleDay__c>>>();
    for (Id scheduleId : scheduleIds) {
      partsBySchedule.put(scheduleId, new Map<Date, List<ScheduleDay__c>>());
    }
    if (scheduleIds.isEmpty()) {
      return new Map<Id, List<DayGrid>>();
    }
    DayWords.useSeasonOf(new List<Id>(scheduleIds)[0]);
    for (ScheduleDay__c part : [
      SELECT
        Schedule__c,
        Date__c,
        Part__c,
        Grid__c,
        GridFormatVersion__c,
        Revision__c,
        RainyDay__c
      FROM ScheduleDay__c
      WHERE Schedule__c IN :scheduleIds
      WITH USER_MODE
      ORDER BY Date__c, Part__c
    ]) {
      Map<Date, List<ScheduleDay__c>> partsByDay = partsBySchedule.get(
        part.Schedule__c
      );
      if (!partsByDay.containsKey(part.Date__c)) {
        partsByDay.put(part.Date__c, new List<ScheduleDay__c>());
      }
      partsByDay.get(part.Date__c).add(part);
    }
    Map<Id, List<DayGrid>> out = new Map<Id, List<DayGrid>>();
    for (Id scheduleId : partsBySchedule.keySet()) {
      out.put(scheduleId, daysFrom(partsBySchedule.get(scheduleId)));
      NotPlacedUnsaid.wereRead(scheduleId, out.get(scheduleId));
    }
    return out;
  }

  private static List<DayGrid> daysFrom(
    Map<Date, List<ScheduleDay__c>> partsByDay
  ) {
    List<Date> dates = new List<Date>(partsByDay.keySet());
    dates.sort();
    List<DayGrid> days = new List<DayGrid>();
    for (Date day : dates) {
      DayGrid read = readDay(day, partsByDay.get(day));
      if (read.grid != null) {
        read.rain = RainMarks.read(partsByDay.get(day)[0].RainyDay__c);
      }
      days.add(read);
    }
    return days;
  }

  /** One day from its parts (Part__c order), or why it could not be read. */
  public static DayGrid readDay(Date day, List<ScheduleDay__c> parts) {
    DayGrid result = new DayGrid();
    result.day = day;
    List<String> texts = new List<String>();
    try {
      if (parts[0].Revision__c == null) {
        throw new ScheduleGridRules.GridException('it has no revision');
      }
      result.revision = parts[0].Revision__c.intValue();
      for (Integer i = 0; i < parts.size(); i++) {
        checkPart(parts[i], i, result.revision);
        texts.add(parts[i].Grid__c);
      }
      ScheduleGrid grid = ScheduleGridParts.join(texts);
      result.leftOut = ScheduleGridJoins.join(grid);
      result.grid = grid;
    } catch (ScheduleGridRules.GridException e) {
      result.problem = plainWhy(e.getMessage());
    }
    return result;
  }

  /**
   * The reason as a director or their AI hears it: never the grid's own rule ("item 3 points at
   * nothing", "its parts were not all saved together").
   */
  private static String plainWhy(String rule) {
    return NEWER.equals(rule) ? NEWER : DAMAGED;
  }

  private static void checkPart(
    ScheduleDay__c part,
    Integer index,
    Integer revision
  ) {
    if (
      !ScheduleGridLocks.READABLE.contains(
        part.GridFormatVersion__c?.intValue()
      )
    ) {
      throw new ScheduleGridRules.GridException(NEWER);
    }
    if (part.Part__c != index + 1 || part.Revision__c != revision) {
      throw new ScheduleGridRules.GridException(
        'its parts were not all saved together'
      );
    }
  }
}
