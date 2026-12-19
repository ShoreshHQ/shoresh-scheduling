/**
 * ELECT-5.13: other programs' groups at the places an elective run's bunks use, at the set's
 * times, for Finalize's double-booked check (ElectivePlaceClashes), counted as the build screens'
 * dots count them: OtherProgramUse (their published schedule, else their fixed and recurring
 * activities where setup puts them, at their own clock times), the most there at any one moment
 * of the time block (c/engine otherPrograms), with what they do there by name. One query
 * when the season has no other program, else eight. In user mode.
 */
public with sharing class ElectivePlaceOthers {
  // slot -> the day and its time block's start and end ("09:00"), as the day's grid has them.
  private Map<String, Date> dayBySlot = new Map<String, Date>();
  private Map<String, List<String>> clockBySlot = new Map<String, List<String>>();
  // slot -> place -> what other programs are doing there then, by name.
  @TestVisible
  private Map<String, Map<Id, List<String>>> othersBySlot = new Map<String, Map<Id, List<String>>>();

  /** A slot of the set's, with its day and its time block as the day's grid has it. */
  public void slotAt(String slot, Date day, ScheduleGrid.Block block) {
    dayBySlot.put(slot, day);
    clockBySlot.put(slot, new List<String>{ block.startTime, block.endTime });
  }

  /** ", in use by Archery" for a place at a slot other programs use; nothing otherwise. */
  public String inUseBy(String slot, Id place) {
    Map<Id, List<String>> there = othersBySlot.get(slot);
    List<String> names = there == null ? null : there.get(place);
    return names == null || names.isEmpty()
      ? ''
      : ', in use by ' + String.join(names, ', ');
  }

  /**
   * Adds other programs' groups to counts (slot -> place -> groups) at places this run's bunks
   * use, during each of the set's times. run: Season__c, Schedule__r.Program__c and Week__c.
   */
  public void addTo(Map<String, Map<Id, Integer>> counts, ElectiveRun__c run) {
    if (counts.isEmpty()) {
      return;
    }
    Id programId = run.Schedule__r.Program__c;
    Id seasonId = run.Season__c;
    if (
      [
        SELECT COUNT()
        FROM Program__c
        WHERE Season__c = :seasonId AND Id != :programId
        WITH USER_MODE
      ] == 0
    ) {
      return;
    }
    Id weekId = run.Schedule__r.Week__c;
    List<Week__c> weeks = [
      SELECT Id, StartDate__c, EndDate__c
      FROM Week__c
      WHERE Id = :weekId
      WITH USER_MODE
    ];
    if (weeks.isEmpty()) {
      return;
    }
    List<OtherProgramUse.Entry> entries = new OtherProgramUse(
        weeks[0],
        OtherProgramUse.exceptionsOf(weekId)
      )
      .read(
        new Program__c(Id = programId, Season__c = seasonId),
        [
          SELECT Id, Name, Location__c
          FROM Activity__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
        ]
      );
    // By day, so each of the set's times looks only at its own day's entries.
    Map<Date, List<OtherProgramUse.Entry>> byDay = new Map<Date, List<OtherProgramUse.Entry>>();
    for (OtherProgramUse.Entry entry : entries) {
      if (!byDay.containsKey(entry.dateValue)) {
        byDay.put(entry.dateValue, new List<OtherProgramUse.Entry>());
      }
      byDay.get(entry.dateValue).add(entry);
    }
    for (String slot : counts.keySet()) {
      List<OtherProgramUse.Entry> sameDay = byDay.get(dayBySlot.get(slot));
      if (sameDay != null) {
        addAt(slot, counts.get(slot), sameDay);
      }
    }
  }

  @TestVisible
  private void addAt(
    String slot,
    Map<Id, Integer> here,
    List<OtherProgramUse.Entry> entries
  ) {
    List<Integer> block = blockOf(slot);
    if (block == null) {
      return;
    }
    // place -> [from, to, groups] spans inside the block; and the names there.
    Map<Id, List<List<Integer>>> spans = new Map<Id, List<List<Integer>>>();
    Map<Id, Set<String>> named = new Map<Id, Set<String>>();
    for (OtherProgramUse.Entry entry : entries) {
      List<Integer> span = spanIn(entry, block);
      if (span == null || !here.containsKey(entry.locationId)) {
        continue;
      }
      if (!spans.containsKey(entry.locationId)) {
        spans.put(entry.locationId, new List<List<Integer>>());
        named.put(entry.locationId, new Set<String>());
      }
      spans.get(entry.locationId).add(span);
      named.get(entry.locationId).addAll(entry.names);
    }
    Map<Id, List<String>> inUse = new Map<Id, List<String>>();
    for (Id place : spans.keySet()) {
      here.put(place, here.get(place) + mostAtOnce(spans.get(place)));
      List<String> names = new List<String>(named.get(place));
      names.sort();
      inUse.put(place, names);
    }
    othersBySlot.put(slot, inUse);
  }

  /** The slot's time block as [start, end] in minutes; null when it has no times. */
  private List<Integer> blockOf(String slot) {
    List<String> clock = clockBySlot.get(slot);
    Integer start = minutesOf(clock[0]);
    Integer finish = minutesOf(clock[1]);
    return start == null ||
      finish == null ||
      finish <= start
      ? null
      : new List<Integer>{ start, finish };
  }

  /** The part of an entry inside the block, [from, to, groups]; null when it isn't in it. */
  private static List<Integer> spanIn(
    OtherProgramUse.Entry entry,
    List<Integer> block
  ) {
    Integer begins = minutesOf(entry.startTime);
    Integer ends = minutesOf(entry.endTime);
    if (
      begins == null ||
      ends == null ||
      !(begins < block[1] &&
      block[0] < ends)
    ) {
      return null;
    }
    return new List<Integer>{
      Math.max(begins, block[0]),
      Math.min(ends, block[1]),
      entry.groups
    };
  }

  /** The most groups there at any one moment: some span's start is always such a moment. */
  private static Integer mostAtOnce(List<List<Integer>> spans) {
    Integer most = 0;
    for (List<Integer> at : spans) {
      Integer there = 0;
      for (List<Integer> span : spans) {
        if (span[0] <= at[0] && at[0] < span[1]) {
          there += span[2];
        }
      }
      most = Math.max(most, there);
    }
    return most;
  }

  /** Minutes after midnight of "09:00"; null when it isn't a time. */
  private static Integer minutesOf(String clock) {
    if (clock == null || !Pattern.matches('\\d{1,2}:\\d{2}.*', clock)) {
      return null;
    }
    List<String> parts = clock.split(':');
    return Integer.valueOf(parts[0]) * 60 + Integer.valueOf(parts[1].left(2));
  }
}
