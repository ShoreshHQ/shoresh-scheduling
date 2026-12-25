/**
 * publish: publish a program's Generated Schedule or Manual Build week, as the person, through an
 * agent or the command line (docs/protocol/api.md API-1.22, API-1.41). Web address
 * /v1/publish_week, POST {season, week, program, schedule}. It is that screen's own Publish
 * (GeneratedScheduleController or ManualBuildController previewPublish,
 * then publish with what the preview saw), without the question the screen may ask first (Greg,
 * 2026-10-30: an agent publishes without asking). Its answers are the screen's own sentences.
 * The preview and the publish run in this one request, on the draft locked for it, so it publishes
 * the week as it is then (edits since the AI read it included) and no one's edit can come between
 * them. Only a publish of the same week from its other screen (Generated Schedule and Manual
 * Build each have a draft) can land in between; then nothing is published.
 */
@RestResource(urlMapping='/v1/publish_week')
global with sharing class AgentPublish implements AgentRequest.Change {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'week',
    'program',
    'schedule'
  };

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentPublish());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  public String run(Map<String, Object> body) {
    AgentWeeks.Week week = AgentSchedules.eitherToPublish(body);
    String weekWord = AgentSchedules.campWordsOf(week)
      .singularInSentence('Week');
    SchedulePublish.Preview seen;
    SchedulePublish.Result result;
    try {
      // Each screen's own Publish (API-1.43).
      seen = AgentSchedules.preview(week);
      result = AgentSchedules.publish(week, seen);
    } catch (Exception e) {
      throw AgentRefusal.wrapped(week.name + ' was not published. ', e);
    }
    if (result.draftChanged) {
      // Can't happen on the draft locked for this request; never answered as published.
      throw ScreenErrors.unexplained('publish_week: the locked draft changed');
    }
    if (result.publishedChanged) {
      throw new AgentWeeks.ConflictException(
        'Someone else published this ' +
          weekWord +
          ' at the same moment, so nothing was published.'
      );
    }
    // The week's days, then its special days' and events' own schedules, which it carries.
    List<String> notPlaced = NotPlacedUnsaid.of(week.draft.Id);
    for (ScheduleSpecials.Special special : seen.shown.specials) {
      notPlaced.addAll(special.notPlaced);
    }
    return (result.unchanged
        ? week.name + ' is already published as it is.'
        : 'Published ' + week.name + '.') +
      ScheduleDays.notPlacedSaid(notPlaced);
  }
}
