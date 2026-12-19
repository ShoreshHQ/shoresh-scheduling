/**
 * A seat rules case's ask for the places Finalize finds double-booked (rulebook/cases/seatRules/
 * cases.json: othersAt, placeClashes) answered by today's Apex, for ElectiveSeatReadCasesTest:
 * ElectivePlaceOthers.addAt and ElectivePlaceClashes.overOf (with addOne and fitOf) given in
 * memory what their reads would give, with made-up Ids (RulebookIds). Test code only.
 */
@IsTest
public class ElectivePlaceCases {
  private final Map<String, Object> ask;
  private final RulebookIds blockIds = new RulebookIds(
    TimeBlock__c.SObjectType
  );
  private final RulebookIds placeIds = new RulebookIds(Location__c.SObjectType);

  public ElectivePlaceCases(Map<String, Object> given) {
    ask = given;
  }

  /** The answer today's Apex gives the ask. */
  public Object reply() {
    List<Map<String, Object>> places = new List<Map<String, Object>>();
    places.addAll(rowsOf('here'));
    places.addAll(rowsOf('entries'));
    places.addAll(rowsOf('groups'));
    for (Map<String, Object> p : places) {
      placeIds.name(p.get('place'));
      blockIds.name(p.get('block'));
    }
    for (Map<String, Object> p : rowsOf('places')) {
      placeIds.name(p.get('id'));
    }
    for (Map<String, Object> p : rowsOf('periods')) {
      blockIds.name(p.get('block'));
    }
    blockIds.fix();
    placeIds.fix();
    return ask.get('call') == 'othersAt' ? othersAt() : placeClashes();
  }

  private List<Map<String, Object>> rowsOf(String field) {
    return ElectiveSeatReadCases.rows(ask.get(field));
  }

  private static List<Object> listOf(Object raw) {
    return ElectiveSeatReadCases.listOf(raw);
  }

  private static Date dayOf(Object day) {
    return ElectiveSeatReadCases.dayOf(day);
  }

  // ELECT-5.13: ElectivePlaceOthers.addAt.
  private Object othersAt() {
    Map<String, Object> clock = (Map<String, Object>) ask.get('block');
    ScheduleGrid.Block block = new ScheduleGrid.Block('b', 'Period 1');
    block.startTime = (String) clock.get('start');
    block.endTime = (String) clock.get('end');
    String slot = '2027-07-06|b';
    ElectivePlaceOthers others = new ElectivePlaceOthers();
    others.slotAt(slot, Date.newInstance(2027, 7, 6), block);
    Map<Id, Integer> here = new Map<Id, Integer>();
    for (Map<String, Object> h : rowsOf('here')) {
      here.put(placeIds.of(h.get('place')), (Integer) h.get('groups'));
    }
    List<OtherProgramUse.Entry> entries = new List<OtherProgramUse.Entry>();
    for (Map<String, Object> e : rowsOf('entries')) {
      OtherProgramUse.Entry entry = new OtherProgramUse.Entry();
      entry.startTime = (String) e.get('start');
      entry.endTime = (String) e.get('end');
      entry.groups = (Integer) e.get('groups');
      entry.locationId = placeIds.of(e.get('place'));
      for (Object n : listOf(e.get('names'))) {
        entry.names.add((String) n);
      }
      entries.add(entry);
    }
    others.addAt(slot, here, entries);
    // By place: a map's order is no answer's.
    List<Id> places = new List<Id>(here.keySet());
    places.sort();
    Map<Id, List<String>> inUse = others.othersBySlot.get(slot);
    List<Object> result = new List<Object>();
    for (Id place : places) {
      List<String> names = inUse == null ? null : inUse.get(place);
      result.add(
        new Map<String, Object>{
          'place' => placeIds.caseOf(place),
          'groups' => here.get(place),
          'inUseBy' => names == null ? new List<String>() : names
        }
      );
    }
    return new Map<String, Object>{ 'places' => result };
  }

  // ELECT-5.15: ElectivePlaceClashes.overOf, with addOne and fitOf.
  private Object placeClashes() {
    Map<String, Map<Id, Integer>> counts = new Map<String, Map<Id, Integer>>();
    for (Map<String, Object> g : rowsOf('groups')) {
      String slot = ElectiveTimes.slotOf(
        dayOf(g.get('day')),
        blockIds.textOf(g.get('block'))
      );
      if (!counts.containsKey(slot)) {
        counts.put(slot, new Map<Id, Integer>());
      }
      ElectivePlaceClashes.addOne(
        counts.get(slot),
        placeIds.of(g.get('place'))
      );
    }
    Map<Id, Location__c> places = new Map<Id, Location__c>();
    for (Map<String, Object> p : rowsOf('places')) {
      Object fit = p.get('fit');
      places.put(
        placeIds.of(p.get('id')),
        new Location__c(
          Id = placeIds.of(p.get('id')),
          Name = (String) p.get('name'),
          GroupsThatFit__c = fit == null
            ? null
            : Decimal.valueOf(String.valueOf(fit))
        )
      );
    }
    List<ElectivePeriod> periods = new List<ElectivePeriod>();
    for (Map<String, Object> p : rowsOf('periods')) {
      ElectivePeriod at = new ElectivePeriod();
      at.day = dayOf(p.get('day'));
      at.blockId = blockIds.textOf(p.get('block'));
      periods.add(at);
    }
    List<Object> over = new List<Object>();
    for (
      ElectivePlaceClashes.Over each : ElectivePlaceClashes.overOf(
        periods,
        counts,
        places
      )
    ) {
      over.add(
        new Map<String, Object>{
          'day' => String.valueOf(each.at.day),
          'block' => blockIds.caseOf(each.at.blockId),
          'place' => placeIds.caseOf(each.location.Id)
        }
      );
    }
    return new Map<String, Object>{ 'over' => over };
  }
}
