/**
 * A seat rules case's ask for Assign seats' save checks (rulebook/cases/seatRules/cases.json:
 * linkedSeats, seatsSeen, seatDifference) answered by today's Apex, for ElectiveSeatRulesCasesTest:
 * ElectiveLinkedSeats and ElectiveSeatDifference with its Seen, given a run held in memory (never
 * read or saved; the camp's words read once, for a refusal) and the records the case names, with
 * made-up Ids (RulebookIds); the answer written back in the case's ids. Test code only.
 */
@IsTest
public class ElectiveSeatSaveCases {
  private final Map<String, Object> ask;
  private final RulebookIds camperIds = new RulebookIds(Camper__c.SObjectType);
  private final RulebookIds groupIds = new RulebookIds(Group__c.SObjectType);
  private final RulebookIds divisionIds = new RulebookIds(
    Division__c.SObjectType
  );
  private final RulebookIds blockIds = new RulebookIds(
    TimeBlock__c.SObjectType
  );
  private final RulebookIds offeringIds = new RulebookIds(
    Offering__c.SObjectType
  );
  private final RulebookIds choiceIds = new RulebookIds(
    LinkedChoice__c.SObjectType
  );
  private final RulebookIds seatIds = new RulebookIds(
    Assignment__c.SObjectType
  );

  public ElectiveSeatSaveCases(Map<String, Object> given) {
    ask = given;
  }

  /** The answer today's Apex gives the ask; a refusal is thrown as Apex throws it. */
  public Object answer() {
    nameIds();
    String call = (String) ask.get('call');
    if (call == 'linkedSeats') {
      return linkedSeats();
    }
    return call == 'seatsSeen' ? seatsSeen() : seatDifference();
  }

  private static List<Map<String, Object>> rows(Object raw) {
    List<Map<String, Object>> result = new List<Map<String, Object>>();
    for (Object each : raw == null ? new List<Object>() : (List<Object>) raw) {
      result.add((Map<String, Object>) each);
    }
    return result;
  }

  private List<Map<String, Object>> rowsOf(String field) {
    return rows(ask.get(field));
  }

  private void nameIds() {
    for (Map<String, Object> c : rowsOf('linkedChoices')) {
      choiceIds.name(c.get('id'));
      offeringIds.name(c.get('offering'));
      divisionIds.nameAll(c.get('divisions'));
      for (Map<String, Object> t : rows(c.get('times'))) {
        blockIds.name(t.get('block'));
      }
    }
    for (Map<String, Object> t : rowsOf('times')) {
      blockIds.name(t.get('blockId'));
      divisionIds.name(t.get('divisionId'));
      offeringIds.nameAll(t.get('offeringIds'));
    }
    List<Map<String, Object>> seats = new List<Map<String, Object>>();
    seats.addAll(rowsOf('sent'));
    seats.addAll(rowsOf('seats'));
    seats.addAll(rowsOf('there'));
    for (Map<String, Object> s : seats) {
      seatIds.name(s.get('id'));
      camperIds.name(s.get('camper'));
      groupIds.name(s.get('group'));
      blockIds.name(s.get('timeBlock'));
      offeringIds.name(s.get('offering'));
      choiceIds.name(s.get('linkedChoice'));
    }
    for (
      RulebookIds each : new List<RulebookIds>{
        camperIds,
        groupIds,
        divisionIds,
        blockIds,
        offeringIds,
        choiceIds,
        seatIds
      }
    ) {
      each.fix();
    }
  }

  /** A run held in memory, as ElectiveRunState holds one; its camp's words Shoresh's own. */
  private static ElectiveRunState runState() {
    ElectiveRunState state = (ElectiveRunState) JSON.deserialize(
      '{}',
      ElectiveRunState.class
    );
    state.run = new ElectiveRun__c(Season__r = new Season__c());
    // Deserialized, so field initializers did not run.
    state.live = new ElectiveTimes(
      new List<ScheduleDays.DayGrid>(),
      null,
      new Map<Id, Group__c>()
    );
    state.live.closed = new ElectiveClosedWeek();
    return state;
  }

