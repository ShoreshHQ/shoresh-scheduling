/**
 * The special events, special days and elective sets a draft's days hold by record (placed on the
 * grid, or set up from a file), for "Update to match setup" (SetupMatchRules): one deleted since
 * is no longer set up, as a deleted activity is (LOCK-5.7). Looked for once, one query per kind
 * the days hold and none when they hold none (ScheduleRecordsThere, user mode). One named only
 * (not set up in Shoresh yet) has nothing to compare with.
 */
public with sharing class SetupMatchPlaced {
  private Set<String> there;

  public SetupMatchPlaced(List<ScheduleDays.DayGrid> days) {
    Set<Id> ids = new Set<Id>();
    for (ScheduleDays.DayGrid day : days) {
      if (day.grid != null) {
        for (ScheduleGrid.Item item : day.grid.items) {
          Id placed = recordIn(SlotIds.of(item));
          if (placed != null) {
            ids.add(placed);
          }
        }
      }
    }
    there = ids.isEmpty() ? new Set<String>() : ScheduleRecordsThere.of(ids);
  }

  /** Whether a slot's owner is a placed record deleted since (or no longer seen). */
  public Boolean isGone(String owner) {
    Id placed = recordIn(owner);
    return placed != null && !there.contains(String.valueOf(placed));
  }

  /** The record a placed special event, special day or elective set points at, or null. */
  private static Id recordIn(String owner) {
    if (
      !ScheduleGridRules.SET_UP_LATER_KINDS.contains(owner.substringBefore(':'))
    ) {
      return null;
    }
    try {
      return Id.valueOf(owner.substringAfter(':'));
    } catch (Exception e) {
      // Not set up in Shoresh yet: named, not a record.
      return null;
    }
  }
}
