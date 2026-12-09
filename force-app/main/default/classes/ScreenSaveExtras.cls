/**
 * What a table sends with its rows: week ticks, and who each recurring activity covers or each
 * elective set's time is for.
 */
public with sharing class ScreenSaveExtras {
  @AuraEnabled
  public List<RunsIn.WeekOff> weeksOff { get; set; }
  @AuraEnabled
  public List<Id> weeksBackOn { get; set; }
  @AuraEnabled
  public List<SetTimeWho.Who> who { get; set; }
  /** A row save only: who the row covered when the director changed it (RowSaves). */
  @AuraEnabled
  public List<Id> seenWho { get; set; }
  /** DIV-1.1: the program of a group added by hand with no division (NoDivisions). */
  @AuraEnabled
  public Id noDivisionProgram { get; set; }
  /** CORE-3.9: the recurring activities a fixed activity saved over keep these time blocks. */
  @AuraEnabled
  public List<SetTimeAround.Piece> around { get; set; }
}
