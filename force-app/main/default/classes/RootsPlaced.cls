/**
 * Which of a season's schedules hold something placed (repo ADR 0020 choice 2): a week is "built"
 * on Roots only when a schedule of it has at least one placed cell, so a week generated and then
 * cleared with Start over (which keeps the draft) is not. A cell is placed when it holds anything
 * a person or the engine put there: an activity, a trip, a special day or event. What starting a
 * week lays down from setup (fixed and recurring activities, elective sets) does not count. One
 * query for all the schedules, read as a stream (never held whole), each schedule's days skipped
 * once it is known to hold something, so the cost does not grow with the number of weeks. Runs in
 * user mode.
 */
public with sharing class RootsPlaced {
  /**
   * Kinds a fresh week has laid down from setup, not placed by anyone: F fixed and R recurring
   * activities (BlankDay) and E elective sets (ElectiveSetPlacing places each at its time).
   */
  @TestVisible
  private static final Set<String> FROM_SETUP = new Set<String>{
    'F',
    'R',
    'E'
  };

  /** Kinds someone puts there: A activity, D special day, S special event, T trip. */
  @TestVisible
  private static final Set<String> PLACED = new Set<String>{
    'A',
    'D',
    'S',
    'T'
  };

  /**
   * How an item of a placed kind starts in the stored text ([kind, id, name]: a quote inside a name
   * is escaped, so these cannot come from one), for the quick answer in holds().
   */
  private static final List<String> PLACED_MARKS = placedMarks();

  private static List<String> placedMarks() {
    List<String> marks = new List<String>();
    for (String kind : PLACED) {
      marks.add('["' + kind + '"');
    }
    return marks;
  }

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
    return mayHold(text) && holdsCell(text);
  }

  /**
   * The quick look, for the many days where only what setup lays down is there: false when the
   * text names no item of a placed kind, so there is nothing to parse (a full parse of every day
   * cost over 10 ms each on a camp's size, measured on the test org). Text that is not shaped like
   * a grid is never given this answer: it is unreadable, and holdsCell says so.
   */
  private static Boolean mayHold(String text) {
    if (!isShapedLikeAGrid(text)) {
      return true;
    }
    for (String mark : PLACED_MARKS) {
      if (text.contains(mark)) {
        return true;
      }
    }
    return false;
  }

  private static Boolean isShapedLikeAGrid(String text) {
    return text.startsWith('{') &&
      text.endsWith('}') &&
      text.contains('"i":[') &&
      text.contains('"r":[');
  }

  /** The cell-by-cell read: a row names an item of a placed kind. Text that can't be read counts. */
  private static Boolean holdsCell(String text) {
    Set<String> placedItems = new Set<String>();
    List<Object> rows;
    try {
      Map<String, Object> raw = (Map<String, Object>) JSON.deserializeUntyped(
        text
      );
      placedItems = placedItemsOf((List<Object>) raw.get('i'));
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

  /** The 1-based numbers of the items of a placed kind. */
  private static Set<String> placedItemsOf(List<Object> items) {
    Set<String> numbers = new Set<String>();
    Integer at = 0;
    for (Object item : items) {
      at++;
      if (PLACED.contains(String.valueOf(((List<Object>) item)[0]))) {
        numbers.add(String.valueOf(at));
      }
    }
    return numbers;
  }
}
