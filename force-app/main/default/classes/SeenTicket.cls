/** What a screen saw before a change: the changed fields as seen, and who it covered (SeenSaves). */
public with sharing class SeenTicket {
  /** The changed fields as seen (null for a new row). */
  @AuraEnabled
  public SObject seen { get; set; }
  /** Who it covered (null when the person didn't change who). */
  @AuraEnabled
  public List<Id> seenWho { get; set; }
}
