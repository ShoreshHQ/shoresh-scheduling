/**
 * lock_elective_seat: one camper's elective seat locked or unlocked without moving it, as the
 * roster's padlock on the Elective seats screen does, through an agent or the command line
 * (docs/protocol/api.md API-1.69). Web address /v1/lock_elective_seat, POST {season, week,
 * elective_set, camper, day, time, locked, seen}. It is the screen's own change of one seat
 * (ElectiveSeatsController.changeSeat with locked), done only while the run is still as the agent
 * read it (seen), with the run locked; otherwise refused (409), nothing changed.
 */
@RestResource(urlMapping='/v1/lock_elective_seat')
global with sharing class AgentLockElectiveSeat implements AgentRequest.Change {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'week',
    'elective_set',
    'camper',
    'day',
    'time',
    'locked',
    'seen'
  };

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentLockElectiveSeat());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  public String run(Map<String, Object> body) {
    if (!(body.get('locked') instanceof Boolean)) {
      throw new SchedulingException(
        'Say whether to lock it (locked: true) or unlock it (locked: false).'
      );
    }
    Boolean locked = (Boolean) body.get('locked');
    AgentElectives.Run run = AgentElectives.committed(body);
    CampLabels words = run.labels();
    Decimal seen = AgentElectives.seenOf(body, run);
    AgentElectives.holdAsSeen(run, seen);
    // The run read once: the camper and time are found in it and changed in it (ElectiveRunSeats).
    ElectiveRunSeats seats = ElectiveRunSeats.forOneSeat(run.id);
    ElectiveRunNames names = seats.names();
    ElectiveSeats.CamperInfo camper = names.camper(
      AgentFields.text(body, 'camper')
    );
    ElectivePeriod period = names.time(
      AgentFields.text(body, 'day'),
      AgentFields.text(body, 'time')
    );
    try {
      // The screen's own padlock.
      ElectiveSeatsController.changeSeatIn(
        seats,
        JSON.serialize(
          new Map<String, Object>{
            'runId' => run.id,
            'revision' => seen,
            'camperId' => camper.id,
            'day' => period.day,
            'blockId' => period.blockId,
            'locked' => locked
          }
        )
      );
    } catch (Exception e) {
      throw AgentRefusal.wrapped(
        'That ' + words.singularInSentence('Seats') + ' wasn\'t changed. ',
        e
      );
    }
    // The screen's own words for it.
    return (locked ? 'Locked ' : 'Unlocked ') + camper.name + '.';
  }
}
