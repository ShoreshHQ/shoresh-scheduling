/**
 * A setup field that names another record (docs/protocol/api.md API-1.49): found by name among the
 * ones the screen's picklist offers (the season's locations, location types or activities, or the
 * program's divisions or time blocks). Left blank or "none" it is cleared; a group's division
 * "none" is No division (DIV-1.1); a time block can't be left blank, as the table requires it. A
 * name not there, or shared by two, is refused naming the ones there are.
 */
public with sharing class AgentSetupNames {
  /** The Id of the record the value names, or null to clear it. */
  public static Id idCalled(
    String key,
    String asked,
    AgentSetupFields.Put put
  ) {
    AgentSetupRecords.Found found = put.found;
    Boolean none = String.isBlank(asked) || IncomingBatch.fold(asked) == 'none';
    if (none && key == 'division') {
      put.extras.noDivisionProgram = found.programId;
      return null;
    }
    if (none && key == 'time_block') {
      throw new SchedulingException(
        AgentSetupFields.aOrAn(found.kind) +
        ' needs its time block (time_block).'
      );
    }
    if (none) {
      return null;
    }
    String term = termOf(key);
    return onlyOne(
      choices(term, found),
      asked,
      new List<String>{
        found.labels.singularInSentence(term),
        found.labels.pluralInSentence(term)
      }
    );
  }

  /** The kind of record a field names. */
  private static String termOf(String key) {
    switch on key {
      when 'location' {
        return 'Location';
      }
      when 'location_type' {
        return 'LocationType';
      }
      when 'rain_plan' {
        return 'Activity';
      }
      when 'division' {
        return 'Division';
      }
      when else {
        return 'TimeBlock';
      }
    }
  }

  /** The records the screen's picklist offers for that kind. */
  private static List<SObject> choices(
    String term,
    AgentSetupRecords.Found found
  ) {
    Id seasonId = found.seasonId;
    Id programId = found.programId;
    switch on term {
      when 'Location' {
        return [
          SELECT Id, Name
          FROM Location__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          ORDER BY
            LocationType__r.SortOrder__c NULLS LAST,
            LocationType__r.Name NULLS LAST,
            SortOrder__c NULLS LAST,
            Name,
            Id
        ];
      }
      when 'LocationType' {
        return [
          SELECT Id, Name
          FROM LocationType__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          ORDER BY SortOrder__c NULLS LAST, Name, Id
        ];
      }
      when 'Activity' {
        return [
          SELECT Id, Name
          FROM Activity__c
          WHERE Season__c = :seasonId
          WITH USER_MODE
          ORDER BY SortOrder__c NULLS LAST, Name, Id
        ];
      }
      when 'Division' {
        return [
          SELECT Id, Name
          FROM Division__c
          WHERE Program__c = :programId AND NoDivision__c = FALSE
          WITH USER_MODE
          ORDER BY SortOrder__c NULLS LAST, Name, Id
        ];
      }
      when else {
        return [
          SELECT Id, Name
          FROM TimeBlock__c
          WHERE Program__c = :programId
          WITH USER_MODE
          ORDER BY StartTime__c, SortOrder__c, Id
        ];
      }
    }
  }

  /**
   * The one row of that name, found as API-1.25 finds a name; none or two are refused (words: the
   * kind, singular then plural).
   */
  private static Id onlyOne(
    List<SObject> rows,
    String asked,
    List<String> words
  ) {
    List<SObject> found = FoundByName.called(rows, asked);
    if (found.size() == 1) {
      return found[0].Id;
    }
    if (!found.isEmpty()) {
      throw new SchedulingException(FoundByName.sameNameSaid(found, words[1]));
    }
    throw new SchedulingException(FoundByName.noneSaid(words, asked, rows));
  }
}
