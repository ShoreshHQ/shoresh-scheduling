/**
 * assign_elective_seats: Assign seats (or Assign again) on the Elective seats screen, through an
 * agent or the command line (docs/protocol/api.md API-1.67). Web address
 * /v1/assign_elective_seats. GET ?season=&week=&elective_set= answers what the screen reads to
 * assign (its run, ElectiveSeatsController.openRun, and the camp's words); the seats are worked out
 * where the screen works them out, outside Salesforce (the connector runs the screen's own
 * modules, electiveSeats asking.js and electiveEngine). POST {season, week,
 * elective_set, seen, seats, dropped} then saves them through the screen's own save
 * (ElectiveSeatSaves.saveAssigned, behind ElectiveSeatsController.assignSeats), only while the run is still as the agent read it (seen),
 * with the run locked; otherwise refused (409), nothing changed. It asks first (API-1.106): there is
 * no undo, and it replaces every seat that isn't locked. At a large camp's size (600 campers, 12,000
 * seats) the seats are held once, read as Assign reads them, and the run's seats are only counted
 * (CORE-6.22).
 */
@RestResource(urlMapping='/v1/assign_elective_seats')
global with sharing class AgentAssignElectiveSeats implements AgentRequest.ReadsItsOwnBody, AgentAskFirst.Preview {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'week',
    'elective_set',
    'seen',
    'seats',
    'dropped',
    'closed'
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

  /**
   * The GET: what the screen reads to assign, its run (ElectiveSeats.openForAssign: each seat with
   * only what Assign and its count read) and the camp's words.
   */
  private with sharing class WhatAssignReads implements AgentRequest.Read {
    public Set<String> fields() {
      return new Set<String>{ 'season', 'week', 'elective_set' };
    }

    public String run(Map<String, Object> asked) {
      AgentElectives.Run run = AgentElectives.committed(asked);
      Map<String, Object> view;
      try {
        view = ElectiveSeats.openForAssign(run.id);
      } catch (Exception e) {
        // As the screen's openRun refuses it.
        throw ScreenErrors.ofLoading(e);
      }
      ElectiveSet__c electiveSet = [
        SELECT Season__c, Season__r.Name, Season__r.Camp__c
        FROM ElectiveSet__c
        WHERE
          Id = :Id.valueOf(
            (String) ((Map<String, Object>) view.get('run')).get('setId')
          )
        WITH USER_MODE
      ];
      String answer = JSON.serialize(
        new Map<String, Object>{
          // The season it used, said here (API-1.108), so the runner never copies a large
          // camp's answer to say it (AgentRequest.said; CORE-6.22).
          'season' => electiveSet.Season__r.Name,
          'view' => view,
          'labels' => CampLabels.forCamp(electiveSet.Season__r.Camp__c).all(),
          'dayNaming' => DayWords.namingOf(electiveSet.Season__c)
        },
        true
      );
      // The run's view and its text, held at once.
      HeapPeak.note('the run read for Assign');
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
   * The body, its seats read as Assign reads them in one typed pass and held (AssignSeatsBody;
   * AgentRequest.ReadsItsOwnBody). One that can't be read so is read the usual way.
   */
  public Map<String, Object> sent() {
    // Nothing held from a request this door answered before.
    sent = null;
    Blob given = RestContext.request.requestBody;
    AssignSeatsBody read = given == null
      ? null
      : AssignSeatsBody.read(given.toString());
    // The body as sent and its seats as read, held at once.
    HeapPeak.note('the body read typed');
    if (read == null) {
      return AgentFields.sent();
    }
    // Read: nothing reads the body again (SeasonAsked takes the season from these fields), so its
    // 1.4 MB at a large camp is let go of.
    RestContext.request.requestBody = null;
    sent = read.seats;
    return read.fields;
  }

  /**
   * What Assign does, said from the run as it is now (API-1.106): only the seats that change, as
   * its save writes only what differs (ElectiveSeatSaves.save).
   */
  public String preview(Map<String, Object> body) {
    heldAsSeen(body);
    return 'This assigns ' +
      held.labels().pluralInSentence('Seats') +
      ' in ' +
      held.setName +
      ' in ' +
      held.weekName +
      ', in the Draft: ' +
      AssignSeatsChange.said(held.id, held.labels(), sent) +
      ' There is no undo.';
  }

  public String run(Map<String, Object> body) {
    AgentAskFirst.requireAsked(this);
    if (held == null) {
      heldAsSeen(body);
    }
    ElectiveSeatSaves.AssignRequest request = new ElectiveSeatSaves.AssignRequest();
    request.runId = held.id;
    request.revision = seen;
    // The seats as read once (heldAsSeen), never written out and read again; held by the request
    // alone, so the save can let go of them once checked.
    request.seats = sent;
    sent = null;
    Boolean inBackground;
    try {
      request.dropped = (List<ElectiveSeatSaves.DroppedIn>) ScreenRequests.parsed(
        JSON.serialize(body.get('dropped') ?? new List<Object>()),
        List<ElectiveSeatSaves.DroppedIn>.class,
        'The seats'
      );
      // What was closed when the seats were worked out (ELECT-4.13): a change since refuses.
      request.closedOfferingIds = (List<Id>) ScreenRequests.parsed(
        JSON.serialize(body.get('closed') ?? new List<Object>()),
        List<Id>.class,
        'The seats'
      );
      // The screen's own Assign seats.
      inBackground = ElectiveSeatSaves.saveAssigned(request);
    } catch (Exception e) {
      throw AgentRefusal.wrapped(
        held.labels().plural('Seats') + ' weren\'t assigned. ',
        e
      );
    }
    if (inBackground) {
      // A large camp's: written in the background (ADR 0018 choice 63).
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
   * The run asked for, held while still as seen, with the seats sent read as Assign reads them:
   * already, by sent(); or, for a body read the usual way, taken out of it as they are read (the
   * ticket has read it already, AgentAskFirst), so a large camp's are held once, not twice.
   */
  private void heldAsSeen(Map<String, Object> body) {
    held = AgentElectives.committed(body);
    seen = AgentElectives.seenOf(body, held);
    // Read already, typed, with the body (sent()); otherwise from the body as read the usual way.
    if (sent == null && !(body.get('seats') instanceof List<Object>)) {
      throw unreadable();
    }
    AgentElectives.holdAsSeen(held, seen);
    if (sent == null) {
      sent = read((List<Object>) body.remove('seats'));
      HeapPeak.note('the seats read');
    }
  }

  /**
   * The seats sent, as Assign reads them, a part at a time, each part let go of as it is read;
   * refused when they can't be read.
   */
  private List<ElectiveSeatSaves.SeatIn> read(List<Object> given) {
    // The seats sent, untyped, before any is let go of.
    HeapPeak.note('the seats before reading');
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

  private SchedulingException unreadable() {
    return new SchedulingException(
      'Those ' +
        held.labels().pluralInSentence('Seats') +
        ' could not be read. Download Shoresh\'s connector again from Settings in Shoresh.'
    );
  }
}
