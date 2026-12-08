/**
 * What an update asks for: the keys chosen, the week's revisions the list was worked out on,
 * and whether an earlier update in this opening of the list kept a version already. Sent by
 * the screen, so each is a property ({ get; set; }): Salesforce fills only properties of a
 * class a Lightning call sends, and left as plain fields every update came in with no
 * revisions and was refused as changed since (scripts/apex-aura-inputs.js).
 */
public with sharing class SetupMatchAsk {
  @AuraEnabled
  public List<String> keys { get; set; }
  @AuraEnabled
  public String seenRevisions { get; set; }
  @AuraEnabled
  public Boolean versionKept { get; set; }
}
