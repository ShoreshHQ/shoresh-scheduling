/**
 * The seats Assign seats sends as part of a linked choice (electives slice E8; repo ADR 0018
 * choice 42; desktop ADR 2026-09-29-linked-elective-bundles; plan §5: the server never trusts the
 * browser blindly): each is a linked choice of the run's set, in that linked choice's offering, at
 * one of its periods (a weekday and a time block), at a time whose division it applies to; and a
 * camper placed in a linked choice is placed in every one of its periods this run can give it
 * (the run has that period for their division and offers the linked choice's offering there),
 * all or none. A period it can't give is left out, not refused (engine care PR 8; Greg, Q13).
 * Reads nothing: the run's linked choices and times come with ElectiveRunState. No message
 * names a camper.
 */
public with sharing class ElectiveLinkedSeats {
  private Map<Id, LinkedChoice__c> byId;
  private ElectiveTimes live;
  // camper|linked choice -> the periods ("Tuesday|<block>") sent.
  private Map<String, Set<String>> sent = new Map<String, Set<String>>();
  // camper|linked choice -> the division of the times sent.
  private Map<String, Id> divisionOf = new Map<String, Id>();
  // camper|linked choice that a new or changed seat is in: the only ones checked (ELECT-4.13).
  private Set<String> checked = new Set<String>();
  // camper|linked choice with a seat held as it is that does not match its linked choice.
  private Set<String> brokenAsHeld = new Set<String>();

  // The run, for the camp's words in a refusal.
  private ElectiveRunState state;

  public ElectiveLinkedSeats(ElectiveRunState runState) {
    state = runState;
    byId = new Map<Id, LinkedChoice__c>(runState.linkedChoices);
    live = runState.live;
  }

  /**
   * The seats Assign deletes because nothing was sent for them: a removed half of a linked choice is
   * a change, so the linked choice is checked and must be whole (ELECT-4.13).
   */
  public void removed(List<Assignment__c> gone) {
    for (Assignment__c seat : gone) {
      if (seat.LinkedChoice__c != null) {
        checked.add(seat.Camper__c + '|' + seat.LinkedChoice__c);
      }
    }
  }

  /**
   * Checks one new or changed seat sent; a seat that is not part of a linked choice has nothing to
   * check.
   */
  public void add(ElectiveSeatSaves.SeatIn seat, ElectivePeriod at) {
    if (seat.linkedChoiceId == null) {
      return;
    }
    String key = choiceKey(seat);
    checked.add(key);
    if (!matches(seat, at)) {
      throw refused();
    }
    record(seat, at, key);
  }

  /**
   * Notes a seat sent as it already is: checked only with a seat of its linked choice that is new or
   * differs (ELECT-4.13), though it still counts toward the linked choice being whole.
   */
  public void addHeld(ElectiveSeatSaves.SeatIn seat, ElectivePeriod at) {
    if (seat.linkedChoiceId == null) {
      return;
    }
    String key = choiceKey(seat);
    if (!matches(seat, at)) {
      brokenAsHeld.add(key);
      return;
    }
    record(seat, at, key);
  }

  private static String choiceKey(ElectiveSeatSaves.SeatIn seat) {
    return seat.camperId + '|' + seat.linkedChoiceId;
  }

  /** The seat is its linked choice's offering, at one of its periods, for the time's division. */
  private Boolean matches(ElectiveSeatSaves.SeatIn seat, ElectivePeriod at) {
    LinkedChoice__c choice = byId.get(seat.linkedChoiceId);
    return choice != null &&
      choice.Offering__c == seat.offeringId &&
      periodsOf(choice)
        .contains(
          periodKey(LinkedChoicePlaces.weekdayOf(at.day), at.blockId)
        ) &&
      appliesTo(choice, at);
  }

  private void record(
    ElectiveSeatSaves.SeatIn seat,
    ElectivePeriod at,
    String key
  ) {
    if (!sent.containsKey(key)) {
      sent.put(key, new Set<String>());
      divisionOf.put(key, at.divisionId);
    }
    sent.get(key)
      .add(periodKey(LinkedChoicePlaces.weekdayOf(at.day), at.blockId));
  }

  /** A camper placed in a linked choice has a seat in every one of its periods this run can give. */
  public void refuseIncomplete() {
    for (String key : brokenAsHeld) {
      if (checked.contains(key)) {
        throw refused();
      }
    }
    for (String key : sent.keySet()) {
      if (!checked.contains(key)) {
        continue;
      }
      LinkedChoice__c choice = byId.get(Id.valueOf(key.substringAfter('|')));
      if (!sent.get(key).equals(givenPeriods(choice, divisionOf.get(key)))) {
        throw refused();
      }
    }
  }

  /** Its periods the run has for the division with its offering offered there. */
  private Set<String> givenPeriods(LinkedChoice__c choice, Id divisionId) {
    Set<String> given = new Set<String>();
    for (ElectivePeriod each : live.periods) {
      if (
        each.divisionId == divisionId &&
        each.offeringIds.contains(choice.Offering__c)
      ) {
        given.add(
          periodKey(LinkedChoicePlaces.weekdayOf(each.day), each.blockId)
        );
      }
    }
    given.retainAll(periodsOf(choice));
    return given;
  }

  /** Whether the linked choice is for the time's division (All, Only these, All except). */
  public static Boolean appliesTo(LinkedChoice__c choice, ElectivePeriod at) {
    Set<Id> named = new Set<Id>();
    for (Coverage__c row : choice.Coverages__r) {
      named.add(row.Division__c);
    }
    if (choice.AppliesTo__c == 'OnlyThese') {
      return named.contains(at.divisionId);
    }
    if (choice.AppliesTo__c == 'AllExcept') {
      return !named.contains(at.divisionId);
    }
    return true;
  }

  private static Set<String> periodsOf(LinkedChoice__c choice) {
    Set<String> result = new Set<String>();
    for (LinkedChoiceTime__c row : choice.Times__r) {
      result.add(periodKey(row.Weekday__c, String.valueOf(row.TimeBlock__c)));
    }
    return result;
  }

  private static String periodKey(String weekday, String blockId) {
    // A special day's own time block ("b2") is in no linked choice (ADR 0018 choice 63).
    return weekday +
      '|' +
      (GridItems.isId(blockId) ? String.valueOf(Id.valueOf(blockId)) : blockId);
  }

  private SchedulingException refused() {
    CampLabels labels = state.labels();
    return new SchedulingException(
      AgentRefusal.reload(
        labels.withArticle('Seats').capitalize() +
          ' sent as part of ' +
          labels.withArticle('LinkedChoice') +
          ' doesn\'t match it.',
        'and assign again'
      )
    );
  }
}
