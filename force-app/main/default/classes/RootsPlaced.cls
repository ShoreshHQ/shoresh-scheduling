/**
 * Which of a season's schedules hold something placed (repo ADR 0020 choice 2): a week is "built"
 * on Roots only when a schedule of it has at least one placed cell, so a week generated and then
 * cleared with Start over (which keeps the draft) is not. A cell is placed when it holds anything
 * a person or the engine put there: an activity, a trip, an elective, a special day or event. The
 * fixed and recurring activities that starting a week lays down from setup do not count. One
 * query for all the schedules, read as a stream (never held whole), each schedule's days skipped
 * once it is known to hold something, so the cost does not grow with the number of weeks. Runs in
 * user mode.
 */
public with sharing class RootsPlaced {
  /** Kinds laid down from setup, not placed by anyone (ScheduleGrid: F fixed, R recurring). */
  private static final Set<String> FROM_SETUP = new Set<String>{ 'F', 'R' };

  /** The schedules, of those given, that hold at least one placed cell. */
  public static Set<Id> among(List<Schedule__c> schedules) {
    Set<Id> placed = new Set<Id>();
    Set<Id> ids = new Map<Id, Schedule__c>(schedules).keySet();
    if (ids.isEmpty()) {
      return placed;
    }
    for (ScheduleDay__c part : [
      SELECT Schedule__c, Grid__c
      FROM ScheduleDay__c
      WHERE Schedule__c IN :ids
      WITH USER_MODE
    ]) {
      if (!placed.contains(part.Schedule__c) && holds(part.Grid__c)) {
        placed.add(part.Schedule__c);
      }
    }
    return placed;
  }

  /** Whether one saved day (or part of one, each part a whole grid of its own) has a placed cell. A blank one has none; one that can't be read has. */
  @TestVisible
  private static Boolean holds(String text) {
    // A day with no grid text holds nothing (a blank is not something saved).
    if (String.isBlank(text)) {
      return false;
    }
    ScheduleGrid grid;
    try {
      grid = ScheduleGrid.fromText(text);
    } catch (Exception e) {
      // Something was saved there; its own screen says why it can't be read.
      return true;
    }
    for (List<String> row : grid.rows) {
      for (String cell : row) {
        if (String.isBlank(cell) || cell == ScheduleGrid.CARRIES_ON) {
          continue;
        }
        Integer at = Integer.valueOf(cell) - 1;
        if (at >= 0 && at < grid.items.size()) {
          if (!FROM_SETUP.contains(grid.items[at].kind)) {
            return true;
          }
        }
      }
    }
    return false;
  }
}
