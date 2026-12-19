/**
 * A seat rules case's ask for the rules Apex reads records for (rulebook/cases/seatRules/
 * cases.json) answered by today's Apex, for ElectiveSeatReadCasesTest: seatChange here, each rule's pure part given in memory what its reads would give
 * (AssignSeatsChange.hold and counted),
 * with made-up Ids (RulebookIds), the answer written back in the case's ids; othersAt and placeClashes by
 * ElectivePlaceCases, clearEarlier by ElectiveClearEarlierCases, linkedChoiceEdit by
 * LinkedChoiceEditCases. Nothing is saved.
 * Test code only.
 */
@IsTest
public class ElectiveSeatReadCases {
  private final Map<String, Object> ask;
  private final RulebookIds camperIds = new RulebookIds(Camper__c.SObjectType);
  private final RulebookIds blockIds = new RulebookIds(
    TimeBlock__c.SObjectType
  );
  private final RulebookIds offeringIds = new RulebookIds(
    Offering__c.SObjectType
  );

  public ElectiveSeatReadCases(Map<String, Object> given) {
    ask = given;
  }

  /** The answer today's Apex gives the ask; a refusal is thrown as Apex throws it. */
  public Object answer() {
    String call = (String) ask.get('call');
    if (call == 'clearEarlier') {
      return new ElectiveClearEarlierCases(ask).reply();
    }
    if (call == 'linkedChoiceEdit') {
      return new LinkedChoiceEditCases(ask).reply();
    }
    if (call != 'seatChange') {
      return new ElectivePlaceCases(ask).reply();
    }
    nameIds();
    return seatChange();
  }

  public static List<Map<String, Object>> rows(Object raw) {
    List<Map<String, Object>> result = new List<Map<String, Object>>();
    for (Object each : raw == null ? new List<Object>() : (List<Object>) raw) {
      result.add((Map<String, Object>) each);
    }
    return result;
  }

  private List<Map<String, Object>> rowsOf(String field) {
    return rows(ask.get(field));
  }

  public static List<Object> listOf(Object raw) {
    return raw == null ? new List<Object>() : (List<Object>) raw;
  }

  private void nameIds() {
    List<Map<String, Object>> seats = new List<Map<String, Object>>();
    seats.addAll(rowsOf('there'));
    seats.addAll(rowsOf('sent'));
    for (Map<String, Object> s : seats) {
      camperIds.name(s.get('camper'));
      blockIds.name(s.get('timeBlock'));
      offeringIds.name(s.get('offering'));
    }
    camperIds.fix();
    blockIds.fix();
    offeringIds.fix();
  }

  public static Date dayOf(Object day) {
    return day == null ? null : Date.valueOf((String) day);
  }

  // API-1.106: AssignSeatsChange.hold and counted.
  private Object seatChange() {
    Map<String, Id> unlocked = new Map<String, Id>();
    Set<String> locked = new Set<String>();
    for (Map<String, Object> t : rowsOf('there')) {
      AssignSeatsChange.hold(
        new Assignment__c(
          Camper__c = camperIds.of(t.get('camper')),
          Date__c = dayOf(t.get('day')),
          TimeBlock__c = blockIds.of(t.get('timeBlock')),
          SpecialBlock__c = (String) t.get('specialBlock'),
          Offering__c = offeringIds.of(t.get('offering')),
          Locked__c = t.get('locked') == true
        ),
        unlocked,
        locked
      );
    }
    List<ElectiveSeatSaves.SeatIn> sent = new List<ElectiveSeatSaves.SeatIn>();
    for (Map<String, Object> s : rowsOf('sent')) {
      ElectiveSeatSaves.SeatIn seat = new ElectiveSeatSaves.SeatIn();
      seat.camperId = camperIds.of(s.get('camper'));
      seat.day = dayOf(s.get('day'));
      seat.blockId = s.get('timeBlock') != null
        ? blockIds.textOf(s.get('timeBlock'))
        : (String) s.get('specialBlock');
      seat.offeringId = offeringIds.of(s.get('offering'));
      sent.add(seat);
    }
    return AssignSeatsChange.counted(unlocked, locked, sent).counts();
  }
}
