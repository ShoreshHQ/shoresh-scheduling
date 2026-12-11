/**
 * The special events, special days and elective sets a draft's days hold by record (placed on the
 * grid, or set up from a file), for "Update to match setup" (SetupMatchRules): one deleted since
 * is no longer set up, as a deleted activity is (LOCK-5.7). Looked for once, one query per kind
 * the days hold and none when they hold none (ScheduleRecordsThere, user mode). One named only
 * (not set up in Shoresh yet) has nothing to compare with, even when its name reads like a record
 * Id ("Woodworking2026"): only an Id of the object its kind stands for counts.
 */
public with sharing class SetupMatchPlaced {
  // The object each kind of placed item points at (ScheduleGridRules.SET_UP_LATER_KINDS).
  private static final Map<String, Schema.SObjectType> TYPE_OF_KIND = new Map<String, Schema.SObjectType>{
    'S' => SpecialEvent__c.SObjectType,
    'D' => SpecialDay__c.SObjectType,
    'E' => ElectiveSet__c.SObjectType
  };

  // Each placed item's record, by its identity (SlotIds.of), read once.
  private Map<String, Id> recordByOwner = new Map<String, Id>();
  private Set<String> there;

  public SetupMatchPlaced(List<ScheduleDays.DayGrid> days) {
    for (ScheduleDays.DayGrid day : days) {
      if (day.grid != null) {
        for (ScheduleGrid.Item item : day.grid.items) {
          String owner = SlotIds.of(item);
          Id placed = recordIn(owner);
          if (placed != null) {
            recordByOwner.put(owner, placed);
          }
        }
      }
    }
    there = recordByOwner.isEmpty()
      ? new Set<String>()
      : ScheduleRecordsThere.of(new Set<Id>(recordByOwner.values()));
  }

  /** Whether a slot's owner is a placed record deleted since (or no longer seen). */
  public Boolean isGone(String owner) {
    Id placed = recordByOwner.get(owner);
    return placed != null && !there.contains(String.valueOf(placed));
  }

  /**
   * The record a placed special event, special day or elective set points at: an Id of the
   * object its kind stands for; null for anything else (a name, or text that only reads as an Id).
   */
  private static Id recordIn(String owner) {
    Schema.SObjectType expected = TYPE_OF_KIND.get(owner.substringBefore(':'));
    if (expected == null) {
      return null;
    }
    try {
      Id recordId = Id.valueOf(owner.substringAfter(':'));
      return recordId.getSObjectType() == expected ? recordId : null;
    } catch (Exception e) {
      // Not a record Id after all: a name.
      return null;
    }
  }
}
