/**
 * start_manual_week: start a program's week on Manual Build, as the person, through an agent or
 * the command line (docs/protocol/api.md API-1.46). Web address /v1/start_manual_week, POST
 * {season, week, program, from_week, from}. Without from_week it is the screen's "Start a blank
 * week" (ManualBuildController.startBlankWeek); with it, "Start from another week"
 * (ManualBuildController.getWeekSources, then startFromWeek), the source named as the screen's
 * list names it: the week, and Manual Build, the published schedule or a version's name. Answered
 * in the screen's words, with what it says was not placed or left out.
 */
@RestResource(urlMapping='/v1/start_manual_week')
global with sharing class AgentStartWeek implements AgentRequest.Change {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'week',
    'program',
    'from_week',
    'from'
  };

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentStartWeek());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  public String run(Map<String, Object> body) {
    AgentWeeks.Week week = AgentWeeks.placeOf(body);
    if (ManualDrafts.find(week.program.Id, week.weekId) != null) {
      throw new SchedulingException(
        week.name +
          ' has already been started on ' +
          ManualDrafts.NAME +
          ' for ' +
          week.program.Name +
          '.'
      );
    }
    CampLabels labels = CampLabels.forCamp(campOf(week));
    String fromWeek = AgentFields.text(body, 'from_week');
    if (String.isBlank(fromWeek)) {
      ManualBuildViews.DraftView view = started(week, null);
      if (view.startedBySomeoneElse) {
        return someoneElse(labels, false);
      }
      return 'Started ' +
        week.name +
        '.' +
        linesOf('Not placed: the cell was taken', view.notPlaced);
    }
    ManualBuildViews.WeekSource source = new AgentWeekSources(
        labels,
        'start from'
      )
      .find(
        ManualBuildController.getWeekSources(week.program.Id, week.weekId),
        fromWeek,
        AgentFields.text(body, 'from')
      );
    ManualBuildViews.DraftView view = started(week, source.id);
    if (view.startedBySomeoneElse) {
      return someoneElse(labels, true);
    }
    return 'Started ' +
      week.name +
      ' from ' +
      source.weekName +
      '.' +
      linesOf(
        'Left Open: it couldn\'t go there this ' +
        labels.singularInSentence('Week'),
        view.leftOut
      ) +
      linesOf('Not placed: the cell was taken', view.notPlaced);
  }

  /** Someone else started the week first: theirs is kept as they made it (API-1.46). */
  @TestVisible
  private static String someoneElse(CampLabels labels, Boolean copying) {
    return 'Someone else started this ' +
      labels.singularInSentence('Week') +
      (copying ? '; nothing was copied.' : '.');
  }

  /** The screen's start (blank, or from the source), refused in its own words. */
  private static ManualBuildViews.DraftView started(
    AgentWeeks.Week week,
    Id sourceId
  ) {
    try {
      return sourceId == null
        ? ManualBuildController.startBlankWeek(week.program.Id, week.weekId)
        : ManualBuildController.startFromWeek(
            week.program.Id,
            week.weekId,
            sourceId
          );
    } catch (AuraHandledException e) {
      throw new SchedulingException(e.getMessage());
    }
  }

  private static Id campOf(AgentWeeks.Week week) {
    return [
      SELECT Camp__c
      FROM Season__c
      WHERE Id = :week.season.Id
      WITH USER_MODE
    ]
    .Camp__c;
  }

  /** " <label>: a; b." or "" when there are none. */
  private static String linesOf(String label, List<String> lines) {
    return lines == null || lines.isEmpty()
      ? ''
      : ' ' + label + ': ' + String.join(lines, '; ') + '.';
  }
}
