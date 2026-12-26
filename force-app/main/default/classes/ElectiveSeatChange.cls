/**
 * One seat by hand (electives slice E7; repo ADR 0018 choice 32; desktop setElectiveAssignment.js
 * and DraftRunView.jsx). A move ("Move to…", or a name dropped on another offering) is a hand move
 * and locked, as the desktop makes it ("A move made by hand is a manual, locked placement"). A seat
 * locked already isn't moved until it is unlocked (ELECT-5.2; Greg, 2026-12-25). A
 * move into an offering already full then goes through and the offering shows over its seats
 * (Greg, 2026-11-07: a hand edit is never refused for a setup reason; the desktop refuses it). The
 * padlock locks or unlocks a seat as it is, a lock that no longer fits included. Undo and Redo put a
 * seat back as it was, its lock with it, or take it away again (putBack, ELECT-5.16). Checked as
 * Assign's seats are (ElectiveSeatChecks), with the run's revision. In user mode.
 */
public with sharing class ElectiveSeatChange {
  /** The seat (a camper, a day and a time block), and the offering to move it to or its lock. */
  public class ChangeRequest {
    public Id runId;
    public Decimal revision;
    public Id camperId;
    public Date day;
    public String blockId;
    public Id offeringId;
    public Boolean locked;
    public ElectiveSeatPutBack putBack;
  }

  public static ElectiveSeats.RunView change(ChangeRequest request) {
    refuseIncomplete(request);
    changeIn(ElectiveRunSeats.forOneSeat(request.runId), request);
    return ElectiveSeats.open(request.runId);
  }

  /**
   * The same change on a run held for one seat (ElectiveRunSeats.forOneSeat: an AI's move or lock
   * finds its camper and time in it first, so the run is read once); only the change's day's seats
   * are read, and run holds them as saved after.
   */
  public static void change(ElectiveRunSeats run, ChangeRequest request) {
    refuseIncomplete(request);
    changeIn(run, request);
  }

  private static void changeIn(ElectiveRunSeats run, ChangeRequest request) {
    ElectiveRunState state = run.state;
    run.readDay(request.day);
    state.refuseUnlessCurrent(request.revision);
    state.groupOf(request.camperId);
    Assignment__c seat = run.seatAt(
      request.camperId,
      request.day,
      request.blockId
    );
    if (takesAway(seat, request)) {
      save(state, seat, true);
    } else {
      Assignment__c result = changed(state, seat, request);
      save(state, result, false);
      if (seat == null) {
        run.added(result);
      }
    }
    // The run, its day's seats and the change, held at once.
    HeapPeak.note('one seat changed in a run read once');
  }

  /** Whether an Undo (or Redo) leaves the camper with no seat then, as before. */
  private static Boolean takesAway(Assignment__c seat, ChangeRequest request) {
    return seat != null &&
      request.putBack != null &&
      request.putBack.offeringId == null;
  }

  /** The seat as the request leaves it: as it was, moved, or locked or unlocked. */
  private static Assignment__c changed(
    ElectiveRunState state,
    Assignment__c seat,
    ChangeRequest request
  ) {
    if (request.putBack?.offeringId != null) {
      return request.putBack.asItWas(state, seat, request);
    }
    if (movesTo(seat, request)) {
      return moved(state, seat, request);
    }
    if (seat == null || request.locked == null) {
      throw new SchedulingException(nothingToChange(state, seat, request));
    }
    seat.Locked__c = request.locked;
    // Unlocked, a hand move is Assign's again (ElectiveSeatChecks.kept).
    seat.ByHand__c = seat.ByHand__c == true && request.locked;
    return seat;
  }

  /** The seat saved, or taken away, with the run's revision: both or neither. */
  private static void save(
    ElectiveRunState state,
    Assignment__c seat,
    Boolean goes
  ) {
    Savepoint before = Database.setSavepoint();
    try {
      if (goes) {
        ElectiveSeatSaves.deleteForGood(new List<Assignment__c>{ seat });
      } else {
        Database.upsert(seat, true, AccessLevel.USER_MODE);
      }
      state.bump(new ElectiveRun__c());
    } catch (Exception e) {
      Database.rollback(before);
      throw e;
    }
  }

  /** Why nothing changed: the camper already holds that offering then, or the seat is gone. */
  private static String nothingToChange(
    ElectiveRunState state,
    Assignment__c seat,
    ChangeRequest request
  ) {
    return seat != null &&
      seat.Offering__c == request.offeringId
      ? alreadyIn(request.camperId, request.offeringId)
      : AgentRefusal.reload(
          'That ' +
            state.labels().singularInSentence('Seats') +
            ' is no longer there.'
        );
  }

  /** "Ivy is already in Art then; nothing changed.": a move to the seat a camper holds. */
  public static String alreadyIn(String camper, String offering) {
    return camper + ' is already in ' + offering + ' then; nothing changed.';
  }

  /** "Locked: Ivy Snowberry · Monday · Period 2": a locked seat isn't moved (ELECT-5.2, LOCK-4.13). */
  private static String isLocked(Id camperId, ElectivePeriod at) {
    return 'Locked: ' +
      nameOf(camperId) +
      ' · ' +
      DayWords.say(at.day) +
      ' · ' +
      at.blockName;
  }

  private static String nameOf(Id camperId) {
    return [SELECT Name FROM Camper__c WHERE Id = :camperId WITH USER_MODE]
    .Name;
  }

  private static String alreadyIn(Id camperId, Id offeringId) {
    return alreadyIn(
      nameOf(camperId),
      [
        SELECT Activity__r.Name
        FROM Offering__c
        WHERE Id = :offeringId
        WITH USER_MODE
      ]
      .Activity__r.Name
    );
  }

  private static void refuseIncomplete(ChangeRequest request) {
    if (
      request == null ||
      request.runId == null ||
      request.camperId == null ||
      request.day == null ||
      request.blockId == null
    ) {
      throw ScreenRequests.notSent(
        'The change',
        'ElectiveSeatChange: a request missing its run, camper, day or time'
      );
    }
  }

  private static Boolean movesTo(Assignment__c seat, ChangeRequest request) {
    return request.offeringId != null &&
      (seat == null ||
      seat.Offering__c != request.offeringId);
  }

  /** The seat in its new offering, by hand and locked (a new seat when the camper had none). */
  private static Assignment__c moved(
    ElectiveRunState state,
    Assignment__c seat,
    ChangeRequest request
  ) {
    ElectiveSeatSaves.SeatIn wanted = new ElectiveSeatSaves.SeatIn();
    wanted.camperId = request.camperId;
    wanted.day = request.day;
    wanted.blockId = request.blockId;
    wanted.offeringId = request.offeringId;
    ElectivePeriod at = ElectiveSeatChecks.offeredAt(state, wanted);
    if (seat != null && ElectiveSeatChecks.held(state, seat)) {
      throw new SchedulingException(isLocked(request.camperId, at));
    }
    Assignment__c result = seat == null
      ? ElectiveSeatChecks.newSeat(state, wanted, at)
      : seat;
    result.Offering__c = request.offeringId;
    // Moved by hand, it is no longer one period of a linked choice taken as a set.
    result.LinkedChoice__c = null;
    result.ByHand__c = true;
    result.Locked__c = true;
    return result;
  }
}
