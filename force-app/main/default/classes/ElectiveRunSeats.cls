/**
 * One elective run, read once (electives slice E7; repo ADR 0018 choices 28 to 37): who sits where,
 * which offering is over its seats, and the run's revision, all answered from the one
 * ElectiveRunState a request reads, so an AI's move or lock reads its run once, not once to look up
 * the camper and twice more to change and count (CORE-6.22). The seats screen's view is drawn from
 * it (view). The seat arithmetic the screen does stays in the browser (ADR 0018).
 *
 * Over its seats is counted one way (ElectiveSeatCounts, ELECT-4.11) and said in one sentence
 * ("Swim is over its seats on Monday, Period 1: 3 of 2."), in the camp's words: to an AI after a
 * move and in its read (ELECT-4.5), and as Finalize's refusal (ELECT-5.7).
 */
public with sharing class ElectiveRunSeats {
  public final ElectiveRunState state;
  // A run read for a change of one seat: its seats read one day at a time (readDay).
  private ElectiveRunState.OneDay dayByDay;

  public ElectiveRunSeats(ElectiveRunState state) {
    this.state = state;
  }

  /** The run as it is now, or refused when it is not there. */
  public static ElectiveRunSeats read(Id runId) {
    return new ElectiveRunSeats(new ElectiveRunState(runId));
  }

  /**
   * The run held for a change of one seat, its seats not read until the change's day is known
   * (readDay): its campers, times and electives are found first (names), then that day's seats
   * are the only ones changed and counted (seatAt, overAt), so a large camp's seats are never all
   * held for it (CORE-6.22).
   */
  public static ElectiveRunSeats forOneSeat(Id runId) {
    // Held first, so two saves of one run take turns (ElectiveRunState.hold).
    ElectiveRunState.hold(runId);
    ElectiveRunState.OneDay given = new ElectiveRunState.OneDay(runId);
    ElectiveRunSeats result = new ElectiveRunSeats(given.state);
    result.dayByDay = given;
    return result;
  }

  /** The day's seats, for a run read for one seat (forOneSeat); a whole run has them all. */
  public void readDay(Date day) {
    if (dayByDay != null) {
      dayByDay.readDay(day);
    }
  }

  /** The run's revision alone, the one every save is sent with; refused when it is not there. */
  public static Decimal revisionOf(Id runId) {
    List<ElectiveRun__c> found = [
      SELECT Revision__c
      FROM ElectiveRun__c
      WHERE Id = :runId
      WITH USER_MODE
    ];
    // Gone: refused as the run's own read refuses it.
    return found.isEmpty()
      ? new ElectiveRunState(runId).run.Revision__c
      : found[0].Revision__c;
  }

  /** The run as the screen shows it; its seats are handed over to it (state.seats is used up). */
  public ElectiveSeats.RunView view() {
    wholeRunOnly();
    return ElectiveSeats.viewOf(state);
  }

  /**
   * Refused on a run read for one seat (forOneSeat): it holds one day's seats, so a view or an over
   * list of it would quietly leave the other days out.
   */
  private void wholeRunOnly() {
    if (dayByDay != null) {
      throw new IllegalArgumentException(
        'ElectiveRunSeats: a run read for one seat holds one day\'s seats only'
      );
    }
  }

  // ---------------------------------------------------------------- who sits where

  /** The run's campers, times and electives found by the names an AI says them by. */
  public ElectiveRunNames names() {
    return new ElectiveRunNames(state);
  }

  /** The camper's seat on that day and time block, or null. */
  public Assignment__c seatAt(Id camperId, Date day, String blockId) {
    String key = ElectiveSeatChecks.seatKey(camperId, day, blockId);
    for (Assignment__c seat : state.seats) {
      if (
        ElectiveSeatChecks.seatKey(
          seat.Camper__c,
          seat.Date__c,
          ElectiveSeatChecks.blockOf(seat)
        ) == key
      ) {
        return seat;
      }
    }
    return null;
  }

  /** A seat this request added to the run (a camper given one by hand), read as if read with it. */
  public void added(Assignment__c seat) {
    state.seats.add(seat);
  }

  // ---------------------------------------------------------------- over its seats

  /**
   * Each offering over its seats at one of the run's times, as the screen's "over Seats" problems
   * list them: by time, then by offering, as the run reads them. Empty when none is over. Of a
   * whole run (read, or ElectiveRunState's); refused on one read for one seat (wholeRunOnly).
   */
  public List<String> overSeats() {
    wholeRunOnly();
    DayWords.use(state.run.Season__c);
    ElectiveSeatCounts counts = counts();
    List<String> lines = new List<String>();
    for (ElectivePeriod period : state.shown.periods) {
      for (Offering__c offering : state.offerings) {
        String over = overWords(period, offering, counts);
        if (over != null) {
          lines.add(over);
        }
      }
    }
    return lines;
  }

  /**
   * The offering the camper sits in on that day and block, if it is over its seats at the time the
   * camper takes then, or null: a time is per division, so another division's campers in it then
   * are not counted.
   */
  public String overAt(Id camperId, ElectivePeriod at) {
    Assignment__c seat = seatAt(camperId, at.day, at.blockId);
    ElectivePeriod campersTime = seat == null
      ? null
      : state.shown.periodOf(state.groupOf(camperId), at.day, at.blockId);
    return campersTime == null
      ? null
      : overWords(
          campersTime,
          state.offeringsById.get(seat.Offering__c),
          counts()
        );
  }

  /**
   * The screen's "needs its seats chosen" for an offering on the table with blank or 0 seats,
   * seated with no limit (ELECT-4.1), or null.
   */
  public String noSeatsSet(ElectiveSeats.OfferingInfo offering) {
    return offering.proposed != true &&
      offering.noLimit != true &&
      ElectiveSeatCounts.limitOf(offering) == null
      ? 'Choose how many ' +
        state.labels().pluralInSentence('Seats') +
        ' "' +
        offering.name +
        '" has: none are set, so it is seated with no limit.'
      : null;
  }

  /**
   * Each offering's "needs its seats chosen" line, in the screen's order (ELECT-4.1): of the run's
   * offerings, read whole even for one seat, so it needs none of the seats.
   */
  public List<String> noSeatsSet() {
    List<String> lines = new List<String>();
    for (Offering__c offering : state.offerings) {
      String unset = noSeatsSet(ElectiveSeats.offeringInfo(offering));
      if (unset != null) {
        lines.add(unset);
      }
    }
    return lines;
  }

  /**
   * Campers per offering at each of the run's times, as the screen counts them: a seat of a camper
   * no longer in the run (withdrawn, API-4.3) is not counted, as the screen leaves it off.
   */
  private ElectiveSeatCounts counts() {
    ElectiveSeatCounts counts = new ElectiveSeatCounts(state.shown.periods);
    for (Assignment__c seat : state.seats) {
      Preference__c pref = state.byCamper.get(seat.Camper__c);
      if (pref != null) {
        counts.seat(
          pref.Group__c,
          ElectiveTimes.slotOf(seat.Date__c, ElectiveSeatChecks.blockOf(seat)),
          seat.Offering__c
        );
      }
    }
    return counts;
  }

  /** "Swim is over its seats on Monday, Period 1: 3 of 2.", or null when it is not over then. */
  private String overWords(
    ElectivePeriod period,
    Offering__c offering,
    ElectiveSeatCounts counts
  ) {
    Integer seats = ElectiveSeatCounts.limitOf(offering);
    Integer count = counts.at(period, offering.Id);
    return seats != null &&
      count > seats
      ? offering.Activity__r.Name +
        ' is over its ' +
        state.labels().pluralInSentence('Seats') +
        ' on ' +
        period.words() +
        ': ' +
        count +
        ' of ' +
        seats +
        '.'
      : null;
  }
}
