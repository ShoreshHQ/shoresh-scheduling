/**
 * Hand edits on the Generated draft (GeneratedScheduleController.saveSlots): the edits, the
 * revision the screen read the week at, and the engine's notes without the reasons of the cells
 * the edits change (null: kept as they are; GeneratedEngineNotes).
 */
public with sharing class GeneratedHandEdits {
  @AuraEnabled
  public Id scheduleId { get; set; }
  @AuraEnabled
  public List<SlotEdits.Edit> edits { get; set; }
  @AuraEnabled
  public String revision { get; set; }
  @AuraEnabled
  public String engineNotes { get; set; }
}
