/**
 * What a season's week has as published (PUB; API-6.2), for the group and activity schedules
 * going out: each group's things, day by day, from each program's published schedule of the
 * week. Publish makes that schedule as a copy no one edits after, so drafts and versions are
 * never read (API-4.5).
 *
 * The published schedules are found in user mode, so a key reaches only seasons and programs
 * shared with it. Their days are then read in system mode on purpose: a key is given no access to
 * schedule days at all, so it can never read a draft's days through Salesforce's own API, and
 * only the days of schedules it found published are read here.
 */
public with sharing class OutgoingPublished {
  /** One thing a group does: one or more time blocks in a row. */
  public class Thing {
    public Date day;
    public String groupName;
    public String groupId;
    public String block;
    public String startTime;
    public String endTime;
    public String activity;
  }

  /** Every group's things in the week, day by day, or refused when nothing in it is published. */
  public static List<Thing> of(Season__c season, String week) {
    List<Id> published = publishedIn(season, week);
    Map<Date, Map<Id, List<ScheduleDay__c>>> parts = partsOf(published);
    // The days a special day replaced when each schedule was published (API-6.5).
    Map<Id, Map<Date, ScheduleSpecials.Special>> replaced = SpecialsCarried.daysGoingOut(
      published
    );
    List<Date> days = new List<Date>(parts.keySet());
    days.sort();
    List<Thing> things = new List<Thing>();
    for (Date day : days) {
      for (Id scheduleId : published) {
        if (parts.get(day).containsKey(scheduleId)) {
          ScheduleDays.DayGrid regular = ScheduleDays.readDay(
            day,
            parts.get(day).get(scheduleId)
          );
          ScheduleSpecials.Special special = replaced.get(scheduleId).get(day);
          if (special == null) {
            addDay(regular, things);
          } else {
            OutgoingSpecialDay.add(special, regular, things);
          }
        }
      }
    }
    return things;
  }

  /** Each day's parts, by schedule in program order, then by day. */
  private static Map<Date, Map<Id, List<ScheduleDay__c>>> partsOf(
    List<Id> published
  ) {
    Map<Date, Map<Id, List<ScheduleDay__c>>> parts = new Map<Date, Map<Id, List<ScheduleDay__c>>>();
    for (ScheduleDay__c part : [
      SELECT
        Schedule__c,
        Date__c,
        Part__c,
        Grid__c,
        GridFormatVersion__c,
        Revision__c
      FROM ScheduleDay__c
      WHERE Schedule__c IN :published
      WITH SYSTEM_MODE
      ORDER BY Date__c, Part__c
    ]) {
      if (!parts.containsKey(part.Date__c)) {
        parts.put(part.Date__c, new Map<Id, List<ScheduleDay__c>>());
      }
      Map<Id, List<ScheduleDay__c>> bySchedule = parts.get(part.Date__c);
      if (!bySchedule.containsKey(part.Schedule__c)) {
        bySchedule.put(part.Schedule__c, new List<ScheduleDay__c>());
      }
      bySchedule.get(part.Schedule__c).add(part);
    }
    return parts;
  }

  /**
   * The week's published schedules the user can see, in program order as the screens and the AI's
   * week view (AgentWeekView) put them, a program with no order last (DIV-1.4: the AI's reads are
   * matched to that view); refused when none.
   */
  private static List<Id> publishedIn(Season__c season, String week) {
    Week__c named = OutgoingRows.weekIn(season, week);
    List<Id> published = new List<Id>();
    for (Schedule__c schedule : [
      SELECT Id, Week__c
      FROM Schedule__c
      WHERE
        Program__r.Season__c = :season.Id
        AND Status__c = :SchedulePublish.PUBLISHED
      WITH USER_MODE
      ORDER BY
        Program__r.SortOrder__c NULLS LAST,
        Program__r.Name,
        Program__c,
        Id
      LIMIT 1000
    ]) {
      // The week found, never a look-alike of it (FoundByName).
      if (schedule.Week__c == named.Id) {
        published.add(schedule.Id);
      }
    }
    if (published.isEmpty()) {
      throw new SchedulingException(notPublished(season, named.Name));
    }
    return published;
  }

  /**
   * "Nothing in Week 1 of Summer 2026 is published yet." naming the season used, and the camp's
   * other seasons in the season picker (not archived) where a week of that name is published, so
   * no one has to guess (API-1.25). Another camp's season is never named: each camp is its own.
   */
  public static String notPublished(Season__c season, String week) {
    // Which seasons are the camp's own and in the season picker, read in system mode on purpose:
    // a connection is given no access to a season's camp or Archived, and only narrows which of
    // the seasons it can see (the user-mode query below) are named; nothing more is shown.
    Id campId = [
      SELECT Camp__c
      FROM Season__c
      WHERE Id = :season.Id
      WITH SYSTEM_MODE
    ]
    .Camp__c;
    Set<Id> live = new Map<Id, Season__c>(
        [
          SELECT Id
          FROM Season__c
          WHERE Camp__c = :campId AND Archived__c = FALSE AND Id != :season.Id
          WITH SYSTEM_MODE
        ]
      )
      .keySet();
    Set<String> elsewhere = new Set<String>();
    for (Schedule__c schedule : [
      SELECT Week__r.Name, Program__r.Season__r.Name
      FROM Schedule__c
      WHERE
        Status__c = :SchedulePublish.PUBLISHED
        AND Program__r.Season__c IN :live
      WITH USER_MODE
      ORDER BY Program__r.Season__r.Name
      LIMIT 1000
    ]) {
      if (OutgoingRows.sameWeek(schedule.Week__r.Name, week)) {
        elsewhere.add(schedule.Program__r.Season__r.Name);
      }
    }
    return 'Nothing in ' +
      week +
      ' of ' +
      season.Name +
      ' is published yet.' +
      (elsewhere.isEmpty()
        ? ''
        : ' ' +
          week +
          ' is published in: ' +
          String.join(new List<String>(elsewhere), ', ') +
          '.') +
      ' Schedules go out once a week is published.';
  }

  public static String unreadable(Date day) {
    return 'The published schedule for ' +
      day.format() +
      ' can\'t be read, so this week can\'t go out. Publish the week again.';
  }

  public static void addDay(ScheduleDays.DayGrid day, List<Thing> things) {
    // Shown, never hidden: a day that can't be read stops the week going out without it.
    if (day.grid == null) {
      throw new SchedulingException(unreadable(day.day));
    }
    ScheduleGrid grid = day.grid;
    for (Integer g = 0; g < grid.groups.size(); g++) {
      Thing open = null;
      for (Integer b = 0; b < grid.blocks.size(); b++) {
        if (ScheduleGridCells.carriesOn(grid, g, b) && open != null) {
          open.endTime = grid.blocks[b].endTime;
          continue;
        }
        open = null;
        ScheduleGrid.Item item = ScheduleGridCells.itemAt(grid, g, b);
        if (item == null) {
          continue;
        }
        open = new Thing();
        open.day = day.day;
        open.groupName = grid.groups[g].name;
        open.groupId = grid.groups[g].id;
        open.block = grid.blocks[b].name;
        open.startTime = grid.blocks[b].startTime;
        open.endTime = grid.blocks[b].endTime;
        open.activity = item.name;
        things.add(open);
      }
    }
  }
}
