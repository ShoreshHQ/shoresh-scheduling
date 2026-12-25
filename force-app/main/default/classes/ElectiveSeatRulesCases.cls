/**
 * A seat rules case's ask (rulebook/cases/seatRules/cases.json) answered by today's Apex, for
 * ElectiveSeatRulesCasesTest: the records it names made in memory with made-up Ids
 * (RulebookIds), never saved, and the answer written back in the case's ids. Test code only.
 */
@IsTest
public class ElectiveSeatRulesCases {
  private final Map<String, Object> ask;
  private final RulebookIds groupIds = new RulebookIds(Group__c.SObjectType);
  private final RulebookIds divisionIds = new RulebookIds(
    Division__c.SObjectType
  );
  private final RulebookIds setIds = new RulebookIds(
    ElectiveSet__c.SObjectType
  );
  private final RulebookIds offeringIds = new RulebookIds(
    Offering__c.SObjectType
  );
  private final RulebookIds activityIds = new RulebookIds(
    Activity__c.SObjectType
  );

  // Assign seats' save checks: ElectiveSeatSaveCases.
  private static final Set<String> SAVE_CALLS = new Set<String>{
    'linkedSeats',
    'seatsSeen',
    'seatDifference'
  };

  private ElectiveSeatRulesCases(Map<String, Object> given) {
    ask = given;
  }

  /** The answer today's Apex gives the ask. */
  public static Object answer(Map<String, Object> ask) {
    ElectiveSeatRulesCases rules = new ElectiveSeatRulesCases(ask);
    String call = (String) ask.get('call');
    if (call == 'seatLimit') {
      return rules.seatLimit();
    }
    if (SAVE_CALLS.contains(call)) {
      return new ElectiveSeatSaveCases(ask).answer();
    }
    return call == 'electiveTimes'
      ? rules.electiveTimes()
      : new ElectiveSeatCountsCases(ask).seatCounts();
  }

  private static List<Map<String, Object>> rows(Object raw) {
    List<Map<String, Object>> result = new List<Map<String, Object>>();
    for (Object each : (List<Object>) raw) {
      result.add((Map<String, Object>) each);
    }
    return result;
  }

  private List<Map<String, Object>> rowsOf(String field) {
    return rows(ask.get(field));
  }

  // ELECT-4.1, 4.4: ElectiveSeatCounts.limitOf and ElectiveSeatTally.freeSeats.
  private Object seatLimit() {
    Map<String, Object> given = (Map<String, Object>) ask.get('offering');
    Offering__c offering = new Offering__c(
      Seats__c = (Integer) given.get('seats'),
      NoSeatLimit__c = given.get('noLimit') == true
    );
    return new Map<String, Object>{
      'limit' => ElectiveSeatCounts.limitOf(offering),
      'free' => ElectiveSeatTally.freeSeats(
        offering,
        (Integer) ask.get('locked')
      )
    };
  }

  // ELECT-4.10, 5.14: ElectiveTimes with offer and ElectiveOpenness.
  private Object electiveTimes() {
    nameTimesIds();
    ElectiveTimes times = new ElectiveTimes(
      days(),
      setIds.of(ask.get('electiveSet')),
      groups()
    );
    times.offer(
      offerings(),
      new ElectiveOpenness(eligibility(), closedActivities())
    );
    List<Object> answered = new List<Object>();
    for (ElectivePeriod each : times.periods) {
      answered.add(timeOf(each));
    }
    List<Object> cells = new List<Object>();
    for (String cell : times.cells) {
      cells.add(groupIds.inKey(divisionIds.inKey(cell, 2), 3));
    }
    return new Map<String, Object>{ 'times' => answered, 'cells' => cells };
  }

  private void nameTimesIds() {
    setIds.name(ask.get('electiveSet'));
    for (Map<String, Object> g : rowsOf('groups')) {
      groupIds.name(g.get('id'));
      divisionIds.name(g.get('division'));
    }
    for (Map<String, Object> d : rowsOf('days')) {
      nameGridIds((Map<String, Object>) d.get('grid'));
    }
    for (Map<String, Object> o : rowsOf('offerings')) {
      offeringIds.name(o.get('id'));
      activityIds.name(o.get('activity'));
    }
    if (ask.get('closed') != null) {
      for (Object id : (List<Object>) ask.get('closed')) {
        activityIds.name(id);
      }
    }
    for (Map<String, Object> e : rowsOf('eligibility')) {
      activityIds.name(e.get('activity'));
      divisionIds.name(e.get('division'));
      groupIds.name(e.get('group'));
    }
    for (
      RulebookIds each : new List<RulebookIds>{
        groupIds,
        divisionIds,
        setIds,
        offeringIds,
        activityIds
      }
    ) {
      each.fix();
    }
  }

