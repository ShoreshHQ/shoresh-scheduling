/**
 * What keeps a record an import made, for Undo (ImportUndoDeletes): anything not made by the
 * import, or kept by this Undo, inside it or pointing at it through a link that would quietly
 * clear. Each kind's check is a sub-query read with its values.
 */
public with sharing class ImportUndoHolders {
  // What keeps each kind listed here: anything not made by the import, or kept by this Undo,
  // inside it (its master-detail children, from SeasonRecords) or pointing at it through one of
  // these links, which would quietly clear (a time block an item ends at, an activity used as a
  // rain plan). Only kinds listed are checked: a saved schedule's days go with it.
  // Each is the child's field pointing at the kind; the parent's list of them is looked up.
  private static final Map<String, List<Schema.SObjectField>> INSIDE = new Map<String, List<Schema.SObjectField>>{
    // A camper with choices or seats the batch didn't make keeps them.
    'Camper' => new List<Schema.SObjectField>{
      Preference__c.Camper__c,
      Assignment__c.Camper__c
    },
    // Its divisions, time blocks, fixed and recurring activities and schedules.
    'Program' => new List<Schema.SObjectField>(),
    // Its groups.
    'Division' => new List<Schema.SObjectField>(),
    // A week added by a workbook that anything else now uses (a version, a week off) stays.
    'Week' => new List<Schema.SObjectField>{
      Schedule__c.Week__c,
      SpecialDate__c.Week__c
    },
    // A special day put on another day by hand: kept.
    'SpecialDay' => new List<Schema.SObjectField>{
      SpecialDate__c.SpecialDay__c
    },
    // An event put on a day, or given a schedule, since: kept (a list adds neither).
    'SpecialEvent' => new List<Schema.SObjectField>{
      SpecialDate__c.SpecialEvent__c,
      PlanPart__c.SpecialEvent__c
    },
    'TimeBlock' => new List<Schema.SObjectField>{
      FixedActivity__c.LastTimeBlock__c,
      RecurringActivity__c.LastTimeBlock__c,
      // A set's time (repo ADR 0027; ELECT-7.5) the import didn't make keeps its block.
      ElectiveSet__c.TimeBlock__c,
      ElectiveSet__c.LastTimeBlock__c
    },
    // A fixed or recurring activity or activity kept keeps its place.
    'Location' => new List<Schema.SObjectField>{
      Activity__c.Location__c,
      FixedActivity__c.Location__c,
      RecurringActivity__c.Location__c
    },
    // Who can do it, when it can't run and who leads it, and an activity using it as a rain plan
    // or an offering of it.
    'Activity' => new List<Schema.SObjectField>{
      Activity__c.RainPlan__c,
      Offering__c.Activity__c
    },
    // Who it covers or weeks it is off that the import didn't make: kept, with what it made.
    'RecurringActivity' => new List<Schema.SObjectField>{
      Coverage__c.RecurringActivity__c,
      WeekException__c.RecurringActivity__c
    },
    // A staff member someone named as a leader since keeps them.
    'StaffMember' => new List<Schema.SObjectField>{
      ActivityLeader__c.StaffMember__c
    },
    // A type's locations would quietly lose it: one the import didn't add keeps it.
    'LocationType' => new List<Schema.SObjectField>{
      Location__c.LocationType__c
    },
    // A set's offerings and linked choices go with it (master-detail): one the import didn't
    // make keeps it, as does a run that uses it, or who its time is for set by hand (ELECT-7.4).
    'ElectiveSet' => new List<Schema.SObjectField>{
      ElectiveRun__c.ElectiveSet__c,
      Coverage__c.ElectiveSet__c
    },
    // A linked choice's periods go with it (master-detail): a period added by hand keeps it, as
    // do who it is for and seats given in it.
    'LinkedChoice' => new List<Schema.SObjectField>{
      Coverage__c.LinkedChoice__c,
      Assignment__c.LinkedChoice__c
    },
    // An offering's linked choices go with it (ElectiveSetupTriggers): one keeps it, as do
    // seats given in it.
    'Offering' => new List<Schema.SObjectField>{
      LinkedChoice__c.Offering__c,
      Assignment__c.Offering__c
    },
    // A copied season (INGEST-5.10) with anything in it the copy didn't make, or that this Undo
    // keeps, stays; so does one copied again since. Its import log is not counted.
    'Season' => new List<Schema.SObjectField>{
      Send__c.Season__c,
      Season__c.CopiedFrom__c
    }
  };

  /**
   * What is inside a kind (INSIDE), by its relationship name from the platform, each with the
   * sub-query that finds one there the import did not make (bound as createdIds by the query it
   * goes in): none for a kind with nothing inside.
   */
  public static Map<String, String> subqueries(String term) {
    Map<String, String> result = new Map<String, String>();
    Schema.SObjectType type = ImportFields.ofTerm(term);
    for (Schema.SObjectField child : keepingLinks(term, type)) {
      String relationship = ShoreshSchema.childRelationship(type, child);
      result.put(
        relationship,
        '(SELECT Id FROM ' +
          relationship +
          ' WHERE Id NOT IN :createdIds LIMIT 1)'
      );
    }
    return result;
  }

  /** The links into a kind listed in INSIDE that keep it: what is inside it, then INSIDE's own. */
  private static List<Schema.SObjectField> keepingLinks(
    String term,
    Schema.SObjectType type
  ) {
    List<Schema.SObjectField> links = new List<Schema.SObjectField>();
    if (INSIDE.containsKey(term)) {
      links.addAll(SeasonRecords.inside(type).values());
      links.addAll(INSIDE.get(term));
    }
    return links;
  }
}
