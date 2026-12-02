/**
 * What an import guessed, with the values its records hold now (SetupGuesses, ADR 0006 §21),
 * remembered for the camp with the import answers; and the records' names now, for "What Shoresh
 * has learned" (namesNow).
 */
public with sharing class SetupGuessRecords {
  /** One record as a guess names it: its season, kind, place and name, and its fields' values now. */
  public class Now {
    public Id recordId;
    public Id seasonId;
    public String kind;
    public String place;
    public String name;
    public final Map<String, String> values = new Map<String, String>();

    public Now(SObject row, String kind) {
      this.recordId = row.Id;
      this.kind = kind;
      this.name = (String) row.get('Name');
    }

    /**
     * The question this field's guess is remembered under (SetupGuessValues): "guessed|<season
     * Id>|<kind>|<place>|<name>|<field>|<record Id>", names escaped.
     */
    public String question(String field) {
      return SetupGuessValues.PREFIX +
        seasonId +
        '|' +
        kind +
        '|' +
        SetupGuessValues.part(place) +
        '|' +
        SetupGuessValues.part(name) +
        '|' +
        field +
        '|' +
        recordId;
    }
  }

  /**
   * Remembers, for the camp, that these fields of these records were guessed, with the values
   * they hold now. Five queries at most, whatever the number: activities, places, groups, linked
   * choices, then the answers already there.
   */
  public static void remember(Id campId, Map<Id, Set<String>> fieldsOf) {
    Map<String, String> answerOf = new Map<String, String>();
    for (Now record : read(fieldsOf.keySet()).values()) {
      for (String field : fieldsOf.get(record.recordId)) {
        if (record.values.containsKey(field)) {
          answerOf.put(record.question(field), record.values.get(field));
        }
      }
    }
    ImportAnswers.rememberEach(campId, answerOf);
  }

  /**
   * These records as they are now, by Id; a record not found (deleted, or not shared with the
   * person) is left out. Four queries at most, one for each kind there is.
   */
  public static Map<Id, Now> read(Set<Id> recordIds) {
    return read(recordIds, null);
  }

  /**
   * Every record of the camp, in every season, that a guess could be about, as they are now
   * (What Shoresh has learned reads guesses through them, so one about a record that is gone is
   * never read, MEMO-8.3). Four queries.
   */
  public static Map<Id, Now> readCamp(Id campId) {
    return read(new Set<Id>(), campId);
  }

  private static Map<Id, Now> read(Set<Id> recordIds, Id campId) {
    Map<Id, Now> result = new Map<Id, Now>();
    activitiesNow(idsOf(recordIds, Activity__c.SObjectType), campId, result);
    locationsNow(idsOf(recordIds, Location__c.SObjectType), campId, result);
    groupsNow(idsOf(recordIds, Group__c.SObjectType), campId, result);
    linkedChoicesNow(
      idsOf(recordIds, LinkedChoice__c.SObjectType),
      campId,
      result
    );
    return result;
  }

  private static void activitiesNow(
    Set<Id> ids,
    Id campId,
    Map<Id, Now> result
  ) {
    if (ids.isEmpty() && campId == null) {
      return;
    }
    for (Activity__c row : [
      SELECT
        Id,
        Name,
        Season__c,
        TimesPerWeekMin__c,
        TimesPerWeekMax__c,
        NoWeeklyMax__c,
        (
          SELECT
            Division__c,
            Division__r.Name,
            Division__r.Program__r.Name,
            Group__r.Name,
            Group__r.Division__r.Program__r.Name
          FROM Eligibilities__r
        )
      FROM Activity__c
      WHERE Id IN :ids OR Season__r.Camp__c = :campId
      WITH USER_MODE
    ]) {
      Now record = new Now(row, 'Activity');
      record.seasonId = row.Season__c;
      record.values.put(SetupGuessValues.OFTEN, SetupGuessValues.often(row));
      record.values.put(
        SetupGuessValues.WHO,
        SetupGuessValues.who(targetsOf(row.Eligibilities__r))
      );
      result.put(row.Id, record);
    }
  }

  private static List<String> targetsOf(List<ActivityEligibility__c> rows) {
    List<String> targets = new List<String>();
    for (ActivityEligibility__c canDo : rows) {
      targets.add(
        canDo.Division__c != null
          ? SetupGuessValues.target(
              canDo.Division__r.Program__r.Name,
              canDo.Division__r.Name
            )
          : SetupGuessValues.target(
              canDo.Group__r.Division__r.Program__r.Name,
              canDo.Group__r.Name
            )
      );
    }
    return targets;
  }

  private static void locationsNow(
    Set<Id> ids,
    Id campId,
    Map<Id, Now> result
  ) {
    if (ids.isEmpty() && campId == null) {
      return;
    }
    for (Location__c row : [
      SELECT Id, Name, Season__c, GroupsThatFit__c
      FROM Location__c
      WHERE Id IN :ids OR Season__r.Camp__c = :campId
      WITH USER_MODE
    ]) {
      Now record = new Now(row, 'Location');
      record.seasonId = row.Season__c;
      record.values.put(
        SetupGuessValues.FITS,
        SetupGuessValues.wholeText(row.GroupsThatFit__c)
      );
      result.put(row.Id, record);
    }
  }

  private static void groupsNow(Set<Id> ids, Id campId, Map<Id, Now> result) {
    if (ids.isEmpty() && campId == null) {
      return;
    }
    for (Group__c row : [
      SELECT
        Id,
        Name,
        Division__r.Name,
        Division__r.NoDivision__c,
        Division__r.Program__r.Name,
        Division__r.Program__r.Season__c
      FROM Group__c
      WHERE Id IN :ids OR Division__r.Program__r.Season__r.Camp__c = :campId
      WITH USER_MODE
    ]) {
      Now record = new Now(row, 'Group');
      record.seasonId = row.Division__r.Program__r.Season__c;
      record.place = row.Division__r.Program__r.Name;
      // DIV-1.1: a holding record is no division; the group is in none.
      record.values.put(
        SetupGuessValues.DIVISION,
        row.Division__r.NoDivision__c ? '' : row.Division__r.Name
      );
      result.put(row.Id, record);
    }
  }

  private static void linkedChoicesNow(
    Set<Id> ids,
    Id campId,
    Map<Id, Now> result
  ) {
    if (ids.isEmpty() && campId == null) {
      return;
    }
    for (LinkedChoice__c row : [
      SELECT
        Id,
        Name,
        ElectiveSet__r.Name,
        ElectiveSet__r.Season__c,
        (SELECT Weekday__c, TimeBlock__c, TimeBlock__r.Name FROM Times__r)
      FROM LinkedChoice__c
      WHERE Id IN :ids OR ElectiveSet__r.Season__r.Camp__c = :campId
      WITH USER_MODE
    ]) {
      Map<Id, String> blockNames = new Map<Id, String>();
      for (LinkedChoiceTime__c period : row.Times__r) {
        blockNames.put(period.TimeBlock__c, period.TimeBlock__r.Name);
      }
      Now record = new Now(row, 'LinkedChoice');
      record.seasonId = row.ElectiveSet__r.Season__c;
      record.place = row.ElectiveSet__r.Name;
      record.values.put(
        SetupGuessValues.PERIODS,
        SetupGuessValues.periods(row.Times__r, blockNames)
      );
      result.put(row.Id, record);
    }
  }

  private static Set<Id> idsOf(Set<Id> ids, Schema.SObjectType type) {
    Set<Id> result = new Set<Id>();
    for (Id recordId : ids) {
      if (recordId != null && recordId.getSObjectType() == type) {
        result.add(recordId);
      }
    }
    return result;
  }
}
