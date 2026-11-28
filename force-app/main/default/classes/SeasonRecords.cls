/**
 * What a season holds: every kind of record inside a season, each with its link up, to the season
 * itself or to the record it sits inside. The one list of the season's shape: archive (ADR 0029),
 * Undo's "in use" check and the camp snapshot in tests ask it instead of keeping their own, and
 * the setup delete question asks it for its kinds' season links, so a new kind of record is added
 * here once. SeasonRecordsTest compares it
 * with the org's schema: every master-detail child of a kind listed here is listed too, except
 * imports and sends, which are logs of what came and went, not the season's contents.
 *
 * Typed references only (ADR 0009); nothing is read from the org.
 */
public with sharing class SeasonRecords {
  // Each kind that holds records inside it -> the kinds directly inside it, with their link up.
  private static final Map<Schema.SObjectType, Map<Schema.SObjectType, Schema.SObjectField>> TREE = new Map<Schema.SObjectType, Map<Schema.SObjectType, Schema.SObjectField>>{
    Season__c.SObjectType => new Map<Schema.SObjectType, Schema.SObjectField>{
      Week__c.SObjectType => Week__c.Season__c,
      Program__c.SObjectType => Program__c.Season__c,
      LocationType__c.SObjectType => LocationType__c.Season__c,
      Location__c.SObjectType => Location__c.Season__c,
      StaffMember__c.SObjectType => StaffMember__c.Season__c,
      Activity__c.SObjectType => Activity__c.Season__c,
      Coverage__c.SObjectType => Coverage__c.Season__c,
      ElectiveSet__c.SObjectType => ElectiveSet__c.Season__c,
      SpecialDay__c.SObjectType => SpecialDay__c.Season__c,
      SpecialDate__c.SObjectType => SpecialDate__c.Season__c,
      SpecialEvent__c.SObjectType => SpecialEvent__c.Season__c,
      PlanPart__c.SObjectType => PlanPart__c.Season__c,
      Camper__c.SObjectType => Camper__c.Season__c,
      ElectiveRun__c.SObjectType => ElectiveRun__c.Season__c
    },
    Program__c.SObjectType => new Map<Schema.SObjectType, Schema.SObjectField>{
      Division__c.SObjectType => Division__c.Program__c,
      TimeBlock__c.SObjectType => TimeBlock__c.Program__c,
      FixedActivity__c.SObjectType => FixedActivity__c.Program__c,
      RecurringActivity__c.SObjectType => RecurringActivity__c.Program__c,
      Schedule__c.SObjectType => Schedule__c.Program__c
    },
    Division__c.SObjectType => new Map<Schema.SObjectType, Schema.SObjectField>{
      Group__c.SObjectType => Group__c.Division__c
    },
    Schedule__c.SObjectType => new Map<Schema.SObjectType, Schema.SObjectField>{
      ScheduleDay__c.SObjectType => ScheduleDay__c.Schedule__c,
      PublishedPlan__c.SObjectType => PublishedPlan__c.Schedule__c
    },
    Week__c.SObjectType => new Map<Schema.SObjectType, Schema.SObjectField>{
      WeekException__c.SObjectType => WeekException__c.Week__c
    },
    Activity__c.SObjectType => new Map<Schema.SObjectType, Schema.SObjectField>{
      ActivityEligibility__c.SObjectType => ActivityEligibility__c.Activity__c,
      ActivityOffTime__c.SObjectType => ActivityOffTime__c.Activity__c,
      ActivityLeader__c.SObjectType => ActivityLeader__c.Activity__c
    },
    ElectiveSet__c.SObjectType => new Map<Schema.SObjectType, Schema.SObjectField>{
      Offering__c.SObjectType => Offering__c.ElectiveSet__c,
      LinkedChoice__c.SObjectType => LinkedChoice__c.ElectiveSet__c
    },
    LinkedChoice__c.SObjectType => new Map<Schema.SObjectType, Schema.SObjectField>{
      LinkedChoiceTime__c.SObjectType => LinkedChoiceTime__c.LinkedChoice__c
    },
    ElectiveRun__c.SObjectType => new Map<Schema.SObjectType, Schema.SObjectField>{
      Assignment__c.SObjectType => Assignment__c.ElectiveRun__c,
      Preference__c.SObjectType => Preference__c.ElectiveRun__c
    }
  };

  // Each kind inside a season -> its link up, and the kind that link points at.
  private static final Map<Schema.SObjectType, Schema.SObjectField> LINK_UP = new Map<Schema.SObjectType, Schema.SObjectField>();
  private static final Map<Schema.SObjectType, Schema.SObjectType> HELD_BY = new Map<Schema.SObjectType, Schema.SObjectType>();

  static {
    for (Schema.SObjectType parent : TREE.keySet()) {
      Map<Schema.SObjectType, Schema.SObjectField> inside = TREE.get(parent);
      for (Schema.SObjectType kind : inside.keySet()) {
        LINK_UP.put(kind, inside.get(kind));
        HELD_BY.put(kind, parent);
      }
    }
  }

  /** Every kind of record inside a season (the season itself is not one). */
  public static Set<Schema.SObjectType> kinds() {
    return new Set<Schema.SObjectType>(LINK_UP.keySet());
  }

  /** The kinds directly inside this one (a season, or a kind inside it), each with its link up. */
  public static Map<Schema.SObjectType, Schema.SObjectField> inside(
    Schema.SObjectType holder
  ) {
    return new Map<Schema.SObjectType, Schema.SObjectField>(
      TREE.get(holder) ?? new Map<Schema.SObjectType, Schema.SObjectField>()
    );
  }

  /** The kind's link to its season (Week__c.Season__c); null if it sits inside another record. */
  public static Schema.SObjectField seasonField(Schema.SObjectType kind) {
    return HELD_BY.get(kind) == Season__c.SObjectType
      ? LINK_UP.get(kind)
      : null;
  }

  /** The kind's link to the record it sits inside (Group__c.Division__c); null if it names its season. */
  public static Schema.SObjectField parentField(Schema.SObjectType kind) {
    return HELD_BY.get(kind) == Season__c.SObjectType
      ? null
      : LINK_UP.get(kind);
  }
}