  private void nameGridIds(Map<String, Object> grid) {
    if (grid == null) {
      return;
    }
    groupIds.nameAll(grid.get('groups'));
    for (Map<String, Object> item : rows(grid.get('items'))) {
      setIds.name(item.get('id'));
    }
  }

  /** The program's bunks, the last of an id kept, as a map keeps it. */
  private Map<Id, Group__c> groups() {
    Map<Id, Group__c> result = new Map<Id, Group__c>();
    for (Map<String, Object> g : rowsOf('groups')) {
      Id divisionId = divisionIds.of(g.get('division'));
      Group__c grp = new Group__c(
        Id = groupIds.of(g.get('id')),
        Division__c = divisionId
      );
      if (divisionId != null) {
        grp.Division__r = new Division__c(
          Id = divisionId,
          NoDivision__c = g.get('noDivision') == true,
          SortOrder__c = (Integer) g.get('divisionOrder')
        );
      }
      result.put(grp.Id, grp);
    }
    return result;
  }

  private List<ScheduleDays.DayGrid> days() {
    List<ScheduleDays.DayGrid> result = new List<ScheduleDays.DayGrid>();
    for (Map<String, Object> d : rowsOf('days')) {
      ScheduleDays.DayGrid day = new ScheduleDays.DayGrid();
      day.day = Date.valueOf((String) d.get('day'));
      Map<String, Object> given = (Map<String, Object>) d.get('grid');
      day.grid = given == null ? null : gridOf(given);
      result.add(day);
    }
    return result;
  }

  /** A day's grid from the case's, its bunks' and items' ids made up. */
  private ScheduleGrid gridOf(Map<String, Object> given) {
    ScheduleGrid grid = new ScheduleGrid();
    for (Map<String, Object> b : rows(given.get('blocks'))) {
      grid.blocks.add(
        new ScheduleGrid.Block((String) b.get('id'), (String) b.get('name'))
          .at((String) b.get('startTime'), null)
      );
    }
    for (Object g : (List<Object>) given.get('groups')) {
      grid.groups.add(new ScheduleGrid.GroupRef(groupIds.textOf(g), ''));
    }
    for (Map<String, Object> item : rows(given.get('items'))) {
      grid.items.add(
        new ScheduleGrid.Item(
          (String) item.get('kind'),
          setIds.textOf(item.get('id')),
          ''
        )
      );
    }
    for (Object row : (List<Object>) given.get('rows')) {
      grid.rows.add(RulebookCases.texts(row));
    }
    return grid;
  }

  /** The activities closed that week (ELECT-4.13), when the ask has any. */
  private Set<Id> closedActivities() {
    Set<Id> result = new Set<Id>();
    if (ask.get('closed') != null) {
      for (Object id : (List<Object>) ask.get('closed')) {
        result.add(activityIds.of(id));
      }
    }
    return result;
  }

  private List<Offering__c> offerings() {
    List<Offering__c> result = new List<Offering__c>();
    for (Map<String, Object> o : rowsOf('offerings')) {
      result.add(
        new Offering__c(
          Id = offeringIds.of(o.get('id')),
          Activity__c = activityIds.of(o.get('activity')),
          Proposed__c = o.get('proposed') == true
        )
      );
    }
    return result;
  }

  private List<ActivityEligibility__c> eligibility() {
    List<ActivityEligibility__c> result = new List<ActivityEligibility__c>();
    for (Map<String, Object> e : rowsOf('eligibility')) {
      result.add(
        new ActivityEligibility__c(
          Activity__c = activityIds.of(e.get('activity')),
          Division__c = divisionIds.of(e.get('division')),
          Group__c = groupIds.of(e.get('group'))
        )
      );
    }
    return result;
  }

  private Map<String, Object> timeOf(ElectivePeriod each) {
    return new Map<String, Object>{
      'key' => divisionIds.inKey(each.key, 2),
      'day' => String.valueOf(each.day),
      'blockId' => each.blockId,
      'blockName' => each.blockName,
      'startTime' => each.startTime,
      'blockOrder' => each.blockOrder,
      'divisionId' => divisionIds.caseOf(each.divisionId),
      'divisionOrder' => each.divisionOrder,
      'groupIds' => groupIds.casesOf(each.groupIds),
      'offeringIds' => offeringIds.casesOf(each.offeringIds)
    };
  }
}
