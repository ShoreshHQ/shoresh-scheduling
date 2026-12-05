/**
 * How many cells a group, activity, or location already has in a week's Manual Build and
 * Generated Schedule drafts, so turning it off for that week can ask first (Shoresh desktop
 * ExclusionConfirmDialog.jsx: "Placed in N slots in <week>.", shown as "cells", the design guide's word). As on the desktop, a cell is one
 * time block of one group: an activity two blocks long counts two. A fixed or recurring
 * activity counts its own cells, as an activity does (WEEK-6.17). A location counts the cells of
 * the activities, fixed activities and recurring activities that use it. Versions and published schedules are not counted: they don't
 * change. Read in user mode: the days are listed first (their Ids and dates), then their text is
 * read a few at a time (ScheduleDayTexts), as GroupPlacements does. A day that can't be read, or
 * days past the reader's budget, are said, never counted as nothing (the question would be
 * missing; CORE-6.19).
 */
public with sharing class PlacedInWeeks {
  public class Placed {
    @AuraEnabled
    public Id target { get; set; }
    @AuraEnabled
    public Id week { get; set; }
    @AuraEnabled
    public Integer cells { get; set; }
  }

  /** For each week off asked about (target and week), the cells placed; only those above 0. */
  public static List<Placed> count(List<RunsIn.WeekOff> asks) {
    Set<Id> weekIds = new Set<Id>();
    Set<Id> locationIds = new Set<Id>();
    for (RunsIn.WeekOff ask : asks) {
      if (ask.target != null && ask.week != null) {
        weekIds.add(ask.week);
        if (ask.target.getSObjectType() == Location__c.SObjectType) {
          locationIds.add(ask.target);
        }
      }
    }
    return placedFor(asks, cellsByWeek(weekIds, locationsOf(locationIds)));
  }

  /** What is placed at these locations (activities, fixed and recurring ones): item -> location. */
  private static Map<Id, Id> locationsOf(Set<Id> locationIds) {
    Map<Id, Id> locationOf = new Map<Id, Id>();
    if (locationIds.isEmpty()) {
      return locationOf;
    }
    for (FixedActivity__c fixedItem : [
      SELECT Id, Location__c
      FROM FixedActivity__c
      WHERE Location__c IN :locationIds
      WITH USER_MODE
    ]) {
      locationOf.put(fixedItem.Id, fixedItem.Location__c);
    }
    for (RecurringActivity__c recurring : [
      SELECT Id, Location__c
      FROM RecurringActivity__c
      WHERE Location__c IN :locationIds
      WITH USER_MODE
    ]) {
      locationOf.put(recurring.Id, recurring.Location__c);
    }
    for (Activity__c activity : [
      SELECT Id, Location__c
      FROM Activity__c
      WHERE Location__c IN :locationIds
      WITH USER_MODE
    ]) {
      locationOf.put(activity.Id, activity.Location__c);
    }
    return locationOf;
  }

  /** week -> target -> cells, over the weeks' Manual Build and Generated Schedule drafts. */
  private static Map<Id, Map<Id, Integer>> cellsByWeek(
    Set<Id> weekIds,
    Map<Id, Id> locationOf
  ) {
    Tally tally = new Tally(locationOf);
    tally.read(
      [
        SELECT Id, Schedule__c, Date__c
        FROM ScheduleDay__c
        WHERE
          Schedule__r.Week__c IN :weekIds
          AND Schedule__r.Status__c = 'Draft'
          AND Schedule__r.Origin__c IN ('Manual', 'Generated')
        WITH USER_MODE
        ORDER BY Schedule__c, Date__c, Part__c
      ]
    );
    if (!tally.complete) {
      // Shoresh's own refusal (CORE-6.15): no support code.
      throw new SchedulingException(
        'Shoresh couldn\'t count every cell placed in these weeks. Turn them off a few weeks at a time.'
      );
    }
    return tally.byWeek;
  }

  /** Each day's cells, added to its week's counts; a day that can't be read is said. */
  private with sharing class Tally extends ScheduleDayTexts.Reader {
    private Map<Id, Id> locationOf;
    private Map<Id, Map<Id, Integer>> byWeek = new Map<Id, Map<Id, Integer>>();

    private Tally(Map<Id, Id> locationOf) {
      this.locationOf = locationOf;
    }

    public override void take(List<ScheduleDay__c> parts) {
      ScheduleDays.DayGrid day = gridOf(parts);
      if (day.grid == null) {
        throw new UnexplainedException(
          ErrorCodes.said(
            'Shoresh couldn\'t read a day of ' +
              parts[0].Schedule__r.Week__r.Name +
              '\'s schedules, so it can\'t say what is placed there.',
            'PlacedInWeeks: day ' + parts[0].Id + ': ' + day.problem
          )
        );
      }
      Id weekId = parts[0].Schedule__r.Week__c;
      if (!byWeek.containsKey(weekId)) {
        byWeek.put(weekId, new Map<Id, Integer>());
      }
      tally(day.grid, locationOf, byWeek.get(weekId));
    }
  }

  /** Each week off asked about whose target has cells placed that week. */
  private static List<Placed> placedFor(
    List<RunsIn.WeekOff> asks,
    Map<Id, Map<Id, Integer>> byWeek
  ) {
    List<Placed> result = new List<Placed>();
    for (RunsIn.WeekOff ask : asks) {
      Map<Id, Integer> counts = byWeek.get(ask.week);
      Integer cells = counts == null ||
        ask.target == null
        ? null
        : counts.get(ask.target);
      if (cells != null && cells > 0) {
        Placed placed = new Placed();
        placed.target = ask.target;
        placed.week = ask.week;
        placed.cells = cells;
        result.add(placed);
      }
    }
    return result;
  }

  /** Adds one day's cells to each group, activity, and location they belong to. */
  private static void tally(
    ScheduleGrid grid,
    Map<Id, Id> locationOf,
    Map<Id, Integer> counts
  ) {
    for (Integer g = 0; g < grid.groups.size(); g++) {
      Id groupId = asId(grid.groups[g].id);
      for (ScheduleGrid.Item item : ScheduleGridCells.itemsIn(grid, g)) {
        if (item == null) {
          continue;
        }
        add(counts, groupId);
        // An activity, fixed activity or recurring activity: its own cells, and its location's.
        if (item.kind == 'A' || item.kind == 'F' || item.kind == 'R') {
          Id itemId = asId(item.id);
          add(counts, itemId);
          add(counts, locationOf.get(itemId));
        }
      }
    }
  }

  private static void add(Map<Id, Integer> counts, Id target) {
    if (target != null) {
      counts.put(
        target,
        (counts.containsKey(target) ? counts.get(target) : 0) + 1
      );
    }
  }

  private static Id asId(String value) {
    try {
      return String.isBlank(value) ? null : Id.valueOf(value);
    } catch (Exception e) {
      return null;
    }
  }
}
