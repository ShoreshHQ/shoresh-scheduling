/**
 * import_last_year: Import last year, through an agent or the command line (docs/protocol/api.md
 * API-1.84). Web address /v1/import_last_year. GET ?season= is what the screen reads before the
 * files (the setup, the camp's remembered answers, what earlier imports brought in); POST
 * {season, seen, plan} is the screen's own save (ImportSetupSaves, as ImportController.saveSetup)
 * of the plan the connector worked out with the screen's own modules, which itself saves only
 * while the setup, the weeks' schedules and the special days are as read (CORE-6.33).
 */
@RestResource(urlMapping='/v1/import_last_year')
global with sharing class AgentImportLastYear implements AgentRequest.Change {
  @HttpGet
  global static void get() {
    AgentRequest.answer(new LastYearReads());
  }

  /** Import last year's read: it may also ask for Roots' questions left (API-1.144). */
  private with sharing class LastYearReads extends AgentImports.Reads {
    LastYearReads() {
      super(AgentImports.LAST_YEAR);
    }

    public override Set<String> fields() {
      return new Set<String>{ 'season', 'open_questions' };
    }
  }

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentImportLastYear());
  }

  public Set<String> fields() {
    return AgentImports.FIELDS;
  }

  public String run(Map<String, Object> body) {
    return AgentImports.saveLastYear(body);
  }
}
