/**
 * What Assign seats would do, as its ask-first preview says it (AgentAssignElectiveSeats;
 * API-1.106): only the seats that change, as its save writes only what differs: how many are
 * placed, moved to another elective or taken out, how many stay as they are, and that locked seats
 * stay. The run's seats are read 200 rows at a time and held only as each one's place and
 * elective, never the whole run (CORE-6.22).
 */
public with sharing class AssignSeatsChange {
  private Integer placed = 0;
  private Integer moved = 0;
  private Integer takenOut = 0;
  private Integer same = 0;
  private Integer locked = 0;
  // The camp's words: "3 spots placed".
  private CampLabels words = CampLabels.modelTermsOnly();

  /**
   * A seat sent where no locked seat is: whether an unlocked seat is there now at that camper,
   * day and time, and its offering.
   */
  private void add(
    Boolean there,
    Id offeringThere,
    ElectiveSeatSaves.SeatIn seat
  ) {
    if (!there) {
      placed++;
    } else if (offeringThere == seat.offeringId) {
      // The camper keeps this elective, even when the save refreshes the seat's link or bunk.
      same++;
    } else {
      moved++;
    }
  }

  private String sentence() {
    List<String> changed = changes();
    List<String> kept = stays();
    return (changed.isEmpty()
        ? 'no ' + words.singularInSentence('Seats') + ' changes'
        : String.join(changed, ', ')) +
      (kept.isEmpty() ? '' : '; ' + String.join(kept, ', and ')) +
      '.';
  }

  private String counted(Integer count) {
    return count +
      ' ' +
      (count == 1
        ? words.singularInSentence('Seats')
        : words.pluralInSentence('Seats'));
  }

  private List<String> changes() {
    List<String> parts = new List<String>();
    if (placed > 0) {
      parts.add(counted(placed) + ' placed from the campers\' choices');
    }
    if (moved > 0) {
      parts.add(counted(moved) + ' moved to another elective');
    }
    if (takenOut > 0) {
      parts.add(counted(takenOut) + ' taken out');
    }
    return parts;
  }

  private List<String> stays() {
    List<String> parts = new List<String>();
    if (same > 0) {
      parts.add(
        counted(same) + (same == 1 ? ' stays as it is' : ' stay as they are')
      );
    }
    if (locked > 0) {
      parts.add(
        'the ' +
          locked +
          (locked == 1
            ? ' locked ' + words.singularInSentence('Seats') + ' stays'
            : ' locked ' + words.pluralInSentence('Seats') + ' stay')
      );
    }
    return parts;
  }

  /** What Assign of the seats sent would do to the run's seats now, in the camp's words. */
  public static String said(
    Id runId,
    CampLabels words,
    List<ElectiveSeatSaves.SeatIn> sent
  ) {
    // Each unlocked seat there now by its camper, day and time, with its offering; the locked
    // ones only counted, as Assign keeps every one. Read 200 rows at a time: never the whole run.
    Map<String, Id> unlocked = new Map<String, Id>();
    Set<String> locked = new Set<String>();
    for (List<Assignment__c> rows : [
      SELECT
        Camper__c,
        Date__c,
        TimeBlock__c,
        SpecialBlock__c,
        Offering__c,
        Locked__c
      FROM Assignment__c
      WHERE ElectiveRun__c = :runId
      WITH USER_MODE
    ]) {
      for (Assignment__c seat : rows) {
        hold(seat, unlocked, locked);
      }
    }
    // Every seat sent and every seat there now, held at once: this request's peak.
    HeapPeak.note('the preview comparing seats');
    AssignSeatsChange change = counted(unlocked, locked, sent);
    change.words = words;
    return change.sentence();
  }

  /**
   * Holds a seat there now as the preview compares it: a locked one's camper, day and time; an
   * unlocked one's with its offering (a later seat of the same takes its place).
   */
  @TestVisible
  private static void hold(
    Assignment__c seat,
    Map<String, Id> unlocked,
    Set<String> locked
  ) {
    String key = ElectiveSeatChecks.seatKey(
      seat.Camper__c,
      seat.Date__c,
      ElectiveSeatChecks.blockOf(seat)
    );
    if (ElectiveSeatChecks.kept(seat)) {
      locked.add(key);
    } else {
      unlocked.put(key, seat.Offering__c);
    }
  }

  /** The seats sent counted against those held: a pure rule, from what said read. */
  @TestVisible
  private static AssignSeatsChange counted(
    Map<String, Id> unlocked,
    Set<String> locked,
    List<ElectiveSeatSaves.SeatIn> sent
  ) {
    AssignSeatsChange change = new AssignSeatsChange();
    change.locked = locked.size();
    for (ElectiveSeatSaves.SeatIn seat : sent) {
      String key = ElectiveSeatChecks.seatKey(
        seat.camperId,
        seat.day,
        seat.blockId
      );
      if (locked.remove(key)) {
        // Kept as it is, counted with the locked seats already.
        continue;
      }
      Boolean there = unlocked.containsKey(key);
      change.add(there, there ? unlocked.remove(key) : null, seat);
    }
    change.takenOut = unlocked.size();
    return change;
  }

  /** The counts, for the rulebook's cases (ElectiveSeatReadCases). */
  @TestVisible
  private Map<String, Object> counts() {
    return new Map<String, Object>{
      'placed' => placed,
      'moved' => moved,
      'takenOut' => takenOut,
      'same' => same,
      'locked' => locked
    };
  }
}
