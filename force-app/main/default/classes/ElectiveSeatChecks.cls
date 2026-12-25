/**
 * What every seat saved is checked against (electives slice E7; repo ADR 0018 choices 31 and 32):
 * its camper is in the run, at a time their bunk holds the set on the run's schedule now, in an
 * offering the set has confirmed and that is open then. Shared by Assign seats and a change by
 * hand. No message names a camper.
 */
public with sharing class ElectiveSeatChecks {
  /** "camper|2027-07-06|block": one seat per camper per time (Assignment__c.Key__c's own). */
  public static String seatKey(Id camperId, Date day, String blockId) {
    return camperId + '|' + String.valueOf(day) + '|' + blockId;
  }

  /**
   * A seat Assign again and Start a new version keep: one a person locked. A move by hand is
   * locked; unlocked, it is Assign's to place again, as the desktop's regeneration rewrites every
   * unlocked seat (commitElectiveRun.js). The one answer every path uses (docs/protocol/elect.md).
   */
  public static Boolean kept(Assignment__c seat) {
    return seat.Locked__c == true;
  }

  /**
   * Whether Assign holds the seat as it is: kept, and not in something closed that week, whose
   * camper is seated again (ELECT-4.13).
   */
  public static Boolean held(ElectiveRunState state, Assignment__c seat) {
    return kept(seat) && !state.live.closed.offerings.contains(seat.Offering__c);
  }

  /**
   * The time the seat's camper takes there, refused when they have none there or its offering is
   * not one that time offers (not confirmed, not open to it, or not the set's).
   */
  public static ElectivePeriod offeredAt(
    ElectiveRunState state,
    ElectiveSeatSaves.SeatIn seat
  ) {
    Id groupId = state.groupOf(seat.camperId);
    ElectivePeriod at = seat.day == null ||
      seat.blockId == null
      ? null
      : state.live.periodOf(groupId, seat.day, seat.blockId);
    if (at == null) {
      throw new SchedulingException(
        AgentRefusal.reload(
          state.labels().withArticle('Seats').capitalize() +
            ' is at a time when that camper has no ' +
            state.run.ElectiveSet__r.Name +
            ' on the schedule.'
        )
      );
    }
    if (!at.offeringIds.contains(seat.offeringId)) {
      throw new SchedulingException(
        AgentRefusal.reload(
          state.labels().withArticle('Seats').capitalize() +
          ' is in something not offered then.'
        )
      );
    }
    return at;
  }

  /**
   * A seat's time block: the camp's time block, or on a day a special day replaces that special
   * day's own ("b2", ELECT-4.8), which is no record. Text, so both are one key.
   */
  public static String blockOf(Assignment__c seat) {
    return seat.TimeBlock__c != null
      ? String.valueOf(seat.TimeBlock__c)
      : seat.SpecialBlock__c;
  }

  /** Puts a time on a seat: a time block's Id in TimeBlock__c, a special day's own in SpecialBlock__c. */
  public static Assignment__c atBlock(Assignment__c seat, String blockId) {
    if (GridItems.isId(blockId)) {
      seat.TimeBlock__c = Id.valueOf(blockId);
    } else {
      seat.SpecialBlock__c = blockId;
    }
    return seat;
  }

  /**
   * A new seat for the run, at the time checked. A field set here is held by ElectiveSeatDifference's
   * inserts too, until the seat is written.
   */
  public static Assignment__c newSeat(
    ElectiveRunState state,
    ElectiveSeatSaves.SeatIn seat,
    ElectivePeriod at
  ) {
    return atBlock(
      new Assignment__c(
        ElectiveRun__c = state.run.Id,
        Camper__c = seat.camperId,
        Group__c = state.groupOf(seat.camperId),
        Date__c = at.day,
        Offering__c = seat.offeringId,
        LinkedChoice__c = seat.linkedChoiceId
      ),
      at.blockId
    );
  }

  /** Why an offering no longer takes a seat at a time: closed that week, or not offered to the group. */
  public static String whyNotOffered(
    ElectiveRunState state,
    Assignment__c seat,
    String activity
  ) {
    return state.live.closed.offerings.contains(seat.Offering__c)
      ? activity + ' is closed that week.'
      : activity +
        ' isn\'t offered to their ' +
        state.labels().singularInSentence('Group') +
        ' then.';
  }
}