  // ELECT-4.12: ElectiveLinkedSeats.
  private Object linkedSeats() {
    ElectiveRunState state = runState();
    state.linkedChoices = linkedChoices();
    Map<String, ElectivePeriod> byKey = new Map<String, ElectivePeriod>();
    for (Map<String, Object> t : rowsOf('times')) {
      ElectivePeriod at = new ElectivePeriod();
      at.key = (String) t.get('key');
      at.day = Date.valueOf((String) t.get('day'));
      at.blockId = blockIds.textOf(t.get('blockId'));
      at.divisionId = divisionIds.of(t.get('divisionId'));
      for (Object o : (List<Object>) t.get('offeringIds')) {
        at.offeringIds.add(offeringIds.of(o));
      }
      state.live.periods.add(at);
      byKey.put(at.key, at);
    }
    ElectiveLinkedSeats linked = new ElectiveLinkedSeats(state);
    for (Map<String, Object> s : rowsOf('sent')) {
      ElectiveSeatSaves.SeatIn seat = new ElectiveSeatSaves.SeatIn();
      seat.camperId = camperIds.of(s.get('camper'));
      seat.offeringId = offeringIds.of(s.get('offering'));
      seat.linkedChoiceId = choiceIds.of(s.get('linkedChoice'));
      linked.add(seat, byKey.get((String) s.get('time')));
    }
    linked.refuseIncomplete();
    return new Map<String, Object>{ 'ok' => true };
  }

  /** The linked choices with their divisions (Coverages__r) and periods (Times__r), in memory. */
  private List<LinkedChoice__c> linkedChoices() {
    List<Object> records = new List<Object>();
    for (Map<String, Object> c : rowsOf('linkedChoices')) {
      List<Object> coverages = new List<Object>();
      for (Object d : (List<Object>) c.get('divisions')) {
        coverages.add(
          record(
            Coverage__c.SObjectType,
            new Map<SObjectField, Object>{
              Coverage__c.Division__c => divisionIds.of(d)
            }
          )
        );
      }
      List<Object> times = new List<Object>();
      for (Map<String, Object> t : rows(c.get('times'))) {
        times.add(
          record(
            LinkedChoiceTime__c.SObjectType,
            new Map<SObjectField, Object>{
              LinkedChoiceTime__c.Weekday__c => t.get('weekday'),
              LinkedChoiceTime__c.TimeBlock__c => blockIds.of(t.get('block'))
            }
          )
        );
      }
      Map<String, Object> choice = record(
        LinkedChoice__c.SObjectType,
        new Map<SObjectField, Object>{
          LinkedChoice__c.Offering__c => offeringIds.of(c.get('offering')),
          LinkedChoice__c.AppliesTo__c => c.get('appliesTo')
        }
      );
      choice.put('Id', choiceIds.of(c.get('id')));
      choice.put(
        PackageSchema.childRelationship(
          LinkedChoice__c.SObjectType,
          Coverage__c.LinkedChoice__c
        ),
        children(coverages)
      );
      choice.put(
        PackageSchema.childRelationship(
          LinkedChoice__c.SObjectType,
          LinkedChoiceTime__c.LinkedChoice__c
        ),
        children(times)
      );
      records.add(choice);
    }
    return (List<LinkedChoice__c>) JSON.deserialize(
      JSON.serialize(records),
      List<LinkedChoice__c>.class
    );
  }

  private static Map<String, Object> record(
    SObjectType kind,
    Map<SObjectField, Object> values
  ) {
    Map<String, Object> result = new Map<String, Object>{
      'attributes' => new Map<String, Object>{
        'type' => PackageSchema.queryName(kind)
      }
    };
    for (SObjectField field : values.keySet()) {
      result.put(PackageSchema.queryName(field), values.get(field));
    }
    return result;
  }

