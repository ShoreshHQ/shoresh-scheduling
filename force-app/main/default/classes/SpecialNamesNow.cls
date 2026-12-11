/**
 * Special days' and events' own schedules by setup's names now (SPECIAL-1.8), as the rest of the
 * week (WEEK-6.21): names already read beside them are used, and what only they hold is looked up
 * by Id (PlacedRecords). Their time blocks and an event's stations are their own, with no record
 * in setup. In place: read for showing, never saved from. Runs in user mode.
 */
public with sharing class SpecialNamesNow {
  // Activities, fixed and recurring activities: PlacedRecords.named.
  private static final Set<String> SETUPS_OWN = new Set<String>{
    'A',
    'F',
    'R'
  };

  // The names now, by record.
  private Map<Id, String> names = new Map<Id, String>();

  /** One plan, with nothing read beside it. */
  public static void apply(ScheduleGrid plan) {
    new SpecialNamesNow().nameAll(new List<ScheduleGrid>{ plan });
  }

  /** The week's special days and events, by the names its days beside them already show. */
  public static void besideDays(
    List<ScheduleSpecials.Special> specials,
    List<ScheduleDays.DayGrid> days
  ) {
    SpecialNamesNow now = new SpecialNamesNow();
    for (ScheduleDays.DayGrid day : days) {
      if (day.grid != null) {
        now.take(day.grid);
      }
    }
    List<ScheduleGrid> plans = new List<ScheduleGrid>();
    for (ScheduleSpecials.Special special : specials) {
      plans.add(special.grid);
    }
    now.nameAll(plans);
  }

  /**
   * Plans, with the groups already read. Returns what was found still there, so it isn't looked
   * for again (SpecialPlanDay).
   */
  public static Set<String> withGroups(
    List<ScheduleDays.DayGrid> plans,
    List<Group__c> groups
  ) {
    SpecialNamesNow now = new SpecialNamesNow();
    for (Group__c grp : groups) {
      now.names.put(grp.Id, grp.Name);
    }
    List<ScheduleGrid> grids = new List<ScheduleGrid>();
    for (ScheduleDays.DayGrid plan : plans) {
      grids.add(plan.grid);
    }
    now.nameAll(grids);
    Set<String> there = new Set<String>();
    for (Id recordId : now.names.keySet()) {
      there.add(String.valueOf(recordId));
    }
    return there;
  }

  /**
   * The names a day of the week shows, of what is shown by setup's names now; an elective set or
   * a trip has only a saved name, and the plan's own is the one its screens show.
   */
  private void take(ScheduleGrid grid) {
    for (ScheduleGrid.GroupRef grp : grid.groups) {
      put(grp.id, grp.name);
    }
    for (ScheduleGrid.Item item : grid.items) {
      if (SETUPS_OWN.contains(item.kind)) {
        put(item.id, item.name);
      }
    }
  }

  private void put(String savedId, String name) {
    Id recordId = ManualBuildNamesNow.idOf(savedId);
    if (recordId != null) {
      names.put(recordId, name);
    }
  }

  private void nameAll(List<ScheduleGrid> plans) {
    PlacedRecords placed = new PlacedRecords(plans).without(names.keySet());
    List<SObject> found = placed.named();
    found.addAll(placed.groups());
    for (SObject record : found) {
      names.put(record.Id, (String) record.get('Name'));
    }
    for (ScheduleGrid plan : plans) {
      if (plan != null) {
        rename(plan);
      }
    }
  }

  private void rename(ScheduleGrid plan) {
    for (ScheduleGrid.GroupRef grp : plan.groups) {
      grp.name = named(grp.id, grp.name);
    }
    for (ScheduleGrid.Item item : plan.items) {
      item.name = named(item.id, item.name);
    }
  }

  private String named(String savedId, String saved) {
    Id recordId = ManualBuildNamesNow.idOf(savedId);
    return recordId != null && names.containsKey(recordId)
      ? names.get(recordId)
      : saved;
  }
}
