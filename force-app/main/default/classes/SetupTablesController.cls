/**
 * Server side of the setup screens' tables, saved as you go (ADR 0011), and what their moves
 * and "Same location?" need (ADR 0012). Every query runs in user mode and every write uses
 * user-mode DML, so Salesforce enforces the scheduler's object, field, and record access.
 */
public with sharing class SetupTablesController {
  /**
   * Saves one table row as the director leaves it, with its week ticks and who it covers, unless
   * someone else changed what the director changed (RowSaves).
   */
  @AuraEnabled
  public static RowSaves.Result saveRow(
    SObject record,
    SObject seen,
    ScreenSaveExtras extras
  ) {
    TermsGate.require();
    return RowSaves.save(record, seen, extras);
  }

  /**
   * Which activities a bunk is placed in across its program's drafts, and in how many cells,
   * asked when it is moved to another division (GroupPlacements).
   */
  @AuraEnabled
  public static GroupPlacements.Result groupPlacements(Id groupId) {
    TermsGate.require();
    try {
      return GroupPlacements.of(groupId);
    } catch (Exception e) {
      throw ScreenErrors.ofLoading(e);
    }
  }

  /**
   * "Same location?": keeps one place, moves everything at the other places the question showed
   * (seen: each with its Id, name, type and groups that fit) to it, deletes them; only while each
   * is as seen (LocationMergeSeen, CORE-6.32).
   */
  @AuraEnabled
  public static void mergeLocations(
    Id keepId,
    Decimal groupsThatFit,
    List<Location__c> seen
  ) {
    TermsGate.require();
    try {
      LocationMerge.mergeInto(
        keepId,
        LocationMergeSeen.othersAsSeen(keepId, seen),
        groupsThatFit
      );
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }
}
