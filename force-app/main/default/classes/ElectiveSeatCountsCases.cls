/**
 * A seat rules case's seatCounts ask (rulebook/cases/seatRules/cases.json) answered by today's
 * ElectiveSeatCounts (ELECT-4.11), for ElectiveSeatRulesCasesTest: the times made in memory with
 * made-up Ids (RulebookIds), the answer written back in the case's ids. Test code only.
 */
@IsTest
public class ElectiveSeatCountsCases {
  private final Map<String, Object> ask;
  private final RulebookIds groupIds = new RulebookIds(Group__c.SObjectType);
  private final RulebookIds offeringIds = new RulebookIds(
    Offering__c.SObjectType
  );

  public ElectiveSeatCountsCases(Map<String, Object> given) {
    ask = given;
  }

  private List<Map<String, Object>> rowsOf(String field) {
    List<Map<String, Object>> result = new List<Map<String, Object>>();
    for (Object each : (List<Object>) ask.get(field)) {
      result.add((Map<String, Object>) each);
    }
    return result;
  }

  // ELECT-4.11: ElectiveSeatCounts.
  public Object seatCounts() {
    nameCountsIds();
    Map<String, ElectivePeriod> byKey = new Map<String, ElectivePeriod>();
    ElectiveSeatCounts counts = new ElectiveSeatCounts(periods(byKey));
    for (Map<String, Object> s : rowsOf('seated')) {
      counts.seat(
        groupIds.of(s.get('group')),
        ElectiveTimes.slotOf(
          Date.valueOf((String) s.get('day')),
          (String) s.get('blockId')
        ),
        offeringIds.of(s.get('offering'))
      );
    }
    for (Map<String, Object> a : rowsOf('added')) {
      counts.add(
        byKey.get((String) a.get('time')),
        offeringIds.of(a.get('offering'))
      );
    }
    return new Map<String, Object>{
      'counted' => counted(counts),
      'at' => asked(counts, byKey)
    };
  }

  private void nameCountsIds() {
    for (Map<String, Object> t : rowsOf('times')) {
      groupIds.nameAll(t.get('groupIds'));
      offeringIds.nameAll(t.get('offeringIds'));
    }
    for (Map<String, Object> s : rowsOf('seated')) {
      groupIds.name(s.get('group'));
      offeringIds.name(s.get('offering'));
    }
    for (String field : new List<String>{ 'added', 'at' }) {
      for (Map<String, Object> a : rowsOf(field)) {
        offeringIds.name(a.get('offering'));
      }
    }
    groupIds.fix();
    offeringIds.fix();
  }

  /** The case's times, each also by key (the first of a key). */
  private List<ElectivePeriod> periods(Map<String, ElectivePeriod> byKey) {
    List<ElectivePeriod> result = new List<ElectivePeriod>();
    for (Map<String, Object> t : rowsOf('times')) {
      ElectivePeriod period = new ElectivePeriod();
      period.key = (String) t.get('key');
      period.day = Date.valueOf((String) t.get('day'));
      period.blockId = (String) t.get('blockId');
      for (Object g : (List<Object>) t.get('groupIds')) {
        period.groupIds.add(groupIds.of(g));
      }
      for (Object o : (List<Object>) t.get('offeringIds')) {
        period.offeringIds.add(offeringIds.of(o));
      }
      result.add(period);
      if (!byKey.containsKey(period.key)) {
        byKey.put(period.key, period);
      }
    }
    return result;
  }

  private List<Object> asked(
    ElectiveSeatCounts counts,
    Map<String, ElectivePeriod> byKey
  ) {
    List<Object> result = new List<Object>();
    for (Map<String, Object> a : rowsOf('at')) {
      result.add(
        counts.at(
          byKey.get((String) a.get('time')),
          offeringIds.of(a.get('offering'))
        )
      );
    }
    return result;
  }

  private List<Object> counted(ElectiveSeatCounts counts) {
    List<Object> result = new List<Object>();
    for (ElectiveSeatCounts.Counted each : counts.counted()) {
      result.add(
        new Map<String, Object>{
          'time' => each.period.key,
          'offering' => offeringIds.caseOf(each.offeringId),
          'count' => each.count
        }
      );
    }
    return result;
  }
}
