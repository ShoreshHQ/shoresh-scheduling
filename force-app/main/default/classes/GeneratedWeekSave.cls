/** A Generated Schedule week the screen built and sends to be saved (GeneratedSaves). */
public with sharing class GeneratedWeekSave {
  @AuraEnabled
  public Id programId { get; set; }
  @AuraEnabled
  public Id weekId { get; set; }
  // The Generated draft the week was read from, or null when there was none yet.
  @AuraEnabled
  public Id scheduleId { get; set; }
  // GeneratedInputs.Inputs.revision as it was read: empty when there was no draft.
  @AuraEnabled
  public String revision { get; set; }
  // Generate, Rebuild, TryAnother, FillOpen or StartOver (GeneratedSaves).
  @AuraEnabled
  public String action { get; set; }
  // The option the engine built it with: 1, 2, ...
  @AuraEnabled
  public Integer option { get; set; }
  @AuraEnabled
  public List<GeneratedWeek.Day> days { get; set; }
  // What the engine said about the week it built (GeneratedEngineNotes), or null: none (Start
  // over builds nothing). Kept only for the Why list; never checked against the days.
  @AuraEnabled
  public String engineNotes { get; set; }

  /** Refuses a save the screen could not have sent, or an option that can't be built. */
  public void check(Set<String> actions) {
    if (days == null || !actions.contains(action)) {
      throw GeneratedFrames.unreadable();
    }
    GeneratedFrames.checkSent(days);
    // EngineOption__c holds four digits.
    if (option == null || option < 1 || option > 9999) {
      throw new SchedulingException('That option can\'t be built.');
    }
  }
}
