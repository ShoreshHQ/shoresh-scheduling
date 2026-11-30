/**
 * What deleting a season takes with it, one line per kind that has any ("4 Weeks"), in the camp's
 * words; saved schedules last. A season with nothing in it says so. The one place Delete season's
 * question is said, on the screen and to an AI (SetupDelete, API-1.141). Read in user mode.
 *
 * Its kinds are the season map's (SeasonRecords): every kind inside a season is either named here
 * or listed as going with the record that holds it, and SeasonContentsTest fails on a kind that is
 * neither, so a new kind added to the map is never left out of the question unnoticed.
 */
public with sharing class SeasonContents {
  /**
   * The kinds the question names, in its order, each by its camp word (term); special dates,
   * campers' choices and saved schedules are said in their own words (null).
   */
  private static final List<Schema.SObjectType> NAMED_IN_ORDER = new List<Schema.SObjectType>{
    Week__c.SObjectType,
    Program__c.SObjectType,
    Division__c.SObjectType,
    Group__c.SObjectType,
    TimeBlock__c.SObjectType,
    LocationType__c.SObjectType,
    Location__c.SObjectType,
    StaffMember__c.SObjectType,
    Activity__c.SObjectType,
    FixedActivity__c.SObjectType,
    RecurringActivity__c.SObjectType,
    SpecialDay__c.SObjectType,
    SpecialEvent__c.SObjectType,
    SpecialDate__c.SObjectType,
    ElectiveSet__c.SObjectType,
    Offering__c.SObjectType,
    LinkedChoice__c.SObjectType,
    Camper__c.SObjectType,
    Preference__c.SObjectType,
    Assignment__c.SObjectType,
    Schedule__c.SObjectType
  };
  private static final Map<Schema.SObjectType, String> TERM = new Map<Schema.SObjectType, String>{
    Week__c.SObjectType => 'Week',
    Program__c.SObjectType => 'Program',
    Division__c.SObjectType => 'Division',
    Group__c.SObjectType => 'Group',
    TimeBlock__c.SObjectType => 'TimeBlock',
    LocationType__c.SObjectType => 'LocationType',
    Location__c.SObjectType => 'Location',
    StaffMember__c.SObjectType => 'StaffMember',
    Activity__c.SObjectType => 'Activity',
    FixedActivity__c.SObjectType => 'FixedActivity',
    RecurringActivity__c.SObjectType => 'RecurringActivity',
    SpecialDay__c.SObjectType => 'SpecialDay',
    SpecialEvent__c.SObjectType => 'SpecialEvent',
    ElectiveSet__c.SObjectType => 'ElectiveSet',
    // Word walk W2: every screen says the camp's Elective word for an offering.
    Offering__c.SObjectType => 'Elective',
    LinkedChoice__c.SObjectType => 'LinkedChoice',
    Camper__c.SObjectType => 'Camper',
    Assignment__c.SObjectType => 'Seats'
  };

  /**
   * The kinds inside a season the question doesn't name: each goes with the record that holds it,
   * which is named (who an activity or recurring activity is for, its leaders and off times; a
   * week's days off; a saved schedule's days and published copy; a special item's plan; a linked
   * choice's times; an elective run, whose choices and seats are named).
   */
  @TestVisible
  private static final Set<Schema.SObjectType> GO_WITH_THEIR_HOLDER = new Set<Schema.SObjectType>{
    Coverage__c.SObjectType,
    ActivityEligibility__c.SObjectType,
    ActivityOffTime__c.SObjectType,
    ActivityLeader__c.SObjectType,
    WeekException__c.SObjectType,
    ScheduleDay__c.SObjectType,
    PublishedPlan__c.SObjectType,
    PlanPart__c.SObjectType,
    LinkedChoiceTime__c.SObjectType,
    ElectiveRun__c.SObjectType
  };

  /** The kinds the question names, for SeasonContentsTest's comparison with the season map. */
  @TestVisible
  private static Set<Schema.SObjectType> named() {
    return new Set<Schema.SObjectType>(NAMED_IN_ORDER);
  }

  public static List<String> of(Id seasonId) {
    SeasonSetupReader.SeasonSetup setup = SeasonSetupController.getSeasonSetup(
      seasonId
    );
    // The camp's words, already read with the setup (one read per request).
    CampLabels labels = CampLabels.forCamp(setup.season.Camp__c);
    Map<Schema.SObjectType, Integer> counts = counted(setup);
    counts.putAll(electiveSeats(seasonId));
    List<String> lines = new List<String>();
    for (Schema.SObjectType kind : NAMED_IN_ORDER) {
      Integer count = counts.get(kind) ?? 0;
      if (count > 0) {
        lines.add(said(kind, count, labels));
      }
    }
    return lines.isEmpty()
      ? new List<String>{ 'Nothing set up in it yet' }
      : lines;
  }

  /** One kind's line: "4 Weeks", or the words of a kind that has no camp word of its own. */
  private static String said(
    Schema.SObjectType kind,
    Integer count,
    CampLabels labels
  ) {
    Boolean one = count == 1;
    if (kind == SpecialDate__c.SObjectType) {
      // Each is one special day or event on one day: "3 Special days and special events placed
      // on days".
      return count +
        ' ' +
        (one
          ? labels.singular('SpecialDay') +
            ' or ' +
            labels.singularInSentence('SpecialEvent') +
            ' placed on a day'
          : labels.plural('SpecialDay') +
            ' and ' +
            labels.pluralInSentence('SpecialEvent') +
            ' placed on days');
    }
    if (kind == Preference__c.SObjectType) {
      // Counted by camper, as a camper's choices for several weeks are one person's.
      return 'choices of ' +
        count +
        ' ' +
        (one
          ? labels.singularInSentence('Camper')
          : labels.pluralInSentence('Camper'));
    }
    if (kind == Schedule__c.SObjectType) {
      return count + (one ? ' saved schedule' : ' saved schedules');
    }
    String term = TERM.get(kind);
    return count + ' ' + (one ? labels.singular(term) : labels.plural(term));
  }

  /** Each kind's count from the setup screen's own read. */
  private static Map<Schema.SObjectType, Integer> counted(
    SeasonSetupReader.SeasonSetup setup
  ) {
    Map<Schema.SObjectType, Integer> counts = new Map<Schema.SObjectType, Integer>{
      Week__c.SObjectType => sizeOf(setup.weeks),
      Program__c.SObjectType => sizeOf(setup.programs),
      LocationType__c.SObjectType => sizeOf(setup.locationTypes),
      Location__c.SObjectType => sizeOf(setup.locations),
      StaffMember__c.SObjectType => sizeOf(setup.staff),
      Activity__c.SObjectType => sizeOf(setup.activities),
      Schedule__c.SObjectType => sizeOf(setup.schedules),
      SpecialDay__c.SObjectType => sizeOf(setup.special?.specialDays),
      SpecialEvent__c.SObjectType => sizeOf(setup.special?.specialEvents),
      ElectiveSet__c.SObjectType => sizeOf(setup.electives?.sets),
      Offering__c.SObjectType => sizeOf(setup.electives?.offerings),
      LinkedChoice__c.SObjectType => sizeOf(setup.electives?.linkedChoices)
    };
    Integer placed = 0;
    for (
      SpecialItems.Brief brief : setup.special?.briefs ??
        new List<SpecialItems.Brief>()
    ) {
      placed += sizeOf(brief.days);
    }
    counts.put(SpecialDate__c.SObjectType, placed);
    Integer divisions = 0;
    Integer groups = 0;
    Integer timeBlocks = 0;
    Integer fixedActivities = 0;
    Integer recurringActivities = 0;
    for (SeasonSetupReader.ProgramSetup entry : setup.programs) {
      timeBlocks += sizeOf(entry.timeBlocks);
      fixedActivities += sizeOf(entry.fixedActivities);
      recurringActivities += sizeOf(entry.recurringActivities);
      for (SeasonSetupReader.DivisionSetup each : entry.divisions) {
        groups += sizeOf(each.groups);
        // DIV-1.1: holding records are not counted as divisions.
        if (!each.division.NoDivision__c) {
          divisions++;
        }
      }
    }
    counts.put(Division__c.SObjectType, divisions);
    counts.put(Group__c.SObjectType, groups);
    counts.put(TimeBlock__c.SObjectType, timeBlocks);
    counts.put(FixedActivity__c.SObjectType, fixedActivities);
    counts.put(RecurringActivity__c.SObjectType, recurringActivities);
    return counts;
  }

  /**
   * The season's campers, the campers whose choices there are, and its seats as the seats screen
   * shows them: a final run's seats once, not again in the new version started from it (the
   * screen shows the new version's). The setup screen doesn't read them. Three counts, in system
   * mode on purpose: the delete takes them all (SeasonTriggerHandler), so the question says them
   * all, even ones the person can't see. Only numbers are read, never a record.
   */
  private static Map<Schema.SObjectType, Integer> electiveSeats(Id seasonId) {
    return new Map<Schema.SObjectType, Integer>{
      Camper__c.SObjectType => [
        SELECT COUNT()
        FROM Camper__c
        WHERE Season__c = :seasonId
        WITH SYSTEM_MODE
      ],
      // Counted by camper: a camper's choices in several weeks, or in a run and its new
      // version, are one person's.
      Preference__c.SObjectType => [
        SELECT COUNT()
        FROM Camper__c
        WHERE
          Season__c = :seasonId
          AND Id IN (
            SELECT Camper__c
            FROM Preference__c
            WHERE ElectiveRun__r.Season__c = :seasonId
          )
        WITH SYSTEM_MODE
      ],
      Assignment__c.SObjectType => [
        SELECT COUNT()
        FROM Assignment__c
        WHERE
          ElectiveRun__r.Season__c = :seasonId
          AND ElectiveRun__c NOT IN (
            SELECT NewVersionOf__c
            FROM ElectiveRun__c
            WHERE Season__c = :seasonId AND NewVersionOf__c != NULL
          )
        WITH SYSTEM_MODE
      ]
    };
  }

  private static Integer sizeOf(List<Object> rows) {
    return rows == null ? 0 : rows.size();
  }
}
