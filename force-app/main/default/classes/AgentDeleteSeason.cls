/**
 * delete_season: delete a season, as Camp Setup's Delete season does, through an agent or the
 * command line (docs/protocol/api.md API-1.141). Web address /v1/delete_season, POST {season}. The
 * season MUST be named, never the one the screens open on. It is the setup screens' own delete
 * (SetupDelete): it asks first with the screen's question and what goes with it, and refuses what
 * the screen refuses, with nothing removed.
 */
@RestResource(urlMapping='/v1/delete_season')
global with sharing class AgentDeleteSeason implements AgentRequest.Change, AgentAskFirst.Preview {
  private static final Set<String> FIELDS = new Set<String>{ 'season' };
  private AgentSetupRecords.Found found;

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentDeleteSeason());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  /** The screen's own question: the season, and each kind it takes with it. */
  public String preview(Map<String, Object> body) {
    found = named(body);
    // The very season shown: one made since under the same name is another delete.
    AgentAskFirst.stateIs(found.id);
    SetupDelete.Preview asked = SetupDelete.preview(found.id);
    if (asked.refusal != null) {
      // WEEK-1.9: as the screen offers Archive in the refusal's place, the AI hears it can be
      // archived (a choice for the person, not a way around the refusal: API-1.105).
      throw notDeleted(
        asked.refusal +
        (asked.archivable
          ? ' It can be archived instead (archive_season).'
          : '')
      );
    }
    return asked.message;
  }

  /**
   * The screen's own delete. Everything it refuses, its question (preview) refused first, so a
   * failure of the delete itself reaches the runner as it is, keeping its kind (API-1.177).
   */
  public String run(Map<String, Object> body) {
    if (found == null) {
      // Run with no question before it: the season is read, and refused, as the question does.
      preview(body);
    }
    SetupDelete.remove(found.id);
    return 'Deleted "' + found.name + '".';
  }

  private SchedulingException notDeleted(String why) {
    return new SchedulingException(
      '"' + found.name + '" not deleted. Nothing was removed. ' + why
    );
  }

  private static AgentSetupRecords.Found named(Map<String, Object> body) {
    String name = AgentFields.text(body, 'season');
    if (String.isBlank(name)) {
      throw new SchedulingException('Say which season to delete (season).');
    }
    Season__c season = OutgoingRows.seasonCalled(name);
    AgentSetupRecords.Found result = new AgentSetupRecords.Found();
    result.id = season.Id;
    result.name = season.Name;
    return result;
  }
}
