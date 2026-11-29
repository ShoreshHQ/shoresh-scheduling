/**
 * assign_elective_seats: Assign seats (or Assign again) on the Elective seats screen, through an
 * agent or the command line (docs/protocol/api.md API-1.67). Web address
 * /v1/assign_elective_seats. GET ?season=&week=&elective_set= answers what the screen reads to
 * assign (its run, ElectiveSeatsController.openRun, and the camp's words); the seats are worked out
 * where the screen works them out, outside Salesforce (the connector runs the screen's own
 * modules, shoreshElectiveSeats seats.js and shoreshElectiveEngine). POST {season, week,
 * elective_set, seen, seats, dropped} then saves them through the screen's own save
 * (ElectiveSeatsController.assignRead), only while the run is still as the agent read it (seen),
 * with the run locked; otherwise refused (409), nothing changed. It asks first (API-1.106): there is
 * no undo, and it replaces every seat that isn't locked. At a large camp's size (600 campers, 12,000
 * seats) the seats are held once, read as Assign reads them, and the run's seats are only counted
 * (CORE-6.22).
 */
@RestResource(urlMapping='/v1/assign_elective_seats')
global with sharing class AgentAssignElectiveSeats implements AgentRequest.Change, AgentAskFirst.Preview {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'week',
    'elective_set',
    'seen',
    'seats',
    'dropped'
  };

  // Seats read from the request a part at a time (CORE-6.22).
  private static final Integer READ_AT_ONCE = 500;

  // What the preview found and held: the request's Assign saves that, without reading it again.
  private AgentElectives.Run held;
  private Decimal seen;
  private List<ElectiveSeatSaves.SeatIn> sent;

  @HttpGet
  global static void get() {
    AgentRequest.answer(new WhatAssignReads());
  }

  /** The GET: what the screen reads to assign: its run and the camp's words. */
  private with sharing class WhatAssignReads implements AgentRequest.Read {
    public Set<String> fields() {
      return new Set<String>{ 'season', 'week', 'elective_set' };
    }

    public String run(Map<String, Object> asked) {
      AgentElectives.Run run = AgentElectives.committed(asked);
      ElectiveSeats.RunView view = ElectiveSeatsController.openRun(run.id);
      ElectiveSet__c electiveSet = [
        SELECT Season__c, Season__r.Camp__c
        FROM ElectiveSet__c
        WHERE Id = :view.run.setId
        WITH USER_MODE
      ];
      String answer = JSON.serialize(
        new Map<String, Object>{
          'view' => view,
          'labels' => CampLabels.forCamp(electiveSet.Season__r.Camp__c).all(),
          'dayNaming' => DayWords.namingOf(electiveSet.Season__c)
        },
        true
      );
      // The run's view and its text, held at once.
      HeapPeak.note();
      return answer;
    }
  }

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentAssignElectiveSeats());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  /**
   * What Assign does, said from the run as it is now (API-1.106): only the seats that change, as
   * its save writes only what differs (ElectiveSeatSaves.save).
   */
  public String preview(Map<String, Object> body) {
    heldAsSeen(body);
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
      WHERE ElectiveRun__c = :held.id
      WITH USER_MODE
    ]) {
      for (Assignment__c seat : rows) {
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
    }
    // Every seat sent and every seat there now, held at once: this request's peak.
    HeapPeak.note();
    Change change = new Change();
    change.words = held.labels();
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
    return 'This assigns ' +
      held.labels().pluralInSentence('Seats') +
      ' in ' +
      held.setName +
      ' in ' +
      held.weekName +
      ', in the Draft: ' +
      change.said() +
      ' There is no undo.';
  }

  /** The seats Assign would change, keep and leave locked. */
  private class Change {
    Integer placed = 0;
    Integer moved = 0;
    Integer takenOut = 0;
    Integer same = 0;
    Integer locked = 0;
    // The camp's words: "3 spots placed".
    CampLabels words = CampLabels.modelTermsOnly();

    /**
     * A seat sent where no locked seat is: whether an unlocked seat is there now at that camper,
     * day and time, and its offering.
     */
    void add(Boolean there, Id offeringThere, ElectiveSeatSaves.SeatIn seat) {
      if (!there) {
        placed++;
      } else if (offeringThere == seat.offeringId) {
        // The camper keeps this elective, even when the save refreshes the seat's link or bunk.
        same++;
      } else {
        moved++;
      }
    }

    String said() {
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
  }

  public String run(Map<String, Object> body) {
    if (held == null) {
      heldAsSeen(body);
    }
    ElectiveSeatSaves.AssignRequest request = new ElectiveSeatSaves.AssignRequest();
    request.runId = held.id;
    request.revision = seen;
    // The seats as read once (heldAsSeen), never written out and read again.
    request.seats = sent;
    ElectiveSeats.RunView view;
    try {
      request.dropped = (List<ElectiveSeatSaves.DroppedIn>) ScreenRequests.parsed(
        JSON.serialize(body.get('dropped') ?? new List<Object>()),
        List<ElectiveSeatSaves.DroppedIn>.class,
        'The seats'
      );
      // The screen's own Assign seats.
      view = ElectiveSeatsController.assignRead(request);
    } catch (Exception e) {
      throw new ShoreshException(
        held.labels().plural('Seats') +
          ' weren\'t assigned. ' +
          ScreenErrors.words(e)
      );
    }
    if (view.save != null) {
      // A large camp's: written in the background (ADR 0018 choice 59).
      return held.labels().plural('Seats') +
        ' in ' +
        held.setName +
        ' in ' +
        held.weekName +
        ' are being saved: ' +
        AgentSaveProgress.stillSaving();
    }
    return held.labels().plural('Seats') +
      ' assigned in ' +
      held.setName +
      ' in ' +
      held.weekName +
      '.';
  }

  /**
   * The run asked for, held while still as seen, with the seats sent read as Assign reads them.
   * The ticket has read the body already (AgentAskFirst): its seats are taken out of it as they
   * are read, so a large camp's are held once, not twice.
   */
  private void heldAsSeen(Map<String, Object> body) {
    held = AgentElectives.committed(body);
    seen = AgentElectives.seenOf(body, held);
    if (!(body.get('seats') instanceof List<Object>)) {
      throw unreadable();
    }
    AgentElectives.holdAsSeen(held, seen);
    sent = read((List<Object>) body.remove('seats'));
    HeapPeak.note();
  }

  /**
   * The seats sent, as Assign reads them, a part at a time, each part let go of as it is read;
   * refused when they can't be read.
   */
  private List<ElectiveSeatSaves.SeatIn> read(List<Object> given) {
    // The seats sent, untyped, before any is let go of.
    HeapPeak.note();
    List<ElectiveSeatSaves.SeatIn> result = new List<ElectiveSeatSaves.SeatIn>();
    try {
      for (Integer first = 0; first < given.size(); first += READ_AT_ONCE) {
        List<Object> part = new List<Object>();
        for (
          Integer i = first;
          i < Math.min(first + READ_AT_ONCE, given.size());
          i++
        ) {
          part.add(given[i]);
          given[i] = null;
        }
        result.addAll(
          (List<ElectiveSeatSaves.SeatIn>) JSON.deserialize(
            JSON.serialize(part),
            List<ElectiveSeatSaves.SeatIn>.class
          )
        );
      }
    } catch (Exception e) {
      throw unreadable();
    }
    return result;
  }

  private ShoreshException unreadable() {
    return new ShoreshException(
      'Those ' +
        held.labels().pluralInSentence('Seats') +
        ' could not be read. Download Shoresh\'s connector again from Settings in Shoresh.'
    );
  }
}
