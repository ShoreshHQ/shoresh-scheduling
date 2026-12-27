/**
 * apply_to_other_weeks: Apply to other weeks through an agent or the command line
 * (docs/protocol/api.md API-1.125, WEEK-6.2). Web address /v1/apply_to_other_weeks, POST {season,
 * week, program, schedule, to_week, from}: one week per call, as on the screen (WeekApply). With
 * from, it is Generated Schedule's Copy from another week (API-1.180, WEEK-6.20): that one of the
 * week's schedules (its Generated Schedule, its published schedule or a version), named as the
 * screen's list names it (WeekApplyController.getWeekSources), copied onto to_week's Generated
 * Schedule. It asks first (API-1.106): the preview says what changes, what locks keep and what
 * can't go; the confirm holds only while both weeks are as that preview read them.
 */
@RestResource(urlMapping='/v1/apply_to_other_weeks')
global with sharing class AgentApplyToOtherWeeks implements AgentRequest.Change, AgentAskFirst.Preview {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'week',
    'program',
    'schedule',
    'to_week',
    'from'
  };

  private AgentWeeks.Week source;
  // The schedule applied, and how the answers name it ("Week 1 (Main, Generated Schedule)").
  private Id sourceId;
  private String sourceSaid;
  private WeekApply.Outcome previewed;
  private CampLabels campWords;

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentApplyToOtherWeeks());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  /** What it would do; null, so nothing is asked, when no cell would change (API-1.106). */
  public String preview(Map<String, Object> body) {
    // Found, not locked: WeekApply takes the program's lock, then the target's, as the screen
    // does, so an AI and a screen applying opposite ways never wait on each other.
    String fromName = AgentFields.text(body, 'from');
    Week__c target;
    if (String.isBlank(fromName)) {
      source = AgentSchedules.placeOfEither(body);
      AgentSchedules.requireDraft(source);
      target = AgentWeeks.weekIn(
        source.season,
        AgentFields.text(body, 'to_week')
      );
      sourceId = source.draft.Id;
      sourceSaid =
        source.name +
        ' (' +
        source.program.Name +
        ', ' +
        AgentSchedules.screenOf(source) +
        ')';
    } else {
      target = copiedFrom(body, fromName);
    }
    previewed = WeekApply.preview(sourceId, target.Id, null);
    if (previewed.problem != null) {
      throw new SchedulingException(previewed.problem);
    }
    AgentAskFirst.stateIs(previewed.seen);
    if (previewed.cellsChanging == 0) {
      return null;
    }
    return 'This applies ' +
      sourceSaid +
      ' to ' +
      previewed.weekName +
      ': ' +
      cellWords(previewed.cellsChanging) +
      '.' +
      lists(previewed) +
      ' ' +
      whatIsKept() +
      publishedWords();
  }

  /**
   * Copy from another week (API-1.180): the source, from the screen's own list for the target
   * week, onto its Generated Schedule. Manual Build starts a week from another one instead
   * (start_manual_week). Answers the target week.
   */
  private Week__c copiedFrom(Map<String, Object> body, String fromName) {
    source = AgentWeeks.placeOf(body);
    String asked = AgentFields.text(body, AgentSchedules.SCHEDULE);
    // A name that is neither screen is refused in AgentSchedules' own words.
    if (String.isNotBlank(asked) && AgentSchedules.isManual(asked)) {
      throw new SchedulingException(
        'Copying another ' +
          labels().singularInSentence('Week') +
          '\'s schedule (from) goes onto ' +
          GeneratedDrafts.NAME +
          ' only; ' +
          ManualDrafts.NAME +
          ' starts a ' +
          labels().singularInSentence('Week') +
          ' from another one (start_manual_week).'
      );
    }
    source.manual = false;
    Week__c target = AgentWeeks.weekIn(
      source.season,
      AgentFields.text(body, 'to_week')
    );
    ManualBuildViews.WeekSource found = new AgentWeekSources(labels(), 'copy')
      .find(
        ScheduleSourceList.of(
          source.program.Id,
          target.Id,
          GeneratedDrafts.GENERATED
        ),
        source.name,
        fromName
      );
    sourceId = found.id;
    sourceSaid =
      AgentWeekSources.labelOf(found, labels()) +
      ' (' +
      source.program.Name +
      ')';
    return target;
  }

  /** The camp's words, read once. */
  private CampLabels labels() {
    if (campWords == null) {
      campWords = CampLabels.forCamp(
        [
          SELECT Camp__c
          FROM Season__c
          WHERE Id = :source.season.Id
          WITH USER_MODE
        ]
        .Camp__c
      );
    }
    return campWords;
  }

  public String run(Map<String, Object> body) {
    if (previewed == null) {
      // Run with no question before it: the weeks are read as the question reads them.
      preview(body);
    }
    WeekApply.Outcome done = WeekApply.apply(
      sourceId,
      previewed.weekId,
      previewed.seen
    );
    if (done.changedSince) {
      throw new AgentWeeks.ConflictException(
        'Someone changed ' +
          source.name +
          ' or ' +
          done.weekName +
          ' since, so nothing was applied.'
      );
    }
    if (done.problem != null) {
      throw new SchedulingException(done.problem);
    }
    NotPlacedUnsaid.areSaid(done.notPlaced);
    if (!done.applied) {
      return done.weekName +
        ' already matches ' +
        sourceSaid +
        '.' +
        lists(done);
    }
    return 'Applied ' +
      sourceSaid +
      ' to ' +
      done.weekName +
      ': ' +
      cellWords(done.cellsChanging) +
      '.' +
      lists(done) +
      publishedWords();
  }

  private static String cellWords(Integer count) {
    return count == 1 ? '1 cell changes' : count + ' cells change';
  }

  private static String lists(WeekApply.Outcome outcome) {
    return listed('Locked, kept', outcome.keptLocked) +
      listed('Can\'t go', outcome.leftOut) +
      listed('Not placed', outcome.notPlaced);
  }

  private static String listed(String heading, List<String> lines) {
    return lines.isEmpty()
      ? ''
      : ' ' + heading + ': ' + String.join(lines, '; ') + '.';
  }

  private String whatIsKept() {
    return previewed.startsDraft
      ? previewed.weekName +
        ' gets its first ' +
        AgentSchedules.screenOf(source) +
        '.'
      : previewed.weekName +
        '\'s ' +
        AgentSchedules.screenOf(source) +
        ' goes to its Versions first as "' +
        WeekApply.versionName(source.name) +
        '".';
  }

  private String publishedWords() {
    return previewed.published
      ? ' Its published schedule stays as it is until it is published again.'
      : '';
  }
}
