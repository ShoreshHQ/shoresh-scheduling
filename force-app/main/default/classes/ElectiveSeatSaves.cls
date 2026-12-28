/**
 * Assign seats, and Assign again (electives slice E7; repo ADR 0018 choice 31; plan §5): the seats
 * the browser worked out (c/electiveEngine) in place of the run's unlocked ones. The browser
 * does the arithmetic; the server never trusts it blindly, and checks what it saves
 * (ElectiveSeatChecks): the run is committed and at the revision the screen read; every seat's
 * camper is in the run, at a time their bunk holds the set on the run's schedule now, once per
 * camper per time, in an offering the set has confirmed and that is open then; no locked seat
 * changes (Assign keeps every one and fills only what is left); no offering gets more campers
 * than its seats beyond what locks alone hold (ElectiveSeatTally); and a seat of a linked choice
 * is at one of its periods, for a division it applies to, with every other period of it
 * (ElectiveLinkedSeats, slice E8). In user mode. No message names
 * a camper.
 */
public with sharing class ElectiveSeatSaves {
  // What worked the seats out (ElectiveRun__c.EngineVersion__c): ADR 0016's engine.
  public static final String ENGINE_VERSION = 'electiveEngine 1';

  // The most rows one request writes itself; a save past it is written in the background
  // (ElectiveBigSave). Under Salesforce's 10,000 rows a request may write, and low enough that the
  // whole request stays under half its CPU time (CORE-6.22): measured in the namespaced test org
  // (2026-12-07), an AI's Assign writing 9,480 seats in one request took 4.9 to 5.9 s of the 10 s,
  // and one writing 6,980 seats 4.2 to 4.3 s; writing is about 0.6 ms a row.
  @TestVisible
  private static final Integer ONE_SAVE_ROWS = 6000;
  @TestVisible
  private static Integer rowBound = ONE_SAVE_ROWS;
  // What a seat changed in place counts as against ONE_SAVE_ROWS, so the largest Assign again one
  // request saves stays under half its CPU time too (measured as above: 5,980 seats moved took 5.8
  // to 5.9 s; 2,980, the most now, 2.9 to 3.9 s).
  @TestVisible
  private static final Integer CHANGED_SEAT_ROWS = 2;

  /** Whether a save of this many rows fits one request (else ElectiveBigSave writes it). */
  public static Boolean fitsOneSave(Integer rows) {
    return rows <= rowBound;
  }

  /** How many campers one request removes (each deleted, then emptied from the Recycle Bin). */
  public static Integer campersAtOnce() {
    return rowBound / 2;
  }

  /** Assign seats: every seat the engine placed, and what did not run. */
  public class AssignRequest {
    public Id runId;
    public Decimal revision;
    public List<SeatIn> seats = new List<SeatIn>();
    public List<DroppedIn> dropped = new List<DroppedIn>();
    // The offerings closed that week when the seats were read (ELECT-4.13); a change since refuses.
    public List<Id> closedOfferingIds = new List<Id>();
  }

  /** One seat: a camper, a day and time block, an offering, and the linked choice it is part of. */
  public class SeatIn {
    public Id camperId;
    public Date day;
    // A time block's Id, or a special day's own time block ("b2", ELECT-4.8).
    public String blockId;
    public Id offeringId;
    public Id linkedChoiceId;
  }

  /** An offering that did not run at a time (t): its activity (a), had (h) and needed (m). */
  public class DroppedIn {
    public String t;
    public Id a;
    public Integer h;
    public Integer m;
  }

  /** Replaces the unlocked seats with the ones sent, after checking them, writing only what differs. */
  public static ElectiveSeats.RunView assign(AssignRequest request) {
    saveAssigned(request);
    return ElectiveSeats.open(request.runId);
  }

  /**
   * The same save, without reading the run back for a screen: an AI's (AgentAssignElectiveSeats),
   * which says only whether it is done or being written in the background (true), so a large camp's
   * 12,000 seats aren't read a third time in one request (CORE-6.22).
   */
  public static Boolean saveAssigned(AssignRequest request) {
    refuseUnsent(request);
    ElectiveRunState state = ElectiveRunState.held(request.runId);
    state.refuseUnlessCurrent(request.revision);
    refuseUnreadable(state);
    refuseClosedChanged(state, request);
    ElectiveSeatTally tally = new ElectiveSeatTally(state);
    Map<String, Assignment__c> locked = tally.addLocks();
    ElectiveLinkedSeats linked = new ElectiveLinkedSeats(state);
    // Each seat sent is set beside the one there now as it is checked, so a large camp's rows to
    // write are worked out without holding every new seat as well (CORE-6.22).
    ElectiveSeatDifference difference = new ElectiveSeatDifference(state);
    ElectiveSeatDifference.Seen seen = new ElectiveSeatDifference.Seen();
    for (Integer i = 0; i < request.seats.size(); i++) {
      SeatIn seat = request.seats[i];
      // Checked from here on: the seat sent is let go of.
      request.seats[i] = null;
      String key = ElectiveSeatChecks.seatKey(
        seat.camperId,
        seat.day,
        seat.blockId
      );
      if (!seen.add(seat)) {
        throw new SchedulingException(
          'Two ' +
            state.labels().pluralInSentence('Seats') +
            ' were sent for one camper at one time. Assign Again.'
        );
      }
      if (locked.containsKey(key)) {
        refuseLockChanged(state, locked.get(key), seat.offeringId);
        continue;
      }
      ElectivePeriod at = ElectiveSeatChecks.offeredAt(state, seat);
      // A seat sent as it already is (one held beside the closed ones' campers) is counted but not
      // checked as new: a limit lowered or a linked choice half moved since is not its fault.
      if (difference.add(ElectiveSeatChecks.newSeat(state, seat, at))) {
        tally.add(at, seat.offeringId);
        linked.add(seat, at);
      } else {
        tally.addHeld(at, seat.offeringId);
        linked.addHeld(seat, at);
      }
    }
    HeapPeak.note('the seats checked');
    linked.removed(difference.unlocked.values());
    linked.refuseIncomplete();
    tally.refuseOver();
    return save(state, difference, request.dropped);
  }

  private static void refuseUnsent(AssignRequest request) {
    if (request == null || request.runId == null || request.seats == null) {
      throw ScreenRequests.notSent(
        'The seats',
        'ElectiveSeatSaves: a request missing its run or seats'
      );
    }
  }

  /**
   * What is closed that week is what the screen saw, or nothing is changed: a seat it counted as a
   * lock may be none now, and one it moved may not need moving (ELECT-4.13).
   */
  private static void refuseClosedChanged(
    ElectiveRunState state,
    AssignRequest request
  ) {
    Set<Id> saw = new Set<Id>(
      request.closedOfferingIds == null
        ? new List<Id>()
        : request.closedOfferingIds
    );
    if (!saw.equals(state.live.closed.offerings)) {
      throw new SchedulingException(
        AgentRefusal.reload(
          'What is closed that week has changed since you opened these ' +
            state.labels().pluralInSentence('Seats') +
            '.',
          'and assign again'
        )
      );
    }
  }

  /**
   * Writes the difference. When even that is more rows than one save can take, it is
   * written in the background (true).
   */
  private static Boolean save(
    ElectiveRunState state,
    ElectiveSeatDifference difference,
    List<DroppedIn> dropped
  ) {
    HeldRows inserts = difference.inserts;
    HeldRows updates = difference.updates;
    List<Assignment__c> deletes = difference.unlocked.values();
    HeapPeak.note('the rows to write built');
    ElectiveRun__c finished = new ElectiveRun__c(
      TimesFingerprint__c = state.live.fingerprint(),
      EngineVersion__c = ENGINE_VERSION,
      Dropped__c = droppedText(state, dropped)
    );
    // A deleted seat counts twice: deleted, then emptied from the Recycle Bin (plan §3, "Real
    // deletion"), so Assign again at a large camp never fills the camp's Recycle Bin with seats.
    if (
      !fitsOneSave(
        inserts.size() +
          CHANGED_SEAT_ROWS * updates.size() +
          2 * deletes.size() +
          1
      )
    ) {
      // More than one request can write: in the background, a part at a time (ADR 0018 choice 59).
      AssignRows background = new AssignRows(state.run.Id, finished);
      background.deleting(deletes);
      background.updates = updates;
      background.inserts = inserts;
      background.begin();
      return true;
    }
    Savepoint before = Database.setSavepoint();
    try {
      deleteForGood(deletes);
      Database.update(updates.takeAll(), true, AccessLevel.USER_MODE);
      Database.insert(inserts.takeAll(), true, AccessLevel.USER_MODE);
      state.bump(finished);
    } catch (Exception e) {
      Database.rollback(before);
      throw e;
    }
    return false;
  }

  /** Assign's rows in the background; the last part sets what the run was assigned with. */
  public with sharing class AssignRows extends ElectiveGivenRows {
    private ElectiveRun__c finished;

    public AssignRows(Id runId, ElectiveRun__c finished) {
      super(runId);
      this.finished = finished;
    }

    public override void finish() {
      finishRun(finished.clone(false));
    }
  }

  /**
   * Rows of one kind (seats no longer wanted; Clear's choices, runs and campers) deleted and
   * emptied from the Recycle Bin. One kind a call: Salesforce refuses a call whose rows switch kind
   * more than ten times, counted 200 rows at a time.
   */
  public static void deleteForGood(List<SObject> rows) {
    if (!rows.isEmpty()) {
      Database.delete(rows, true, AccessLevel.USER_MODE);
      // Tried before asking and taken back (API-1.181): the rows stay where the rollback puts them.
      if (!AgentAskFirst.trying) {
        Database.emptyRecycleBin(rows);
      }
    }
  }

  private static void refuseUnreadable(ElectiveRunState state) {
    if (!state.live.unreadable.isEmpty()) {
      throw new SchedulingException(
        'A day of the schedule could not be read (' +
          String.join(state.live.unreadable, '; ') +
          '), so no ' +
          state.labels().pluralInSentence('Seats') +
          ' were assigned.'
      );
    }
  }

  private static void refuseLockChanged(
    ElectiveRunState state,
    Assignment__c held,
    Id offeringId
  ) {
    if (held.Offering__c != offeringId) {
      throw new SchedulingException(
        AgentRefusal.reload(
          'A locked ' +
            state.labels().singularInSentence('Seats') +
            ' was changed.',
          'and assign again'
        )
      );
    }
  }

  /** What did not run, kept as sent when it names a time and an activity of this run. */
  private static String droppedText(
    ElectiveRunState state,
    List<DroppedIn> dropped
  ) {
    Set<Id> activities = new Set<Id>();
    for (Offering__c offering : state.offerings) {
      activities.add(offering.Activity__c);
    }
    List<DroppedIn> kept = new List<DroppedIn>();
    for (DroppedIn each : dropped == null ? new List<DroppedIn>() : dropped) {
      if (isKnown(each, state, activities)) {
        kept.add(each);
      }
    }
    return kept.isEmpty() ? null : JSON.serialize(kept, true);
  }

  private static Boolean isKnown(
    DroppedIn each,
    ElectiveRunState state,
    Set<Id> activities
  ) {
    return each != null &&
      state.live.periodAt(each.t) != null &&
      activities.contains(each.a) &&
      each.h != null &&
      each.h >= 0 &&
      each.m != null &&
      each.m >= 0;
  }
}
