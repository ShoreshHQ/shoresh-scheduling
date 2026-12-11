/**
 * Week exceptions: "this group (or activity, or location) does not run this week". The screens
 * show them in the positive, as "Runs in" weeks left unticked (see RunsIn). Saving marks, and
 * clearing a record's own marks when it is deleted.
 */
public with sharing class WeekExceptions {
  // What a week exception can name: exactly one of these.
  private static final List<Schema.SObjectField> TARGETS = new List<Schema.SObjectField>{
    WeekException__c.Group__c,
    WeekException__c.Activity__c,
    WeekException__c.Location__c,
    WeekException__c.FixedActivity__c,
    WeekException__c.RecurringActivity__c
  };
  // Records whose own rows deleteWithWeeks has cleared in this transaction.
  private static Set<Id> clearedByScreens = new Set<Id>();

  public static void save(List<WeekException__c> toAdd, List<Id> toRemove) {
    Set<Id> removeIds = new Set<Id>();
    for (Id rowId : toRemove == null ? new List<Id>() : toRemove) {
      if (rowId == null) {
        continue;
      }
      if (rowId.getSObjectType() != WeekException__c.SObjectType) {
        throw new SchedulingException('These screens can\'t delete that.');
      }
      removeIds.add(rowId);
    }
    List<WeekException__c> adds = newMarks(toAdd);
    // Marks already cleared elsewhere are simply gone; only clear what is still there.
    List<WeekException__c> removes = [
      SELECT Id
      FROM WeekException__c
      WHERE Id IN :removeIds
      WITH USER_MODE
    ];
    Savepoint beforeSave = Database.setSavepoint();
    try {
      Database.delete(removes, true, AccessLevel.USER_MODE);
      Database.insert(adds, AccessLevel.USER_MODE);
    } catch (DmlException e) {
      Database.rollback(beforeSave);
      throw e;
    }
  }

  /** The marks to add, skipping any target and week already marked (one mark per pair). */
  private static List<WeekException__c> newMarks(List<WeekException__c> toAdd) {
    List<WeekException__c> given = toAdd == null
      ? new List<WeekException__c>()
      : toAdd;
    Set<Id> weekIds = new Set<Id>();
    for (WeekException__c row : given) {
      weekIds.add(row.Week__c);
    }
    Set<String> taken = new Set<String>();
    for (WeekException__c existing : [
      SELECT
        Week__c,
        Group__c,
        Activity__c,
        Location__c,
        FixedActivity__c,
        RecurringActivity__c
      FROM WeekException__c
      WHERE Week__c IN :weekIds
      WITH USER_MODE
    ]) {
      taken.add(existing.Week__c + '|' + targetOf(existing));
    }
    List<WeekException__c> adds = new List<WeekException__c>();
    for (WeekException__c row : given) {
      // Only the week and its one target come from the screen.
      if (taken.add(row.Week__c + '|' + targetOf(row))) {
        adds.add(
          new WeekException__c(
            Week__c = row.Week__c,
            Group__c = row.Group__c,
            Activity__c = row.Activity__c,
            Location__c = row.Location__c,
            FixedActivity__c = row.FixedActivity__c,
            RecurringActivity__c = row.RecurringActivity__c
          )
        );
      }
    }
    return adds;
  }

  private static Id targetOf(WeekException__c row) {
    for (Schema.SObjectField field : TARGETS) {
      if (row.get(field) != null) {
        return (Id) row.get(field);
      }
    }
    return null;
  }

  /**
   * Before a group, activity, location, or fixed or recurring activity is deleted, however it is
   * deleted: its own week-off marks (and a recurring activity's who-it-covers rows) go with it, so
   * they neither block the delete (restrict-delete lookups) nor stay behind. System mode on
   * purpose, as for a season's rows (SeasonTriggerHandler): someone allowed to delete the record
   * must not be stopped by a mark they cannot see.
   */
  public static void goWith(Set<Id> recordIds) {
    Set<Id> ids = new Set<Id>(recordIds);
    // A screen delete cleared them already (deleteWithWeeks).
    ids.removeAll(clearedByScreens);
    if (ids.isEmpty() || !SetupWrite.clearsOwnRows()) {
      return;
    }
    SetupWrite.run(SetupWrite.Kind.OWN_ROWS, new OwnRows(ids));
  }

  /**
   * From the division trigger (CLOSE-1.2): a division deleted outside the screens (Salesforce's
   * own Delete, a Flow, Data Loader) while its groups have weeks off is refused, as the
   * restrict-delete lookups always refused it (ADR 0004 §16 takes only a record's own marks), but
   * in words that say why and where it can be deleted with them: Camp Setup, which asks first.
   * A division another check already refused (an archived season's) says only that; one the
   * screens are deleting has had its groups' marks cleared already.
   */
  public static void refuseDivisionDeletes() {
    if (!Trigger.isExecuting || !Trigger.isDelete) {
      return;
    }
    Map<Id, SObject> asked = new Map<Id, SObject>();
    for (SObject division : Trigger.old) {
      if (!division.hasErrors() && !clearedByScreens.contains(division.Id)) {
        asked.put(division.Id, division);
      }
    }
    Map<Id, Id> campOf = withWeeksOff(asked.keySet());
    if (campOf.isEmpty()) {
      return;
    }
    Map<Id, CampLabels> words = CampLabels.forCamps(
      new Set<Id>(campOf.values())
    );
    for (Id divisionId : campOf.keySet()) {
      SObject division = asked.get(divisionId);
      division.addError(
        '"' +
          division.get('Name') +
          '" can\'t be deleted here: some of its ' +
          words.get(campOf.get(divisionId)).pluralInSentence('Group') +
          ' have weeks off. Delete it on Camp Setup, which deletes those with it.'
      );
    }
  }

  /** Of these divisions, those whose groups have weeks off: division -> its camp. */
  private static Map<Id, Id> withWeeksOff(Set<Id> divisionIds) {
    Map<Id, Id> campOf = new Map<Id, Id>();
    if (divisionIds.isEmpty()) {
      return campOf;
    }
    for (WeekException__c mark : [
      SELECT
        Group__r.Division__c,
        Group__r.Division__r.Program__r.Season__r.Camp__c
      FROM WeekException__c
      WHERE Group__r.Division__c IN :divisionIds
      WITH USER_MODE
    ]) {
      campOf.put(
        mark.Group__r.Division__c,
        mark.Group__r.Division__r.Program__r.Season__r.Camp__c
      );
    }
    return campOf;
  }

  private inherited sharing class OwnRows implements SetupWrite.Steps {
    private Set<Id> ids;

    private OwnRows(Set<Id> ids) {
      this.ids = ids;
    }

    public void write() {
      clear(
        [
          SELECT Id
          FROM WeekException__c
          WHERE
            Group__c IN :ids
            OR Activity__c IN :ids
            OR Location__c IN :ids
            OR FixedActivity__c IN :ids
            OR RecurringActivity__c IN :ids
          WITH SYSTEM_MODE
        ]
      );
      if (
        new List<Id>(ids)[0].getSObjectType() ==
        RecurringActivity__c.SObjectType
      ) {
        clear(
          [
            SELECT Id
            FROM Coverage__c
            WHERE RecurringActivity__c IN :ids
            WITH SYSTEM_MODE
          ]
        );
      }
    }

    private void clear(List<SObject> rows) {
      if (!rows.isEmpty()) {
        Database.delete(rows, true, AccessLevel.SYSTEM_MODE);
      }
    }
  }

  /**
   * Deletes a record from the setup screens together with its own unticked weeks (Greg,
   * 2026-10-16): a group, activity, location, fixed activity, or recurring activity's week
   * exceptions (and a recurring activity's who-it-covers rows), and for a division or program
   * those of its groups; and a week's drafts and versions. They would otherwise block the
   * delete (restrict-delete lookups). All or none.
   */
  public static void deleteWithWeeks(Id recordId) {
    deleteWithWeeks(new Set<Id>{ recordId });
  }

  /** The same for several records of one kind, in one statement each (LocationMerge). */
  public static void deleteWithWeeks(Set<Id> recordIds) {
    Set<Id> weekIds = new Set<Id>();
    for (Id recordId : recordIds) {
      if (recordId.getSObjectType() == Week__c.SObjectType) {
        weekIds.add(recordId);
      }
    }
    Savepoint beforeDelete = Database.setSavepoint();
    try {
      Database.delete(
        [
          SELECT Id
          FROM WeekException__c
          WHERE
            Group__c IN :recordIds
            OR Group__r.Division__c IN :recordIds
            OR Group__r.Division__r.Program__c IN :recordIds
            OR Activity__c IN :recordIds
            OR Location__c IN :recordIds
            OR FixedActivity__c IN :recordIds
            OR RecurringActivity__c IN :recordIds
          WITH USER_MODE
        ],
        true,
        AccessLevel.USER_MODE
      );
      // A recurring activity's who-it-covers rows go with it too.
      Database.delete(
        [
          SELECT Id
          FROM Coverage__c
          WHERE RecurringActivity__c IN :recordIds
          WITH USER_MODE
        ],
        true,
        AccessLevel.USER_MODE
      );
      // A week's drafts and versions go with it, as in Shoresh desktop. A published schedule,
      // and one published once and replaced since, stays, and the week's own delete check
      // refuses the delete (history is kept).
      if (!weekIds.isEmpty()) {
        Database.delete(
          [
            SELECT Id
            FROM Schedule__c
            WHERE
              Week__c IN :weekIds
              AND Status__c != 'Published'
              AND PublishedAt__c = NULL
            WITH USER_MODE
          ],
          true,
          AccessLevel.USER_MODE
        );
      }
      clearedByScreens.addAll(recordIds);
      Database.delete(new List<Id>(recordIds), true, AccessLevel.USER_MODE);
    } catch (Exception e) {
      Database.rollback(beforeDelete);
      clearedByScreens.removeAll(recordIds);
      throw e;
    }
  }
}
