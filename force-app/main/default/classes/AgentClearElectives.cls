/**
 * clear_electives: the Elective seats screen's end-of-season Clear, the whole season or one week,
 * through an agent or the command line (docs/protocol/api.md API-1.72). Web address
 * /v1/clear_electives, POST {season, week, seen}. It is the screen's own Clear
 * (ElectiveSeatsController.clearElectives): the runs with their choices and seats go, and every
 * camper no remaining run uses, for good; sets, offerings and linked choices stay. Done only while
 * the season is still as read_electives_to_clear drew it (seen), with the season's runs locked;
 * otherwise refused (409), nothing cleared.
 */
@RestResource(urlMapping='/v1/clear_electives')
global with sharing class AgentClearElectives implements AgentRequest.Change, AgentAskFirst.Preview {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'week',
    'seen'
  };

  // What the preview found and held: the request's Clear clears that, without reading it again.
  private Season__c season;
  private Id weekId;
  private String seen;
  private ElectiveClear.Held held;

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentClearElectives());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  /** What Clear takes away, for good, as the screen's picture says it (API-1.106). */
  public String preview(Map<String, Object> body) {
    ElectiveClear.Picture now = heldAsSeen(body);
    CampLabels words = IncomingSeason.labelsOf(season.Id);
    String electives = words.pluralInSentence('Elective');
    return 'This clears ' +
      (weekId == null
        ? 'every week\'s ' + electives + ' in "' + season.Name + '"'
        : 'the ' +
          electives +
          ' of ' +
          AgentFields.text(body, 'week') +
          ' in "' +
          season.Name +
          '"') +
      ', for good: each week\'s ' +
      words.pluralInSentence('Seats') +
      ', draft or final, with their choices go, and every ' +
      words.singularInSentence('Camper') +
      ' no remaining week uses. It can\'t be undone. As it is now:\n' +
      AgentElectivesToClear.said(now, words);
  }

  public String run(Map<String, Object> body) {
    AgentAskFirst.requireAsked(this);
    if (season == null) {
      heldAsSeen(body);
    }
    ElectiveClear.Result result;
    try {
      // The screen's own Clear, of the season as held and read above.
      ElectiveClear.ClearRequest request = new ElectiveClear.ClearRequest();
      request.seasonId = season.Id;
      request.weekId = weekId;
      request.stamp = seen;
      result = ElectiveSeatsController.clearHeld(held, request);
    } catch (Exception e) {
      throw AgentRefusal.wrapped('Nothing was cleared. ', e);
    }
    // A picture comes back only with a Clear going on in the background.
    if (
      result.picture != null &&
      ElectiveClearSaves.saveFor(result.picture, weekId) != null
    ) {
      return 'Clearing these: ' + AgentSaveProgress.stillSaving();
    }
    // The screen's own words for it, in the camp's.
    CampLabels words = IncomingSeason.labelsOf(season.Id);
    if (result.campersLeft > 0) {
      return 'Cleared ' +
        result.campers.format() +
        ' of ' +
        (result.campers + result.campersLeft).format() +
        ' ' +
        words.pluralInSentence('Camper') +
        '. Read the season again, then clear again for the rest.';
    }
    return 'Cleared these ' +
      words.pluralInSentence('Seats') +
      (result.campers == 0
        ? '.'
        : ' and ' +
          result.campers.format() +
          ' ' +
          (result.campers == 1
            ? words.singularInSentence('Camper')
            : words.pluralInSentence('Camper')) +
          '.');
  }

  /** The season and week asked for, held while still as seen; the picture now. */
  private ElectiveClear.Picture heldAsSeen(Map<String, Object> body) {
    AgentWeeks.requireScheduler();
    season = OutgoingRows.seasonCalled(AgentFields.text(body, 'season'));
    weekId = weekIdOf(season, AgentFields.text(body, 'week'));
    seen = AgentSeen.ticket(
      body,
      'Send the seen read_electives_to_clear gave, so nothing is cleared unseen.'
    );
    held = holdAsSeen(season, seen);
    return held.picture();
  }

  /** The week asked for; none (null) for the whole season. */
  private static Id weekIdOf(Season__c season, String weekName) {
    return String.isBlank(weekName)
      ? null
      : AgentWeeks.weekIn(season, weekName).Id;
  }

  /**
   * The season's runs held as the screen's Clear holds them, then refused (409) unless the
   * picture is still the one the agent read (its stamp).
   */
  private static ElectiveClear.Held holdAsSeen(Season__c season, String seen) {
    ElectiveClear.Held result = ElectiveSeatsController.holdForClear(season.Id);
    ElectiveClear.Picture now = result.picture();
    Integer drawn = 0;
    for (ElectiveClear.WeekCounts week : now.weeks) {
      drawn += week.runs;
    }
    // As the screen's Clear checks: the stamp, and no run outside what was drawn.
    if (!SeenSaves.stamp(now.stamp, seen) || drawn != result.runs()) {
      throw new AgentWeeks.ConflictException(
        'Something changed since this was drawn, so nothing was cleared. Look again with read_electives_to_clear, then clear.'
      );
    }
    return result;
  }
}