  private static Map<String, Object> children(List<Object> records) {
    return new Map<String, Object>{
      'totalSize' => records.size(),
      'done' => true,
      'records' => records
    };
  }

  // CORE-6.22: ElectiveSeatDifference.Seen.
  private Object seatsSeen() {
    ElectiveSeatDifference.Seen seen = new ElectiveSeatDifference.Seen();
    List<Object> added = new List<Object>();
    for (Map<String, Object> s : rowsOf('seats')) {
      ElectiveSeatSaves.SeatIn seat = new ElectiveSeatSaves.SeatIn();
      seat.camperId = camperIds.of(s.get('camper'));
      seat.day = dayOf(s.get('day'));
      seat.blockId = (String) s.get('blockId');
      added.add(seen.add(seat));
    }
    return new Map<String, Object>{ 'added' => added };
  }

  private static Date dayOf(Object day) {
    return day == null ? null : Date.valueOf((String) day);
  }

  // CORE-6.22: ElectiveSeatDifference.
  private Object seatDifference() {
    ElectiveRunState state = runState();
    state.seats = new List<Assignment__c>();
    for (Map<String, Object> s : rowsOf('there')) {
      Assignment__c seat = seatOf(s);
      seat.Id = seatIds.of(s.get('id'));
      seat.Locked__c = s.get('locked') == true;
      seat.ByHand__c = s.get('byHand') == true;
      state.seats.add(seat);
    }
    ElectiveSeatDifference difference = new ElectiveSeatDifference(state);
    for (Map<String, Object> s : rowsOf('sent')) {
      difference.add(seatOf(s));
    }
    List<Object> inserts = new List<Object>();
    for (Integer i = 0; i < difference.inserts.size(); i++) {
      Assignment__c seat = (Assignment__c) difference.inserts.get(i);
      inserts.add(
        new Map<String, Object>{
          'camper' => camperIds.caseOf(seat.Camper__c),
          'group' => groupIds.caseOf(seat.Group__c),
          'day' => String.valueOf(seat.Date__c),
          'timeBlock' => blockIds.caseOf(seat.TimeBlock__c),
          'specialBlock' => seat.SpecialBlock__c,
          'offering' => offeringIds.caseOf(seat.Offering__c),
          'linkedChoice' => choiceIds.caseOf(seat.LinkedChoice__c)
        }
      );
    }
    List<Object> updates = new List<Object>();
    for (Integer i = 0; i < difference.updates.size(); i++) {
      Assignment__c seat = (Assignment__c) difference.updates.get(i);
      Assert.isFalse(seat.ByHand__c, 'an update is written unmarked');
      updates.add(
        new Map<String, Object>{
          'id' => seatIds.caseOf(seat.Id),
          'offering' => offeringIds.caseOf(seat.Offering__c),
          'group' => groupIds.caseOf(seat.Group__c),
          'linkedChoice' => choiceIds.caseOf(seat.LinkedChoice__c)
        }
      );
    }
    // In id order: the same seats are deleted either way (at once, or in parts on a large camp), so the order changes nothing.
    List<String> deletes = new List<String>();
    for (Assignment__c seat : difference.unlocked.values()) {
      deletes.add(seatIds.caseOf(seat.Id));
    }
    deletes.sort();
    return new Map<String, Object>{
      'inserts' => inserts,
      'updates' => updates,
      'deletes' => deletes
    };
  }

  private Assignment__c seatOf(Map<String, Object> s) {
    return new Assignment__c(
      Camper__c = camperIds.of(s.get('camper')),
      Group__c = groupIds.of(s.get('group')),
      Date__c = dayOf(s.get('day')),
      TimeBlock__c = blockIds.of(s.get('timeBlock')),
      SpecialBlock__c = (String) s.get('specialBlock'),
      Offering__c = offeringIds.of(s.get('offering')),
      LinkedChoice__c = choiceIds.of(s.get('linkedChoice'))
    );
  }
}
