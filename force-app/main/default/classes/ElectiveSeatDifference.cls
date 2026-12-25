/**
 * The difference Assign writes (ElectiveSeatSaves), worked out seat by seat as each is checked,
 * so a large camp's rows to write are found without holding every new seat as well (CORE-6.22):
 * a seat already at a camper's day and time is kept (or its offering changed in place), the rest
 * inserted, and unlocked seats nothing was sent for deleted. And the camper times seats were sent
 * for (Seen), so two at one camper and time are refused.
 */
public with sharing class ElectiveSeatDifference {
  // The unlocked seats there now, by camper, day and time; what is left at the end goes.
  public Map<String, Assignment__c> unlocked = new Map<String, Assignment__c>();
  // The rows to write, held as their values (HeldRows: a large camp's 12,000 held as records take
  // most of a request's heap once the namespace lengthens every field's name).
  public HeldRows inserts = new HeldRows(
    Assignment__c.SObjectType,
    new List<SObjectField>{
      Assignment__c.ElectiveRun__c,
      Assignment__c.Camper__c,
      Assignment__c.Group__c,
      Assignment__c.Date__c,
      Assignment__c.TimeBlock__c,
      Assignment__c.SpecialBlock__c,
      Assignment__c.Offering__c,
      Assignment__c.LinkedChoice__c
    }
  );
  public HeldRows updates = new HeldRows(
    Assignment__c.SObjectType,
    new List<SObjectField>{
      Assignment__c.Id,
      Assignment__c.Offering__c,
      Assignment__c.Group__c,
      Assignment__c.LinkedChoice__c,
      Assignment__c.ByHand__c,
      Assignment__c.Locked__c
    }
  );

  public ElectiveSeatDifference(ElectiveRunState state) {
    for (Assignment__c seat : state.seats) {
      if (!ElectiveSeatChecks.held(state, seat)) {
        unlocked.put(keyOf(seat), seat);
      }
    }
    // Held by kind from here (the locks by ElectiveSeatTally, these here), and nothing else
    // reads them: each one a seat sent is set beside is let go of as it is (CORE-6.22).
    state.seats = new List<Assignment__c>();
  }

  /**
   * A new seat, checked: inserted, or written over the one there when it differs. True when it is
   * new or differs; false when it is the seat there as it is (nothing is written), which is not
   * checked again as a new one (ELECT-4.13).
   */
  public Boolean add(Assignment__c seat) {
    Assignment__c held = unlocked.remove(keyOf(seat));
    if (held == null) {
      // Every field ElectiveSeatChecks.newSeat sets, in inserts' order.
      inserts.add(
        new List<Object>{
          seat.ElectiveRun__c,
          seat.Camper__c,
          seat.Group__c,
          seat.Date__c,
          seat.TimeBlock__c,
          seat.SpecialBlock__c,
          seat.Offering__c,
          seat.LinkedChoice__c
        }
      );
      return true;
    }
    if (changes(held, seat)) {
      updates.add(
        new List<Object>{
          held.Id,
          seat.Offering__c,
          seat.Group__c,
          seat.LinkedChoice__c,
          false,
          // A locked seat in something closed is seated again, unlocked (ELECT-4.13).
          false
        }
      );
      return true;
    }
    return false;
  }

  private String keyOf(Assignment__c seat) {
    return ElectiveSeatChecks.seatKey(
      seat.Camper__c,
      seat.Date__c,
      ElectiveSeatChecks.blockOf(seat)
    );
  }

  private static Boolean changes(Assignment__c held, Assignment__c seat) {
    return held.Offering__c != seat.Offering__c ||
      held.Group__c != seat.Group__c ||
      held.LinkedChoice__c != seat.LinkedChoice__c ||
      held.ByHand__c == true ||
      held.Locked__c == true;
  }

  /**
   * The camper times seats were sent for: by camper, each time (day and time block) a small
   * number, rather than 12,000 keys.
   */
  public class Seen {
    Map<String, Integer> times = new Map<String, Integer>();
    Map<String, Set<Integer>> byCamper = new Map<String, Set<Integer>>();

    /** False when this camper already had a seat at this time. */
    public Boolean add(ElectiveSeatSaves.SeatIn seat) {
      String dayAndBlock = String.valueOf(seat.day) + '|' + seat.blockId;
      Integer index = times.get(dayAndBlock);
      if (index == null) {
        index = times.size();
        times.put(dayAndBlock, index);
      }
      String camper = String.valueOf(seat.camperId);
      Set<Integer> taken = byCamper.get(camper);
      if (taken == null) {
        taken = new Set<Integer>();
        byCamper.put(camper, taken);
      }
      return taken.add(index);
    }
  }
}
