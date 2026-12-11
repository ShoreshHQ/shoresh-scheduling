/**
 * Double-booked on the schedule (electives slice E7; repo ADR 0018 choice 33): the places that hold
 * more groups than fit at a time a run's elective set is on the schedule, the check Finalize makes
 * (desktop finalizeElectiveRun.js step 2, engine/routeConflicts.js). Each bunk's item there counts
 * at its place, and an elective once for each elective time that offers it, however many bunks
 * take it together (ElectivePlaces; ELECT-5.15, Greg 2026-12-11); a place holds its "groups that
 * fit" (at least 1). Only the times the run's set is placed are looked at. Every bunk on those
 * days counts, whichever program it is in now (a special day holds the whole camp's; a bunk moved
 * or deleted since keeps its row), as the week's checks count them (GEN-9.12). Other programs'
 * groups at the same place and time count too (ELECT-5.13, ElectivePlaceOthers), so two
 * programs' bunks at one pool are double-booked. At most seven queries, nine when the days hold
 * bunks of another program, and seven more when the season has another program.
 */
public with sharing class ElectivePlaceClashes {
  private ElectiveRunState state;
  private Map<String, ElectivePeriod> periodBySlot = new Map<String, ElectivePeriod>();
  // Each bunk's item at those times: slot, bunk and item, side by side.
  private List<String> slots = new List<String>();
  private List<String> bunks = new List<String>();
  private List<ScheduleGrid.Item> items = new List<ScheduleGrid.Item>();
  // The program's bunks, and any others on those days that are still in setup.
  private Map<Id, Group__c> groups;
  // Other programs at those places then (ELECT-5.13).
  private ElectivePlaceOthers others = new ElectivePlaceOthers();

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
    readGroups();
    ElectivePlaces places = new ElectivePlaces(items);
    // slot -> place -> groups there.
    Map<String, Map<Id, Integer>> counts = new Map<String, Map<Id, Integer>>();
    for (Integer i = 0; i < items.size(); i++) {
      if (!counts.containsKey(slots[i])) {
        counts.put(slots[i], new Map<Id, Integer>());
      }
      Map<Id, Integer> here = counts.get(slots[i]);
      if (items[i].kind != ElectiveTimes.ELECTIVE) {
        addOne(here, places.of(items[i]));
      } else if (!isInSetup(bunks[i])) {
        // Deleted since: nobody to share an elective time with, so on its own at each elective.
        for (Id place : places.ofSet(Id.valueOf(items[i].id))) {
          addOne(here, place);
        }
      }
    }
    addElectives(counts, places);
    others.addTo(counts, state.run);
    return over(counts);
  }

  private Boolean isInSetup(String bunk) {
    return GridItems.isId(bunk) && groups.containsKey(Id.valueOf(bunk));
  }

  /** The program's bunks and, with one query when there are any, the others on those days. */
  private void readGroups() {
    groups = state.groups.clone();
    Set<Id> unread = new Set<Id>();
    for (String bunk : bunks) {
      if (GridItems.isId(bunk) && !groups.containsKey(Id.valueOf(bunk))) {
        unread.add(Id.valueOf(bunk));
      }
    }
    if (unread.isEmpty()) {
      return;
    }
    groups.putAll(
      [
        SELECT
          Id,
          Division__c,
          Division__r.NoDivision__c,
          Division__r.SortOrder__c
        FROM Group__c
        WHERE Id IN :unread
        WITH USER_MODE
      ]
    );
  }

  private static void addOne(Map<Id, Integer> here, Id place) {
    if (place != null) {
      here.put(place, (here.containsKey(place) ? here.get(place) : 0) + 1);
    }
  }

  /**
   * Each set's electives at those times: one group at its place for each elective time offering
   * it (ElectiveTimes: a day, time block and division, or all the bunks in No division).
   */
  private void addElectives(
    Map<String, Map<Id, Integer>> counts,
    ElectivePlaces places
  ) {
    for (Id setId : places.setIds) {
      // The run's own times have the program's bunks only.
      Boolean alreadyRead =
        setId == state.run.ElectiveSet__c &&
        groups.size() == state.groups.size();
      ElectiveTimes times = alreadyRead
        ? state.live
        : places.timesOf(setId, state, groups);
      for (ElectivePeriod at : times.periods) {
        Map<Id, Integer> here = counts.get(
          ElectiveTimes.slotOf(at.day, at.blockId)
        );
        if (here == null) {
          continue;
        }
        for (Id offeringId : at.offeringIds) {
          addOne(here, places.ofOffering(offeringId));
        }
      }
    }
  }

  private void readDay(ScheduleDays.DayGrid day) {
    for (Integer b = 0; b < day.grid.blocks.size(); b++) {
      String slot = ElectiveTimes.slotOf(day.day, day.grid.blocks[b].id);
      if (!periodBySlot.containsKey(slot)) {
        continue;
      }
      others.slotAt(slot, day.day, day.grid.blocks[b]);
      for (Integer g = 0; g < day.grid.groups.size(); g++) {
        ScheduleGrid.Item item = ScheduleGridCells.itemAt(day.grid, g, b);
        if (item != null && GridItems.isId(item.id)) {
          slots.add(slot);
          bunks.add(day.grid.groups[g].id);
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
        result.addAll(overAt(at, here, places));
      }
    }
    return result;
  }

  private List<String> overAt(
    ElectivePeriod at,
    Map<Id, Integer> here,
    Map<Id, Location__c> places
  ) {
    Map<String, String> said = new Map<String, String>();
    for (Id place : here.keySet()) {
      Location__c location = places.get(place);
      if (location != null && here.get(place) > fitOf(location)) {
        // What other programs do there is named, as the dot names it ("in use by Teen swim").
        said.put(
          location.Name + '|' + place,
          location.Name +
            ', ' +
            at.words() +
            others.inUseBy(ElectiveTimes.slotOf(at.day, at.blockId), place)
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
}
