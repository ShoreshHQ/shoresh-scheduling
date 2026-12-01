/**
 * Double-booked on the schedule (electives slice E7; repo ADR 0018 choice 33): the places that hold
 * more groups than fit at a time a run's elective set is on the schedule, the check Finalize makes
 * (desktop finalizeElectiveRun.js step 2, engine/routeConflicts.js). Each bunk's item there counts
 * at its places (ElectivePlaces); a place holds its "groups that fit" (at least 1). Only the times
 * the run's set is placed are looked at. Other programs' groups at the same place and time count
 * too (ELECT-5.13), as the build screens' dots count them (OtherProgramUse: their published
 * schedule, else their fixed and recurring activities, at their own clock times; the most there
 * at any one moment of the block): two programs' bunks at one pool are double-booked. Five
 * queries, eight more when the season has another program.
 */
public with sharing class ElectivePlaceClashes {
  private ElectiveRunState state;
  private Map<String, ElectivePeriod> periodBySlot = new Map<String, ElectivePeriod>();
  // Each bunk's item at those times: slot and item, side by side.
  private List<String> slots = new List<String>();
  private List<ScheduleGrid.Item> items = new List<ScheduleGrid.Item>();
  // slot -> the day and its time block's start and end ("09:00"), as the day's grid has them.
  private Map<String, Date> dayBySlot = new Map<String, Date>();
  private Map<String, List<String>> clockBySlot = new Map<String, List<String>>();
  // slot -> place -> what other programs are doing there then, by name.
  private Map<String, Map<Id, List<String>>> othersBySlot = new Map<String, Map<Id, List<String>>>();

  public ElectivePlaceClashes(ElectiveRunState given) {
    state = given;
    for (ElectivePeriod at : state.live.periods) {
      periodBySlot.put(ElectiveTimes.slotOf(at.day, at.blockId), at);
    }
  }

  /** "Pool, Tuesday, Period 3": each place over what fits, in the order of the week. */
  public List<String> find() {
    for (ScheduleDays.DayGrid day : state.days.live) {
      if (day.grid != null) {
        readDay(day);
      }
    }
    ElectivePlaces places = new ElectivePlaces(items);
    // slot -> place -> groups there.
    Map<String, Map<Id, Integer>> counts = new Map<String, Map<Id, Integer>>();
    for (Integer i = 0; i < items.size(); i++) {
      if (!counts.containsKey(slots[i])) {
        counts.put(slots[i], new Map<Id, Integer>());
      }
      Map<Id, Integer> here = counts.get(slots[i]);
      for (Id place : places.of(items[i])) {
        here.put(place, (here.containsKey(place) ? here.get(place) : 0) + 1);
      }
    }
    addOtherPrograms(counts);
    return over(counts);
  }

  private void readDay(ScheduleDays.DayGrid day) {
    for (Integer b = 0; b < day.grid.blocks.size(); b++) {
      String slot = ElectiveTimes.slotOf(day.day, day.grid.blocks[b].id);
      if (!periodBySlot.containsKey(slot)) {
        continue;
      }
      dayBySlot.put(slot, day.day);
      clockBySlot.put(
        slot,
        new List<String>{
          day.grid.blocks[b].startTime,
          day.grid.blocks[b].endTime
        }
      );
      for (Integer g = 0; g < day.grid.groups.size(); g++) {
        ScheduleGrid.Item item = ScheduleGridCells.itemAt(day.grid, g, b);
        if (item != null && GridItems.isId(item.id)) {
          slots.add(slot);
          items.add(item);
        }
      }
    }
  }

  private List<String> over(Map<String, Map<Id, Integer>> counts) {
    Set<Id> placeIds = new Set<Id>();
    for (Map<Id, Integer> here : counts.values()) {
      placeIds.addAll(here.keySet());
    }
    Map<Id, Location__c> places = new Map<Id, Location__c>(
      [
        SELECT Id, Name, GroupsThatFit__c
        FROM Location__c
        WHERE Id IN :placeIds
        WITH USER_MODE
      ]
    );
    List<String> result = new List<String>();
    for (ElectivePeriod at : state.live.periods) {
      Map<Id, Integer> here = counts.remove(
        ElectiveTimes.slotOf(at.day, at.blockId)
      );
      if (here != null) {
        result.addAll(
          overAt(
            at,
            here,
            places,
            othersBySlot.get(ElectiveTimes.slotOf(at.day, at.blockId))
          )
        );
      }
    }
    return result;
  }

  private static List<String> overAt(
    ElectivePeriod at,
    Map<Id, Integer> here,
    Map<Id, Location__c> places,
    Map<Id, List<String>> others
  ) {
    Map<String, String> said = new Map<String, String>();
    for (Id place : here.keySet()) {
      Location__c location = places.get(place);
      if (location != null && here.get(place) > fitOf(location)) {
        List<String> inUseBy = others == null ? null : others.get(place);
        // What other programs do there is named, as the dot names it ("in use by Teen swim").
        said.put(
          location.Name + '|' + place,
          location.Name +
            ', ' +
            at.words() +
            (inUseBy == null || inUseBy.isEmpty()
              ? ''
              : ', in use by ' + String.join(inUseBy, ', '))
        );
      }
    }
    List<String> names = new List<String>(said.keySet());
    names.sort();
    List<String> result = new List<String>();
    for (String name : names) {
      result.add(said.get(name));
    }
    return result;
  }

  private static Integer fitOf(Location__c location) {
    Decimal fit = location.GroupsThatFit__c;
    return fit == null || fit < 1 ? 1 : fit.intValue();
  }

  /**
   * Other programs' groups at a place this run's bunks use, during each of the set's times: the
   * most there at any one moment of the block (the engine's otherPrograms), added to the count.
   */
  private void addOtherPrograms(Map<String, Map<Id, Integer>> counts) {
    if (counts.isEmpty()) {
      return;
    }
    Id programId = state.run.Schedule__r.Program__c;
    Id seasonId = state.run.Season__c;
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
    Id weekId = state.run.Schedule__r.Week__c;
    Week__c week = [
      SELECT Id, StartDate__c, EndDate__c
      FROM Week__c
      WHERE Id = :weekId
      WITH USER_MODE
    ];
    List<OtherProgramUse.Entry> entries = new OtherProgramUse(
        week,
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
    for (String slot : counts.keySet()) {
      addAt(slot, counts.get(slot), entries);
    }
  }

  private void addAt(
    String slot,
    Map<Id, Integer> here,
    List<OtherProgramUse.Entry> entries
  ) {
    List<String> clock = clockBySlot.get(slot);
    Integer start = minutesOf(clock[0]);
    Integer finish = minutesOf(clock[1]);
    if (start == null || finish == null || finish <= start) {
      return;
    }
    // place -> [from, to, groups] spans inside the block; and the names there.
    Map<Id, List<List<Integer>>> spans = new Map<Id, List<List<Integer>>>();
    Map<Id, Set<String>> named = new Map<Id, Set<String>>();
    for (OtherProgramUse.Entry entry : entries) {
      Integer begins = minutesOf(entry.startTime);
      Integer ends = minutesOf(entry.endTime);
      if (
        entry.locationId == null ||
        !here.containsKey(entry.locationId) ||
        entry.dateValue != dayBySlot.get(slot) ||
        begins == null ||
        ends == null ||
        !(begins < finish && start < ends)
      ) {
        continue;
      }
      if (!spans.containsKey(entry.locationId)) {
        spans.put(entry.locationId, new List<List<Integer>>());
        named.put(entry.locationId, new Set<String>());
      }
      spans.get(entry.locationId)
        .add(
          new List<Integer>{
            Math.max(begins, start),
            Math.min(ends, finish),
            entry.groups
          }
        );
      named.get(entry.locationId).addAll(entry.names);
    }
    Map<Id, List<String>> inUseBy = new Map<Id, List<String>>();
    for (Id place : spans.keySet()) {
      here.put(place, here.get(place) + mostAtOnce(spans.get(place)));
      List<String> names = new List<String>(named.get(place));
      names.sort();
      inUseBy.put(place, names);
    }
    othersBySlot.put(slot, inUseBy);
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
