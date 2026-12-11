/**
 * What an import writes, one description per kind of record (architecture review 2026-11-30, #1):
 * its object, the fields any import writes on it, what Undo does with the ones it made (in Undo's
 * order), whether Undo counts them, and which of the AI's import stamps sees them. Undo
 * (ImportUndoDeletes, ImportUndoHolders, ImportUndoKeptRows, ImportUndoCount), the writer
 * (ImportWriter, which refuses a field not listed here as it writes) and the AI's stamp
 * (AgentImportStamp) all read it, through ImportFields, so none can fall behind the others.
 *
 * Written out on purpose, never built from SeasonRecords: a new kind of record in a season is
 * not one Undo may touch until it is added here.
 */
public with sharing class ImportKind {
  /** What Undo does with the records of a kind an import made (ImportUndoDeletes). */
  public enum UndoRole {
    // Removed in its turn, unless edited since or something not the import's holds it.
    ALONE,
    // Decided first, in Undo's order: one kept keeps the rows that go with it.
    ITEM,
    // Kept with its item when Undo keeps that item; removed in its turn otherwise.
    WITH_ITEM,
    // Never removed on its own: it goes with the record it is inside (master-detail).
    WITH_PARENT
  }

  /** Which of the AI's import stamps sees a kind (AgentImportStamp; API-1.80, API-1.84). */
  public enum StampScope {
    // Every import's review: the setup's stamp.
    SETUP,
    // Only Import last year's, which also reads the weeks' schedules.
    SCHEDULES,
    // Neither: only an outside system's batch writes it, and no AI import reviews one.
    NONE
  }

  /** ImportWriter's name for it ("Group"), as the import log keeps it. */
  public final String term;
  public final Schema.SObjectType type;
  // Read only through writes() and copies (fields, items, keptBy): no caller can change it.
  private final Set<Schema.SObjectField> written;
  private List<Schema.SObjectField> itemLinks;
  private List<Schema.SObjectField> keepingLinks;
  /** Every field any import writes on it (a copy). */
  public Set<Schema.SObjectField> fields {
    get {
      return written.clone();
    }
  }
  public UndoRole undo { get; private set; }
  /** WITH_ITEM: its fields naming the items it is kept with (a copy). */
  public List<Schema.SObjectField> items {
    get {
      return itemLinks.clone();
    }
  }
  /**
   * What keeps one Undo would remove, besides being edited since: null for nothing; otherwise
   * anything not made by the import inside it (its master-detail children, SeasonRecords) and
   * anything pointing at it through these links, which would quietly clear (a copy).
   */
  public List<Schema.SObjectField> keptBy {
    get {
      return keepingLinks?.clone();
    }
  }
  /** Whether the import's Added total counts it (and so Undo's Removed). */
  public Boolean counted { get; private set; }
  public StampScope stamp { get; private set; }
  /** Its field naming what it hangs on for the stamp; null for the season itself. */
  public Schema.SObjectField under { get; private set; }

  private ImportKind(
    String term,
    Schema.SObjectType type,
    List<Schema.SObjectField> fields
  ) {
    this.term = term;
    this.type = type;
    this.written = new Set<Schema.SObjectField>(fields);
    this.undo = UndoRole.ALONE;
    this.itemLinks = new List<Schema.SObjectField>();
    this.counted = true;
  }

  private ImportKind item() {
    undo = UndoRole.ITEM;
    return this;
  }

  private ImportKind withItem(List<Schema.SObjectField> links) {
    undo = UndoRole.WITH_ITEM;
    itemLinks = links;
    return this;
  }

  private ImportKind withParent() {
    undo = UndoRole.WITH_PARENT;
    return this;
  }

  private ImportKind keptWhen(List<Schema.SObjectField> links) {
    keepingLinks = links;
    return this;
  }

  /** Whether any import writes this field on it. */
  public Boolean writes(Schema.SObjectField field) {
    return written.contains(field);
  }

  private ImportKind uncounted() {
    counted = false;
    return this;
  }

  private ImportKind stamped(StampScope which, Schema.SObjectField link) {
    stamp = which;
    under = link;
    return this;
  }

  /**
   * As an import writes (ImportWriter): every field these rows were given is one listed for their
   * kind, so whatever the log keeps of them Undo can read back. One that isn't is Shoresh's own
   * mistake, refused before anything is saved, so a test of any import or copy fails at once.
   */
  public static void checkWritten(List<SObject> rows) {
    for (SObject row : rows) {
      ImportKind kind = ImportFields.kindOf(row.getSObjectType());
      for (Schema.SObjectField given : ImportLogValues.written(row).values()) {
        if (!kind.writes(given)) {
          throw new IllegalArgumentException(
            'An import writes ' +
              given +
              ' on ' +
              kind.term +
              ', which ImportKind does not list: Undo could not read it back.'
          );
        }
      }
    }
  }

  private static ImportKind f(
    String term,
    Schema.SObjectType type,
    List<Schema.SObjectField> fields
  ) {
    return new ImportKind(term, type, fields);
  }

  // Every kind, children first. Fields: ImportListRows, ImportItemWrites, ImportStructureWrites,
  // ImportElectiveWrites, ImportVersionWrites, ImportWhoKinds, the workbook's kinds, an outside
  // system's batches, and Copy season's copiers, which also write CopiedFrom__c and the former
  // names a person renamed things from (INGEST-2.22).
  public static List<ImportKind> described() {
    StampScope setup = StampScope.SETUP;
    return new List<ImportKind>{
      // A batch from another system (IncomingBatch): choices before their campers.
      f(
          'Preference',
          Preference__c.SObjectType,
          new List<Schema.SObjectField>{
            Preference__c.ElectiveRun__c,
            Preference__c.Camper__c,
            Preference__c.Group__c,
            Preference__c.Choices__c,
            Preference__c.ImportedChoices__c,
            Preference__c.ChoicesChangedAt__c
          }
        )
        .stamped(StampScope.NONE, null),
      f(
          'Camper',
          Camper__c.SObjectType,
          new List<Schema.SObjectField>{
            Camper__c.Name,
            Camper__c.Season__c,
            Camper__c.CamperNumber__c,
            Camper__c.OutsideId__c,
            Camper__c.SourceSystem__c,
            Camper__c.Withdrawn__c,
            Camper__c.OutsideChangedAt__c
          }
        )
        // A camper with choices or seats the batch didn't make keeps them.
        .keptWhen(
          new List<Schema.SObjectField>{
            Preference__c.Camper__c,
            Assignment__c.Camper__c
          }
        )
        .stamped(StampScope.NONE, null),
      // A week's day the import made a special day (INGEST-4.3): its day first; its plan goes
      // with it (SpecialItemTriggerHandler). Only Import last year puts one on a day.
      f(
          'SpecialDate',
          SpecialDate__c.SObjectType,
          new List<Schema.SObjectField>{
            SpecialDate__c.Season__c,
            SpecialDate__c.SpecialDay__c,
            SpecialDate__c.Week__c,
            SpecialDate__c.Day__c
          }
        )
        .uncounted()
        .stamped(StampScope.SCHEDULES, SpecialDate__c.Season__c),
      // Decided before its day goes: a special day kept keeps its day. One put on another day
      // by hand is kept.
      f(
          'SpecialDay',
          SpecialDay__c.SObjectType,
          new List<Schema.SObjectField>{
            SpecialDay__c.Name,
            SpecialDay__c.Season__c,
            SpecialDay__c.Notes__c
          }
        )
        .item()
        .keptWhen(new List<Schema.SObjectField>{ SpecialDate__c.SpecialDay__c })
        .stamped(setup, SpecialDay__c.Season__c),
      // The Special events screen's list (SPECIAL-2.3, SPECIAL-2.8): one put on a day, or given
      // a schedule, since is kept (a list adds neither).
      f(
          'SpecialEvent',
          SpecialEvent__c.SObjectType,
          new List<Schema.SObjectField>{
            SpecialEvent__c.Name,
            SpecialEvent__c.Season__c,
            SpecialEvent__c.Location__c,
            SpecialEvent__c.Notes__c
          }
        )
        .keptWhen(
          new List<Schema.SObjectField>{
            SpecialDate__c.SpecialEvent__c,
            PlanPart__c.SpecialEvent__c
          }
        )
        .stamped(setup, SpecialEvent__c.Season__c),
      // Weeks items are off (a workbook's Runs in, slice 4c part D), before the items and weeks.
      f(
          'WeekException',
          WeekException__c.SObjectType,
          new List<Schema.SObjectField>{
            WeekException__c.Week__c,
            WeekException__c.Group__c,
            WeekException__c.Location__c,
            WeekException__c.Activity__c,
            WeekException__c.FixedActivity__c,
            WeekException__c.RecurringActivity__c
          }
        )
        .withItem(
          new List<Schema.SObjectField>{
            WeekException__c.Group__c,
            WeekException__c.Location__c,
            WeekException__c.Activity__c,
            WeekException__c.FixedActivity__c,
            WeekException__c.RecurringActivity__c
          }
        )
        .stamped(setup, WeekException__c.Week__c),
      // When an activity can't run (ADR 0031 A2): boxes of When it runs a list took off (A7),
      // before their activities.
      f(
          'ActivityOffTime',
          ActivityOffTime__c.SObjectType,
          new List<Schema.SObjectField>{
            ActivityOffTime__c.Activity__c,
            ActivityOffTime__c.TimeBlock__c,
            ActivityOffTime__c.Day__c
          }
        )
        .withItem(
          new List<Schema.SObjectField>{ ActivityOffTime__c.Activity__c }
        )
        .uncounted()
        .stamped(setup, ActivityOffTime__c.Activity__c),
      // Who leads each activity (ADR 0031 piece B), before activities and staff.
      f(
          'ActivityLeader',
          ActivityLeader__c.SObjectType,
          new List<Schema.SObjectField>{
            ActivityLeader__c.Activity__c,
            ActivityLeader__c.StaffMember__c
          }
        )
        .withItem(
          new List<Schema.SObjectField>{
            ActivityLeader__c.Activity__c,
            ActivityLeader__c.StaffMember__c
          }
        )
        .uncounted()
        .stamped(setup, ActivityLeader__c.Activity__c),
      // Last year's schedule kept as a version, shown on its own; only Import last year reads
      // the weeks' schedules.
      f(
          'Schedule',
          Schedule__c.SObjectType,
          new List<Schema.SObjectField>{
            Schedule__c.Name,
            Schedule__c.Program__c,
            Schedule__c.Week__c,
            Schedule__c.Status__c,
            Schedule__c.Origin__c,
            Schedule__c.VersionReason__c
          }
        )
        .uncounted()
        .stamped(StampScope.SCHEDULES, Schedule__c.Program__c),
      // Who a recurring activity covers, or who an elective set's time is for (ELECT-7.4).
      f(
          'Coverage',
          Coverage__c.SObjectType,
          new List<Schema.SObjectField>{
            Coverage__c.Season__c,
            Coverage__c.RecurringActivity__c,
            Coverage__c.Division__c,
            Coverage__c.Group__c,
            Coverage__c.LinkedChoice__c,
            Coverage__c.ElectiveSet__c
          }
        )
        .withItem(
          new List<Schema.SObjectField>{
            Coverage__c.RecurringActivity__c,
            Coverage__c.ElectiveSet__c
          }
        )
        .uncounted()
        .stamped(setup, Coverage__c.Season__c),
      // Import last year's double periods (slice E9): their periods go with them. A period
      // added by hand keeps one, as do who it is for and seats given in it.
      f(
          'LinkedChoice',
          LinkedChoice__c.SObjectType,
          new List<Schema.SObjectField>{
            LinkedChoice__c.Name,
            LinkedChoice__c.ElectiveSet__c,
            LinkedChoice__c.Offering__c,
            LinkedChoice__c.AppliesTo__c,
            LinkedChoice__c.SortOrder__c,
            LinkedChoice__c.CopiedFrom__c
          }
        )
        .item()
        .keptWhen(
          new List<Schema.SObjectField>{
            Coverage__c.LinkedChoice__c,
            Assignment__c.LinkedChoice__c
          }
        )
        .stamped(setup, LinkedChoice__c.ElectiveSet__c),
      f(
          'LinkedChoiceTime',
          LinkedChoiceTime__c.SObjectType,
          new List<Schema.SObjectField>{
            LinkedChoiceTime__c.LinkedChoice__c,
            LinkedChoiceTime__c.Weekday__c,
            LinkedChoiceTime__c.TimeBlock__c
          }
        )
        .withParent()
        .uncounted()
        .stamped(setup, LinkedChoiceTime__c.LinkedChoice__c),
      // The Electives list's offerings, or Import last year's: an offering's linked choices go
      // with it (ElectiveSetupTriggers); one keeps it, as do seats given in it.
      f(
          'Offering',
          Offering__c.SObjectType,
          new List<Schema.SObjectField>{
            Offering__c.ElectiveSet__c,
            Offering__c.Activity__c,
            Offering__c.Seats__c,
            Offering__c.NoSeatLimit__c,
            Offering__c.MinimumToRun__c,
            Offering__c.Proposed__c,
            Offering__c.CopiedFrom__c
          }
        )
        .item()
        .keptWhen(
          new List<Schema.SObjectField>{
            LinkedChoice__c.Offering__c,
            Assignment__c.Offering__c
          }
        )
        .stamped(setup, Offering__c.ElectiveSet__c),
      // A set's offerings and linked choices go with it (master-detail): one the import didn't
      // make keeps it, as does a run that uses it, or who its time is for set by hand
      // (ELECT-7.4). Its time (repo ADR 0027): Import last year and Copy season write it.
      f(
          'ElectiveSet',
          ElectiveSet__c.SObjectType,
          new List<Schema.SObjectField>{
            ElectiveSet__c.Name,
            ElectiveSet__c.Season__c,
            ElectiveSet__c.CopiedFrom__c,
            ElectiveSet__c.TimeBlock__c,
            ElectiveSet__c.LastTimeBlock__c,
            ElectiveSet__c.Monday__c,
            ElectiveSet__c.Tuesday__c,
            ElectiveSet__c.Wednesday__c,
            ElectiveSet__c.Thursday__c,
            ElectiveSet__c.Friday__c,
            ElectiveSet__c.Saturday__c,
            ElectiveSet__c.Sunday__c
          }
        )
        .item()
        .keptWhen(
          new List<Schema.SObjectField>{
            ElectiveRun__c.ElectiveSet__c,
            Coverage__c.ElectiveSet__c
          }
        )
        .stamped(setup, ElectiveSet__c.Season__c),
      // Who it covers or weeks it is off that the import didn't make: kept, with what it made.
      f(
          'RecurringActivity',
          RecurringActivity__c.SObjectType,
          new List<Schema.SObjectField>{
            RecurringActivity__c.Name,
            RecurringActivity__c.Program__c,
            RecurringActivity__c.TimeBlock__c,
            RecurringActivity__c.Location__c,
            RecurringActivity__c.Length__c,
            RecurringActivity__c.LastTimeBlock__c,
            RecurringActivity__c.Monday__c,
            RecurringActivity__c.Tuesday__c,
            RecurringActivity__c.Wednesday__c,
            RecurringActivity__c.Thursday__c,
            RecurringActivity__c.Friday__c,
            RecurringActivity__c.Saturday__c,
            RecurringActivity__c.Sunday__c,
            RecurringActivity__c.SortOrder__c,
            RecurringActivity__c.CopiedFrom__c
          }
        )
        .item()
        .keptWhen(
          new List<Schema.SObjectField>{
            Coverage__c.RecurringActivity__c,
            WeekException__c.RecurringActivity__c
          }
        )
        .stamped(setup, RecurringActivity__c.Program__c),
      f(
          'FixedActivity',
          FixedActivity__c.SObjectType,
          new List<Schema.SObjectField>{
            FixedActivity__c.Name,
            FixedActivity__c.Program__c,
            FixedActivity__c.TimeBlock__c,
            FixedActivity__c.Location__c,
            FixedActivity__c.Length__c,
            FixedActivity__c.EarlyDay__c,
            FixedActivity__c.EarlyBlocks__c,
            FixedActivity__c.SortOrder__c,
            FixedActivity__c.CopiedFrom__c,
            // Not written, but kept beside a new time block or length so Undo puts it back
            // (ImportLogValues).
            FixedActivity__c.LastTimeBlock__c
          }
        )
        .item()
        .stamped(setup, FixedActivity__c.Program__c),
      // Who can do it, when it can't run and who leads it go with it; an activity using it as a
      // rain plan or an offering of it keeps it.
      f(
          'Activity',
          Activity__c.SObjectType,
          new List<Schema.SObjectField>{
            Activity__c.Name,
            Activity__c.Season__c,
            Activity__c.Location__c,
            Activity__c.RainPlan__c,
            Activity__c.SortOrder__c,
            Activity__c.Length__c,
            Activity__c.TimesPerWeekMin__c,
            Activity__c.TimesPerWeekMax__c,
            Activity__c.NoWeeklyMax__c,
            Activity__c.Priority__c,
            Activity__c.Outdoor__c,
            Activity__c.GroupsAtOnce__c,
            Activity__c.NoGroupLimit__c,
            Activity__c.SameDivisionOnly__c,
            Activity__c.EarlyWeekCount__c,
            Activity__c.EarlyWeekByDay__c,
            Activity__c.Notes__c,
            Activity__c.CopiedFrom__c,
            Activity__c.FormerNames__c
          }
        )
        .item()
        .keptWhen(
          new List<Schema.SObjectField>{
            Activity__c.RainPlan__c,
            Offering__c.Activity__c
          }
        )
        .stamped(setup, Activity__c.Season__c),
      // Who can do an activity: only ever added with a new activity, so it goes with it.
      f(
          'ActivityEligibility',
          ActivityEligibility__c.SObjectType,
          new List<Schema.SObjectField>{
            ActivityEligibility__c.Activity__c,
            ActivityEligibility__c.Division__c,
            ActivityEligibility__c.Group__c
          }
        )
        .withParent()
        .uncounted()
        .stamped(setup, ActivityEligibility__c.Activity__c),
      // A fixed or recurring activity or activity kept keeps its place.
      f(
          'Location',
          Location__c.SObjectType,
          new List<Schema.SObjectField>{
            Location__c.Name,
            Location__c.Season__c,
            Location__c.GroupsThatFit__c,
            Location__c.LocationType__c,
            Location__c.Area__c,
            Location__c.Notes__c,
            Location__c.SortOrder__c,
            Location__c.CopiedFrom__c
          }
        )
        .item()
        .keptWhen(
          new List<Schema.SObjectField>{
            Activity__c.Location__c,
            FixedActivity__c.Location__c,
            RecurringActivity__c.Location__c
          }
        )
        .stamped(setup, Location__c.Season__c),
      // Staff (ADR 0031 piece B): one someone named as a leader since is kept.
      f(
          'StaffMember',
          StaffMember__c.SObjectType,
          new List<Schema.SObjectField>{
            StaffMember__c.Name,
            StaffMember__c.Season__c,
            StaffMember__c.Notes__c,
            StaffMember__c.SortOrder__c,
            StaffMember__c.CopiedFrom__c,
            StaffMember__c.SourceSystem__c,
            StaffMember__c.OutsideId__c
          }
        )
        .item()
        .keptWhen(
          new List<Schema.SObjectField>{ ActivityLeader__c.StaffMember__c }
        )
        .stamped(setup, StaffMember__c.Season__c),
      // A type's locations would quietly lose it: one the import didn't add keeps it.
      f(
          'LocationType',
          LocationType__c.SObjectType,
          new List<Schema.SObjectField>{
            LocationType__c.Name,
            LocationType__c.Season__c,
            LocationType__c.SortOrder__c,
            LocationType__c.CopiedFrom__c
          }
        )
        .keptWhen(new List<Schema.SObjectField>{ Location__c.LocationType__c })
        .stamped(setup, LocationType__c.Season__c),
      f(
          'Group',
          Group__c.SObjectType,
          new List<Schema.SObjectField>{
            Group__c.Name,
            Group__c.Division__c,
            Group__c.Availability__c,
            Group__c.SortOrder__c,
            Group__c.CopiedFrom__c,
            Group__c.FormerNames__c
          }
        )
        .item()
        .stamped(setup, Group__c.Division__c),
      // Its groups.
      f(
          'Division',
          Division__c.SObjectType,
          new List<Schema.SObjectField>{
            Division__c.Name,
            Division__c.Program__c,
            Division__c.SortOrder__c,
            // DIV-1.1: a holding record of a group in no division.
            Division__c.NoDivision__c,
            Division__c.CopiedFrom__c,
            Division__c.FormerNames__c
          }
        )
        .keptWhen(new List<Schema.SObjectField>())
        .stamped(setup, Division__c.Program__c),
      // A fixed or recurring activity ending at it, or a set's time (repo ADR 0027; ELECT-7.5),
      // the import didn't make keeps its block.
      f(
          'TimeBlock',
          TimeBlock__c.SObjectType,
          new List<Schema.SObjectField>{
            TimeBlock__c.Name,
            TimeBlock__c.Program__c,
            TimeBlock__c.SortOrder__c,
            TimeBlock__c.StartTime__c,
            TimeBlock__c.EndTime__c,
            TimeBlock__c.PartOfDay__c,
            TimeBlock__c.CopiedFrom__c
          }
        )
        .keptWhen(
          new List<Schema.SObjectField>{
            FixedActivity__c.LastTimeBlock__c,
            RecurringActivity__c.LastTimeBlock__c,
            ElectiveSet__c.TimeBlock__c,
            ElectiveSet__c.LastTimeBlock__c
          }
        )
        .stamped(setup, TimeBlock__c.Program__c),
      // Its divisions, time blocks, fixed and recurring activities and schedules.
      f(
          'Program',
          Program__c.SObjectType,
          new List<Schema.SObjectField>{
            Program__c.Name,
            Program__c.Season__c,
            Program__c.SortOrder__c,
            Program__c.Monday__c,
            Program__c.Tuesday__c,
            Program__c.Wednesday__c,
            Program__c.Thursday__c,
            Program__c.Friday__c,
            Program__c.Saturday__c,
            Program__c.Sunday__c,
            Program__c.CopiedFrom__c
          }
        )
        .keptWhen(new List<Schema.SObjectField>())
        .stamped(setup, Program__c.Season__c),
      // A week added by a workbook that anything else now uses (a version, a week off) stays.
      f(
          'Week',
          Week__c.SObjectType,
          new List<Schema.SObjectField>{
            Week__c.Name,
            Week__c.Season__c,
            Week__c.StartDate__c,
            Week__c.EndDate__c,
            Week__c.SortOrder__c
          }
        )
        .keptWhen(
          new List<Schema.SObjectField>{
            Schedule__c.Week__c,
            SpecialDate__c.Week__c
          }
        )
        .stamped(setup, Week__c.Season__c),
      f(
          'CampLabel',
          CampLabel__c.SObjectType,
          new List<Schema.SObjectField>{
            CampLabel__c.Camp__c,
            CampLabel__c.ModelTerm__c,
            CampLabel__c.Singular__c,
            CampLabel__c.Plural__c
          }
        )
        .stamped(setup, CampLabel__c.Camp__c),
      // Copy season's new season, last: it goes only once nothing is left in it. One with
      // anything in it the copy didn't make, or that this Undo keeps, stays; so does one copied
      // again since (INGEST-5.10). Its import log is not counted.
      f(
          'Season',
          Season__c.SObjectType,
          new List<Schema.SObjectField>{
            Season__c.Name,
            Season__c.Camp__c,
            Season__c.StartDate__c,
            Season__c.EndDate__c,
            Season__c.Status__c,
            Season__c.ShrinkShortWeek__c,
            Season__c.NumberedDays__c,
            Season__c.CopiedFrom__c
          }
        )
        .keptWhen(
          new List<Schema.SObjectField>{
            Delivery__c.Season__c,
            Season__c.CopiedFrom__c
          }
        )
        .stamped(setup, null)
    };
  }
}
