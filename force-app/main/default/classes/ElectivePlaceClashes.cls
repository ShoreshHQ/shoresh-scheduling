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
 * programs' bunks at one pool are double-booked; not on a special day, which replaces their
 * regular day too. At most seven queries, nine when the days hold
 * bunks of another program, and seven more when the season has another program.
 */
public with sharing class ElectivePlaceClashes {
  private ElectiveRunState state;
  private Map<String, ElectivePeriod> periodBySlot = new Map<String, ElectivePeriod>();
  // Each bunk's item at those times: slot, bunk and item, side by side.
  private List<String> slots = new List<String>();
  private List<String> bunks = new List<String>();
  private List<ScheduleGrid.Item> items = new List<ScheduleGrid.Item>();
  // The days a special day replaces.
  private Set<Date> specialDays;
  // Other programs at those places then (ELECT-5.13).
  private ElectivePlaceOthers others = new ElectivePlaceOthers();

  public ElectivePlaceClashes(ElectiveRunState given) {
    state = given;
    specialDays = ScheduleSpecials.replacedDates(
      state.days.specials,
      new List<ScheduleSpecials.Special>()
    );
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
    ElectivePlaces places = new ElectivePlaces(items, state.run.Week__c);
    ElectiveGridBunks inSetup = new ElectiveGridBunks(state, bunks);
    // slot -> place -> groups there.
    Map<String, Map<Id, Integer>> counts = new Map<String, Map<Id, Integer>>();
    for (Integer i = 0; i < items.size(); i++) {
      if (!counts.containsKey(slots[i])) {
        counts.put(slots[i], new Map<Id, Integer>());
      }
      Map<Id, Integer> here = counts.get(slots[i]);
      if (items[i].kind != ElectiveTimes.ELECTIVE) {
        addOne(here, places.of(items[i]));
      } else if (!inSetup.has(bunks[i])) {
        // Deleted since: nobody to share an elective time with, so on its own at each elective.
        for (Id place : places.ofSet(Id.valueOf(items[i].id))) {
          addOne(here, place);
        }
      }
    }
    addElectives(counts, places, inSetup);
    others.addTo(counts, state.run);
    return over(counts);
  }

  @TestVisible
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
    ElectivePlaces places,
    ElectiveGridBunks inSetup
  ) {
    for (Id setId : places.setIds) {
      for (ElectivePeriod at : inSetup.timesOf(setId, places).periods) {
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
      // ELECT-5.13: a special day replaces every program's regular day; its grid has them all.
      if (!specialDays.contains(day.day)) {
        others.slotAt(slot, day.day, day.grid.blocks[b]);
      }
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
    for (Over each : overOf(state.live.periods, counts, places)) {
      // What other programs do there is named, as the dot names it ("in use by Teen swim").
      result.add(
        each.location.Name +
          ', ' +
          each.at.words() +
          others.inUseBy(
            ElectiveTimes.slotOf(each.at.day, each.at.blockId),
            each.location.Id
          )
      );
    }
    return result;
  }

  /** A place over what fits at one of the set's times. */
  @TestVisible
  private class Over {
    @TestVisible
    private ElectivePeriod at;
    @TestVisible
    private Location__c location;
  }

  /**
   * Each place over what fits, at each of the set's times in the order of the week (a time once,
   * at its first period), by name then Id: a pure rule, from what over read. Takes the counts.
   */
  @TestVisible
  private static List<Over> overOf(
    List<ElectivePeriod> periods,
    Map<String, Map<Id, Integer>> counts,
    Map<Id, Location__c> places
  ) {
    List<Over> result = new List<Over>();
    for (ElectivePeriod at : periods) {
      Map<Id, Integer> here = counts.remove(
        ElectiveTimes.slotOf(at.day, at.blockId)
      );
      if (here != null) {
        result.addAll(overAt(at, here, places));
      }
    }
    return result;
  }

  private static List<Over> overAt(
    ElectivePeriod at,
    Map<Id, Integer> here,
    Map<Id, Location__c> places
  ) {
    Map<String, Over> said = new Map<String, Over>();
    for (Id place : here.keySet()) {
      Location__c location = places.get(place);
      if (location != null && here.get(place) > fitOf(location)) {
        Over found = new Over();
        found.at = at;
        found.location = location;
        said.put(location.Name + '|' + place, found);
      }
    }
    List<String> names = new List<String>(said.keySet());
    names.sort();
    List<Over> result = new List<Over>();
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
