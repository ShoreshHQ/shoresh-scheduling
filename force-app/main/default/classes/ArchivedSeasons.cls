/**
 * An archived season is read-only (WEEK-1.10; ADR 0029): every insert, change or delete of a
 * record inside it is refused with "<season> is archived", whoever makes it (a screen, an AI, an
 * import, a record page, the API), and nothing is changed. Every before trigger of a season's
 * records calls refuseChanges() first. Which seasons are archived is read once per request; with
 * none archived nothing more is read. Bringing a season back (SeasonArchive) is the only change an
 * archived season takes (SeasonTriggerHandler).
 *
 * System mode on purpose: the protection holds whoever can reach the records, and only which
 * season a record is in is read.
 */
public with sharing class ArchivedSeasons {
  // Archived seasons, id -> name; null until first read in this request.
  private static Map<Id, String> archived;
  // A record -> its season, kept for the request (a record never moves to another season).
  private static Map<Id, Id> seasonOfRecord = new Map<Id, Id>();
  // Which records are in a season, and each one's link up to it, are SeasonRecords' (imports and
  // sends, logs of what came and went, are not the season's contents).

  /**
   * Called first in a before trigger of a season's records: each row inside an archived season
   * (on a change, before or after it) is refused.
   */
  public static void refuseChanges() {
    refuse(
      Trigger.isDelete ? Trigger.old : Trigger.new,
      Trigger.isUpdate ? Trigger.old : null
    );
  }

  /** Refuses each row (or its value before a change, olds) inside an archived season. */
  @TestVisible
  private static void refuse(List<SObject> rows, List<SObject> olds) {
    if (archived().isEmpty()) {
      return;
    }
    Map<Id, Id> parents = seasonsOfParents(rows, olds);
    for (Integer i = 0; i < rows.size(); i++) {
      Id season = seasonOf(rows[i], parents);
      if (!archived.containsKey(season) && olds != null) {
        season = seasonOf(olds[i], parents);
      }
      if (archived.containsKey(season)) {
        rows[i].addError(refusal(archived.get(season)));
      }
    }
  }

  /** Why this record can't be changed (it is in an archived season, or is one), or null. */
  public static String refusalFor(Id recordId) {
    if (recordId == null || archived().isEmpty()) {
      return null;
    }
    Id season = recordId.getSObjectType() == Season__c.SObjectType
      ? recordId
      : seasonsOf(new Set<Id>{ recordId }).get(recordId);
    return archived.containsKey(season) ? refusal(archived.get(season)) : null;
  }

  /** Whether the season is archived. */
  public static Boolean isArchived(Id seasonId) {
    return archived().containsKey(seasonId);
  }

  /** "Summer 2025" is archived, so it can't be changed. (A screen adds what to do.) */
  public static String refusal(String seasonName) {
    return AgentRefusal.withFix(
      '"' + seasonName + '" is archived, so it can\'t be changed.',
      'Bring it back first.'
    );
  }

  /**
   * Seasons were made, changed, deleted or restored (before: their values before, or null). Which
   * are archived is read again when next asked only if one of them is or was archived; any other
   * season save keeps what was read, so a request that makes a season reads nothing more.
   */
  public static void seasonsSaved(
    List<Season__c> seasons,
    Map<Id, Season__c> before
  ) {
    for (Season__c season : seasons) {
      Season__c was = before?.get(season.Id);
      if (season.Archived__c || was?.Archived__c == true) {
        archived = null;
        return;
      }
    }
  }

  private static Map<Id, String> archived() {
    if (archived == null) {
      archived = new Map<Id, String>();
      for (Season__c season : [
        SELECT Id, Name
        FROM Season__c
        WHERE Archived__c = TRUE
        WITH SYSTEM_MODE
      ]) {
        archived.put(season.Id, season.Name);
      }
    }
    return archived;
  }

  private static Id seasonOf(SObject row, Map<Id, Id> parents) {
    Schema.SObjectType kind = row.getSObjectType();
    Schema.SObjectField seasonField = SeasonRecords.seasonField(kind);
    if (seasonField != null) {
      return (Id) row.get(seasonField);
    }
    return parents.get((Id) row.get(SeasonRecords.parentField(kind)));
  }

  /** The season of each parent the rows name (none for rows that name their season). */
  private static Map<Id, Id> seasonsOfParents(
    List<SObject> rows,
    List<SObject> olds
  ) {
    Schema.SObjectField parentField = SeasonRecords.parentField(
      rows.getSObjectType()
    );
    Set<Id> parentIds = new Set<Id>();
    if (parentField != null) {
      for (SObject row : rows) {
        parentIds.add((Id) row.get(parentField));
      }
      for (SObject row : olds ?? new List<SObject>()) {
        parentIds.add((Id) row.get(parentField));
      }
    }
    parentIds.remove(null);
    return seasonsOf(parentIds);
  }

  /** Each record's season (records of one kind), read once per request. */
  private static Map<Id, Id> seasonsOf(Set<Id> recordIds) {
    Set<Id> unknown = new Set<Id>(recordIds);
    unknown.removeAll(seasonOfRecord.keySet());
    if (!unknown.isEmpty()) {
      Schema.SObjectType kind = new List<Id>(unknown)[0].getSObjectType();
      String query =
        'SELECT Id, ' +
        pathToSeason(kind) +
        ' FROM ' +
        ShoreshSchema.queryName(kind) +
        ' WHERE Id IN :unknown';
      for (
        SObject record : Database.queryWithBinds(
          query,
          new Map<String, Object>{ 'unknown' => unknown },
          AccessLevel.SYSTEM_MODE
        )
      ) {
        seasonOfRecord.put(record.Id, seasonIn(record));
      }
    }
    Map<Id, Id> result = new Map<Id, Id>();
    for (Id recordId : recordIds) {
      result.put(recordId, seasonOfRecord.get(recordId));
    }
    return result;
  }

  /**
   * The relationship path from a kind of record to its season, as the package names it (read from
   * the schema, so it holds under the namespace): "Division__r.Program__r.Season__c".
   */
  private static String pathToSeason(Schema.SObjectType kind) {
    List<String> path = new List<String>();
    Schema.SObjectType at = kind;
    while (SeasonRecords.seasonField(at) == null) {
      Schema.DescribeFieldResult up = SeasonRecords.parentField(at)
        .getDescribe();
      path.add(up.getRelationshipName());
      at = up.getReferenceTo()[0];
    }
    path.add(ShoreshSchema.queryName(SeasonRecords.seasonField(at)));
    return String.join(path, '.');
  }

  /** The season a record read by pathToSeason holds, walking up its parents. */
  private static Id seasonIn(SObject record) {
    SObject at = record;
    while (SeasonRecords.seasonField(at.getSObjectType()) == null) {
      at = at.getSObject(SeasonRecords.parentField(at.getSObjectType()));
      if (at == null) {
        return null;
      }
    }
    return (Id) at.get(SeasonRecords.seasonField(at.getSObjectType()));
  }
}
