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

  /**
   * How an item of a kind placed by someone starts in the stored text ([kind, id, name]: the quote
   * inside a name is escaped, so these cannot come from one). Of ScheduleGridRules' kinds, all but
   * F and R.
   */
  private static final List<String> PLACED_KINDS = new List<String>{
    '["A"',
    '["E"',
    '["D"',
    '["S"',
    '["T"'
  };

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

  /**
   * Whether one saved day (or part of one, each part a whole grid of its own) has a placed cell. A
   * blank one has none; one that can't be read has. Read as plain JSON, not through ScheduleGrid
   * (whose checks of every cell cost about twelve times as much): which items are not from setup,
   * and only then whether a cell names one. The format is ScheduleGrid.toText's: items under "i"
   * as [kind, id, name], rows under "r" as comma-joined cells (empty, an item's 1-based number, or ^).
   */
  @TestVisible
  private static Boolean holds(String text) {
    // A day with no grid text holds nothing (a blank is not something saved).
    if (String.isBlank(text)) {
      return false;
    }
    // The quick answer, for the many days where only what setup lays down is there: the text names
    // no item of a placed kind, so there is nothing to parse (a full parse of every day cost over
    // 10 ms each on a camp's size, measured on the test org).
    // Text that is not shaped like a grid is not given the quick answer: it is unreadable below.
    Boolean mayHold =
      !(text.startsWith('{') &&
      text.endsWith('}') &&
      text.contains('"i":[') &&
      text.contains('"r":['));
    for (String mark : PLACED_KINDS) {
      mayHold = mayHold || text.contains(mark);
    }
    if (!mayHold) {
      return false;
    }
    Set<String> placedItems = new Set<String>();
    List<Object> rows;
    try {
      Map<String, Object> raw = (Map<String, Object>) JSON.deserializeUntyped(
        text
      );
      Integer at = 0;
      for (Object item : (List<Object>) raw.get('i')) {
        at++;
        if (!FROM_SETUP.contains(String.valueOf(((List<Object>) item)[0]))) {
          placedItems.add(String.valueOf(at));
        }
      }
      if (placedItems.isEmpty()) {
        return false;
      }
      rows = (List<Object>) raw.get('r');
    } catch (Exception e) {
      // Something was saved there; its own screen says why it can't be read.
      return true;
    }
    for (Object row : rows) {
      for (String cell : String.valueOf(row).split(',')) {
        if (placedItems.contains(cell)) {
          return true;
        }
      }
    }
    return false;
  }
}
