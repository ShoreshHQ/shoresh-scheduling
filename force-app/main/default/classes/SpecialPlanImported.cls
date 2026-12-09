/**
 * What the screen read from the file: a special schedule plan, sent to be laid in
 * (SpecialScheduleImport).
 */
public with sharing class SpecialPlanImported {
  @AuraEnabled
  public List<SpecialScheduleImport.ImportedBlock> blocks { get; set; }
  @AuraEnabled
  public List<SpecialScheduleImport.ImportedColumn> columns { get; set; }
  /**
   * The director said yes to replacing time blocks or stations they changed (asked when an
   * Outcome came back with asks).
   */
  @AuraEnabled
  public Boolean replaceEdited { get; set; }
  /**
   * The director said yes to replacing a plan that can't be read: why, as the question showed it
   * (an Outcome's unreadable; SpecialPlanState.saidYes, SPECIAL-6.4).
   */
  @AuraEnabled
  public String unreadableSeen { get; set; }
}
