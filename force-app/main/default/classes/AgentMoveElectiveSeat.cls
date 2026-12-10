/**
 * move_elective_seat: one camper's seat moved to another elective at the same time, as dragging a
 * name or the roster's Move to on the Elective seats screen does, through an agent or the command
 * line (docs/protocol/api.md API-1.68). Web address /v1/move_elective_seat, POST {season, week,
 * elective_set, camper, day, time, elective, seen}. It is the screen's own change of one seat
 * (ElectiveSeatsController.changeSeat): moved by hand and locked, so Assign again keeps it; done
 * only while the run is still as the agent read it (seen), with the run locked; otherwise refused
 * (409), nothing changed.
 */
@RestResource(urlMapping='/v1/move_elective_seat')
global with sharing class AgentMoveElectiveSeat implements AgentRequest.Change {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'week',
    'elective_set',
    'camper',
    'day',
    'time',
    'elective',
    'seen'
  };

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentMoveElectiveSeat());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  public String run(Map<String, Object> body) {
    AgentElectives.Run run = AgentElectives.committed(body);
    Decimal seen = AgentElectives.seenOf(body, run);
    AgentElectives.holdAsSeen(run, seen);
    // The run read once: the camper, time and elective are found in it, changed in it, and what
    // the change left over its seats is counted from it (ElectiveRunSeats).
    ElectiveRunSeats seats = ElectiveRunSeats.forOneSeat(run.id);
    ElectiveRunNames names = seats.names();
    ElectiveSeats.CamperInfo camper = names.camper(
      AgentFields.text(body, 'camper')
    );
    ElectivePeriod period = names.time(
      AgentFields.text(body, 'day'),
      AgentFields.text(body, 'time')
    );
    ElectiveSeats.OfferingInfo offering = names.elective(
      AgentFields.text(body, 'elective')
    );
    Map<String, Object> request = new Map<String, Object>{
      'runId' => run.id,
      'revision' => seen,
      'camperId' => camper.id,
      'day' => period.day,
      'blockId' => period.blockId,
      'offeringId' => offering.id
    };
    try {
      // The screen's own change of one seat.
      ElectiveSeatsController.changeSeatIn(seats, JSON.serialize(request));
    } catch (Exception e) {
      String words = ScreenErrors.words(e);
      // Already there: said as it is, nothing changed (not a refusal).
      if (words == ElectiveSeatChange.alreadyIn(camper.name, offering.name)) {
        return words;
      }
      throw AgentRefusal.sameKind(
        e,
        words.endsWith('; nothing changed.')
          ? words
          : 'That ' +
            run.labels().singularInSentence('Seats') +
            ' wasn\'t changed. ' +
            words
      );
    }
    // The screen's own words for it, and the offering over its seats then, as the screen shows it.
    String over = seats.overAt(camper.id, period);
    String unset = seats.noSeatsSet(offering);
    return 'Moved ' +
      camper.name +
      ' to ' +
      offering.name +
      ', locked.' +
      (over == null ? '' : ' ' + over) +
      (unset == null ? '' : ' ' + unset);
  }
}
