/**
 * One setup table row, saved as the director leaves it (ADR 0011). Compare and set, row by row,
 * in the spirit of Manual Build's slot saves (ADR 0008 §4): the screen sends what the row held
 * when the director saw it (`seen`, the changed fields only) and what it should hold (`record`).
 * If someone else changed one of those fields since, nothing is saved and the answer says which
 * fields and what they hold now, so the screen can ask "Keep theirs" or "Use yours". Fields
 * the director did not change are never sent, so someone else's change to them stays.
 * "Runs in" ticks need no check: a tick says what the director wants, and saving it twice is
 * the same as once. Who a recurring activity covers is checked like a field.
 */
public with sharing class RowSaves {
  /** What became of a row save: its Id, or what someone else changed. */
  public class Result {
    @AuraEnabled
    public Id id;
    /** The fields someone else changed, named as the screen sent them. */
    @AuraEnabled
    public List<String> changed = new List<String>();
    /** The row as it is now: those fields' values. */
    @AuraEnabled
    public SObject theirs;
    /** Who the row covers now, when someone else changed it. */
    @AuraEnabled
    public List<Id> theirWho;
    /** When an activity can't run now, when someone else changed it (ActivityOffTimes keys). */
    @AuraEnabled
    public List<String> theirOffTimes;
    /** Who leads an activity now, when someone else changed it (staff member Ids). */
    @AuraEnabled
    public List<Id> theirLeaders;
    /** A special day just added: what it started from (SpecialDaySeed). */
    @AuraEnabled
    public SpecialDaySeed.Seed seeded;
    /** A program's days changed: what its season's weeks did following them (WEEK-2.7), or null. */
    @AuraEnabled
    public SeasonWeeksFollow.Followed weeksFollowed;

    public Boolean saved() {
      return changed.isEmpty() &&
        theirWho == null &&
        theirOffTimes == null &&
        theirLeaders == null;
    }
  }

  /**
   * Saves the row unless someone else changed what the director changed. A new row (no Id) has
   * nothing to compare. extras.seenWho is who a recurring activity covered when the director
   * changed it (null when they didn't).
   */
  public static Result save(
    SObject record,
    SObject seen,
    ScreenSaves.Extras extras
  ) {
    if (record == null) {
      throw ScreenErrors.of('These screens can\'t save that.');
    }
    // Only fields the screens save are compared (and so read back as theirs).
    ScreenSaves.refuseWhatCannotBeSaved(new List<SObject>{ record });
    // Week ticks and who it covers are for this row only.
    RowExtras.refuseOtherRows(record, extras);
    SeenRequired.refuseUnseen(record, seen);
    // A special day added here starts from the camp's regular day, in the same save.
    Boolean newSpecialDay =
      record.Id == null &&
      record.getSObjectType() == SpecialDay__c.SObjectType;
    Savepoint beforeSave = Database.setSavepoint();
    try {
      Result result = record.Id == null
        ? new Result()
        : compare(record, seen, extras);
      if (result.saved()) {
        result.id = ScreenSaves.save(new List<SObject>{ record }, extras)[0];
        // A program's new days: the weeks followed them in the same save (SetupWrite rule 5).
        result.weeksFollowed = SetupWrite.weeksFollowed();
        if (newSpecialDay) {
          result.seeded = SpecialDaySeed.seed(result.id);
        }
      }
      return result;
    } catch (Exception e) {
      Database.rollback(beforeSave);
      throw ScreenErrors.of(e);
    }
  }

  /** Holds the row and compares what the director changed with what they saw (SeenSaves). */
  private static Result compare(
    SObject record,
    SObject seen,
    ScreenSaves.Extras extras
  ) {
    return SeenSaves.row(
      record,
      SeenSaves.ticket(seen, extras == null ? null : extras.seenWho),
      RowExtras.wantedWho(extras)
    );
  }
}
