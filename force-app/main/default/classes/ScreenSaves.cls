/**
 * Saving from the setup screens: only the kinds of record these screens edit, in user mode, all
 * or none, with "Runs in" week ticks (and, for recurring activities, who each covers) saved
 * together with their rows. Clashes between fixed and recurring activities are checked once
 * everything is written, and refuse the whole save.
 */
public with sharing class ScreenSaves {
  /** The rows, then their week ticks, then who each covers: one SetupWrite. */
  private class RowsAndExtras implements SetupWrite.Steps {
    private List<SObject> rows;
    private ScreenSaveExtras given;

    private RowsAndExtras(List<SObject> rows, ScreenSaveExtras given) {
      this.rows = rows;
      this.given = given;
    }

    public void write() {
      // ELECT-7.4: a set's block and who change in one save (its new who is checked instead).
      SetTimeWho.willReplace(given.who);
      SetTimeAround.split(rows, given.around);
      NoDivisions.holdNew(rows, given.noDivisionProgram);
      RunsIn.save(rows, given.weeksOff, given.weeksBackOn);
      SetTimeWho.save(rows, given.who);
    }
  }

  /** Creates new records and updates existing ones, with their week ticks. Returns the Ids in order. */
  public static List<Id> save(
    List<SObject> records,
    List<RunsIn.WeekOff> weeksOff,
    List<Id> weeksBackOn
  ) {
    ScreenSaveExtras extras = new ScreenSaveExtras();
    extras.weeksOff = weeksOff;
    extras.weeksBackOn = weeksBackOn;
    return save(records, extras);
  }

  /** The same, with who each recurring activity covers. */
  public static List<Id> save(List<SObject> records, ScreenSaveExtras extras) {
    List<SObject> rows = records == null ? new List<SObject>() : records;
    ScreenSaveExtras given = extras == null ? new ScreenSaveExtras() : extras;
    refuseWhatCannotBeSaved(rows);
    try {
      SetupWrite.run(SetupWrite.Kind.SAVE, new RowsAndExtras(rows, given));
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
    List<Id> ids = new List<Id>();
    for (SObject record : rows) {
      ids.add(record.Id);
    }
    return ids;
  }

  /** Refuses a kind or field these screens don't save, before anything is read or written. */
  public static void refuseWhatCannotBeSaved(List<SObject> records) {
    for (SObject record : records) {
      refuseFieldsNotShown(record);
    }
    String ownRainPlan = ActivityDetails.ownRainPlanProblem(records);
    if (ownRainPlan != null) {
      throw ScreenErrors.of(ownRainPlan);
    }
    try {
      SeasonNames.refuseTaken(records);
    } catch (SchedulingException taken) {
      throw ScreenErrors.of(taken.getMessage());
    }
  }

  /**
   * Each kind's own fields only (SetupKinds: the only records these screens may save, and the
   * fields each screen sends); its parent only on a new row, never changed after (except a
   * group's division, one of its fields).
   */
  private static void refuseFieldsNotShown(SObject record) {
    Schema.SObjectType kind = record.getSObjectType();
    SetupKinds.Kind described = SetupKinds.of(kind);
    if (described == null) {
      throw ScreenErrors.of('These screens can\'t save that.');
    }
    Set<Schema.SObjectField> allowed = described.saved();
    Schema.SObjectField parent = record.Id == null ? described.parent : null;
    // The screen's names (with the package's prefix once it has one) are turned into fields.
    for (String name : record.getPopulatedFieldsAsMap().keySet()) {
      Schema.SObjectField field = PackageSchema.field(kind, name);
      Boolean shown =
        allowed.contains(field) || (parent != null && field == parent);
      if (name != 'Id' && !shown) {
        throw ScreenErrors.of('These screens can\'t change that.');
      }
    }
  }
}
