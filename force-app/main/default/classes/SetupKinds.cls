/**
 * One description per kind of record the setup screens save (Camp Setup's tables, the season
 * form, the Electives list): its object, the record it is made under, the field its table orders
 * it by, the fields an AI sets by plain name (API-1.49, API-1.50) and what its table needs before
 * Add. What the screens may save (ScreenSaves), what an AI may set (AgentSetupFields), a new row
 * (AgentSetupNewRow, AgentAddSetup) and the kinds an AI names (AgentSetupRecords) are all read from
 * here. The screens can't share Apex, so staticresources/SetupKinds.json holds the same
 * description, checked here by SetupKindsTest and in the browser by c/setupKinds's tests.
 *
 * Kept apart from ImportKind on purpose: an import's kinds are its own list (ImportKind).
 */
public with sharing class SetupKinds {
  private static final Map<String, Kind> BY_TERM = new Map<String, Kind>();
  private static final Map<Schema.SObjectType, Kind> BY_TYPE = new Map<Schema.SObjectType, Kind>();
  /** A fixed activity's early day, read as a day of the week or of a numbered season. */
  public static final String EARLY_DAY = 'early_day';
  /** The days of the week as a program's fields are named, Monday first. */
  private static final List<String> DAYS = new List<String>{
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
    'sunday'
  };

  // In the screens' order.
  private static final List<Kind> ALL = new List<Kind>{
    new Kind('Camp', Camp__c.SObjectType, null),
    new Kind('Season', Season__c.SObjectType, Season__c.Camp__c)
      // The season form's own (change_season, archive_season, bring_back_season).
      .savedElsewhere(
        new List<Schema.SObjectField>{
          Season__c.StartDate__c,
          Season__c.EndDate__c,
          Season__c.Status__c,
          Season__c.ShrinkShortWeek__c,
          Season__c.NumberedDays__c
        }
      ),
    new Kind('Week', Week__c.SObjectType, Week__c.Season__c)
      .ordered(Week__c.SortOrder__c)
      .seasonWide()
      .field('start_date', Week__c.StartDate__c)
      .field('end_date', Week__c.EndDate__c)
      .requires(new List<String>{ 'start_date', 'end_date' }),
    new Kind('Program', Program__c.SObjectType, Program__c.Season__c)
      .ordered(Program__c.SortOrder__c)
      .seasonWide()
      .days(
        new List<Schema.SObjectField>{
          Program__c.Monday__c,
          Program__c.Tuesday__c,
          Program__c.Wednesday__c,
          Program__c.Thursday__c,
          Program__c.Friday__c,
          Program__c.Saturday__c,
          Program__c.Sunday__c
        }
      ),
    new Kind('Division', Division__c.SObjectType, Division__c.Program__c)
      .ordered(Division__c.SortOrder__c)
      .inAProgram(),
    // A group may also move to another division of its own program (GroupMoves refuses others).
    new Kind('Group', Group__c.SObjectType, Group__c.Division__c)
      .ordered(Group__c.SortOrder__c)
      .inAProgram()
      .field('division', Group__c.Division__c)
      .field('availability', Group__c.Availability__c)
      .requires(new List<String>{ 'division' }),
    new Kind('TimeBlock', TimeBlock__c.SObjectType, TimeBlock__c.Program__c)
      .ordered(TimeBlock__c.SortOrder__c)
      .inAProgram()
      .field('start_time', TimeBlock__c.StartTime__c)
      .field('end_time', TimeBlock__c.EndTime__c)
      .field('part_of_day', TimeBlock__c.PartOfDay__c)
      .requires(new List<String>{ 'start_time', 'end_time' }),
    new Kind(
        'LocationType',
        LocationType__c.SObjectType,
        LocationType__c.Season__c
      )
      .ordered(LocationType__c.SortOrder__c)
      .seasonWide(),
    new Kind('Location', Location__c.SObjectType, Location__c.Season__c)
      .ordered(Location__c.SortOrder__c)
      .seasonWide()
      .field('location_type', Location__c.LocationType__c)
      .field('groups_that_fit', Location__c.GroupsThatFit__c)
      // Areas of camp (ADR 0031 piece C): plain text, blank for none.
      .field('area', Location__c.Area__c)
      .field('notes', Location__c.Notes__c),
    // Staff (ADR 0031 piece B): who leads what is set on each activity (who_leads_it).
    new Kind(
        'StaffMember',
        StaffMember__c.SObjectType,
        StaffMember__c.Season__c
      )
      .ordered(StaffMember__c.SortOrder__c)
      .seasonWide()
      .field('notes', StaffMember__c.Notes__c),
    // The activity's "more rules" are saved by ActivityDetails, not here.
    new Kind('Activity', Activity__c.SObjectType, Activity__c.Season__c)
      .ordered(Activity__c.SortOrder__c)
      .seasonWide()
      .field('location', Activity__c.Location__c)
      .field('length', Activity__c.Length__c)
      .field('times_per_week_min', Activity__c.TimesPerWeekMin__c)
      .field('times_per_week_max', Activity__c.TimesPerWeekMax__c)
      .field('no_weekly_max', Activity__c.NoWeeklyMax__c)
      .field('priority', Activity__c.Priority__c)
      .field('outdoor', Activity__c.Outdoor__c)
      .field('rain_plan', Activity__c.RainPlan__c)
      .field('groups_at_once', Activity__c.GroupsAtOnce__c)
      .field('no_group_limit', Activity__c.NoGroupLimit__c),
    new Kind(
        'FixedActivity',
        FixedActivity__c.SObjectType,
        FixedActivity__c.Program__c
      )
      .ordered(FixedActivity__c.SortOrder__c)
      .inAProgram()
      .field('time_block', FixedActivity__c.TimeBlock__c)
      .field('last_time_block', FixedActivity__c.LastTimeBlock__c)
      .field('length', FixedActivity__c.Length__c)
      .field(EARLY_DAY, FixedActivity__c.EarlyDay__c)
      .field('early_blocks', FixedActivity__c.EarlyBlocks__c)
      .field('location', FixedActivity__c.Location__c)
      .requires(new List<String>{ 'time_block' }),
    new Kind(
        'RecurringActivity',
        RecurringActivity__c.SObjectType,
        RecurringActivity__c.Program__c
      )
      .ordered(RecurringActivity__c.SortOrder__c)
      .inAProgram()
      .field('time_block', RecurringActivity__c.TimeBlock__c)
      .field('last_time_block', RecurringActivity__c.LastTimeBlock__c)
      .field('length', RecurringActivity__c.Length__c)
      .field('location', RecurringActivity__c.Location__c)
      .days(
        new List<Schema.SObjectField>{
          RecurringActivity__c.Monday__c,
          RecurringActivity__c.Tuesday__c,
          RecurringActivity__c.Wednesday__c,
          RecurringActivity__c.Thursday__c,
          RecurringActivity__c.Friday__c,
          RecurringActivity__c.Saturday__c,
          RecurringActivity__c.Sunday__c
        }
      )
      .requires(new List<String>{ 'time_block' }),
    // The Special events screen (ADR 0014 choice 11); their plans are saved by SpecialPlans.
    new Kind('SpecialDay', SpecialDay__c.SObjectType, SpecialDay__c.Season__c)
      .ordered(SpecialDay__c.SortOrder__c)
      .seasonWide()
      .field('notes', SpecialDay__c.Notes__c),
    new Kind(
        'SpecialEvent',
        SpecialEvent__c.SObjectType,
        SpecialEvent__c.Season__c
      )
      .ordered(SpecialEvent__c.SortOrder__c)
      .seasonWide()
      .field('location', SpecialEvent__c.Location__c)
      .field('notes', SpecialEvent__c.Notes__c),
    // The Electives screen (repo ADR 0018, slice E4). Its time (repo ADR 0027): a time block, its
    // last block (ELECT-7.5) and its days; who it is for (ELECT-7.4) comes with the row's extras
    // (SetTimeWho). No AI tool sets its time yet.
    new Kind(
        'ElectiveSet',
        ElectiveSet__c.SObjectType,
        ElectiveSet__c.Season__c
      )
      .seasonWide()
      .savedElsewhere(
        new List<Schema.SObjectField>{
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
      ),
    // Reached only by change_elective, which finds its row by set and activity (API-1.136);
    // Looks right (elective_looks_right) clears Proposed.
    new Kind('Offering', Offering__c.SObjectType, Offering__c.ElectiveSet__c)
      .unnamed()
      .field('seats', Offering__c.Seats__c)
      .field('no_seat_limit', Offering__c.NoSeatLimit__c)
      .field('minimum_to_run', Offering__c.MinimumToRun__c)
      .savedElsewhere(
        new List<Schema.SObjectField>{
          Offering__c.Activity__c,
          Offering__c.Proposed__c
        }
      )
  };

  static {
    for (Kind each : ALL) {
      BY_TERM.put(each.term, each);
      BY_TYPE.put(each.type, each);
    }
  }

  /** Every kind, in the screens' order (a copy: the description itself can't be changed). */
  public static List<Kind> all() {
    return ALL.clone();
  }

  /** The kind of that model term; null for one the screens don't save. */
  public static Kind of(String term) {
    return BY_TERM.get(term);
  }

  /** The kind of that object; null for one the screens don't save. */
  public static Kind of(Schema.SObjectType type) {
    return BY_TYPE.get(type);
  }

  /** The kinds an AI's setup tools find by kind and name, in the screens' order. */
  public static List<String> foundByName() {
    List<String> terms = new List<String>();
    for (Kind each : ALL) {
      if (each.foundByName) {
        terms.add(each.term);
      }
    }
    return terms;
  }

  /** The days of the week as a program's fields are named, Monday first. */
  public static List<String> weekdays() {
    return DAYS.clone();
  }

  /**
   * One kind of record, as the screens save it. Read only: what ScreenSaves allows comes from
   * here, so nothing outside can change it (its lists are handed out as copies).
   */
  public class Kind {
    /** The model term, as the camp's words name it ('TimeBlock'). */
    public String term { get; private set; }
    public Schema.SObjectType type { get; private set; }
    /** The record it is made under: set on a new row, never changed after (null for a camp). */
    public Schema.SObjectField parent { get; private set; }
    /** The field its table orders it by, set on a new row (null for a kind with none). */
    public Schema.SObjectField order { get; private set; }
    /** Whether its name is saved with it (an offering's is not: it is its activity's). */
    public Boolean named { get; private set; }
    /** Whether an AI's setup tools find it by kind and name (rename, change, add, delete). */
    public Boolean foundByName { get; private set; }
    /** Whether it sits in a program (add_to_setup asks which). */
    public Boolean inProgram { get; private set; }
    /** What an AI sets, by plain name, in the screen's order. */
    public Map<String, Schema.SObjectField> fields {
      get {
        return fieldsByName.clone();
      }
    }
    /** What its table needs before Add, by plain name. */
    public List<String> required {
      get {
        return requiredNames.clone();
      }
    }
    /** What the screen saves that change_in_setup doesn't (an AI sets it another way, or none yet). */
    public Set<Schema.SObjectField> elsewhere {
      get {
        return elsewhereFields.clone();
      }
    }
    private Map<String, Schema.SObjectField> fieldsByName = new Map<String, Schema.SObjectField>();
    private List<String> requiredNames = new List<String>();
    private Set<Schema.SObjectField> elsewhereFields = new Set<Schema.SObjectField>();
    private Set<Schema.SObjectField> savedFields;

    private Kind(
      String term,
      Schema.SObjectType type,
      Schema.SObjectField parent
    ) {
      this.term = term;
      this.type = type;
      this.parent = parent;
      named = true;
      foundByName = false;
      inProgram = false;
    }

    /** Ordered in its table by that field. */
    private Kind ordered(Schema.SObjectField field) {
      order = field;
      return this;
    }

    private Kind field(String name, Schema.SObjectField field) {
      fieldsByName.put(name, field);
      return this;
    }

    private Kind days(List<Schema.SObjectField> mondayFirst) {
      for (Integer i = 0; i < DAYS.size(); i++) {
        fieldsByName.put(DAYS[i], mondayFirst[i]);
      }
      return this;
    }

    private Kind requires(List<String> names) {
      requiredNames.addAll(names);
      return this;
    }

    private Kind savedElsewhere(List<Schema.SObjectField> saved) {
      elsewhereFields.addAll(saved);
      return this;
    }

    /** Found by name in the season. */
    private Kind seasonWide() {
      foundByName = true;
      return this;
    }

    /** Found by name in the season, sitting in a program. */
    private Kind inAProgram() {
      foundByName = true;
      inProgram = true;
      return this;
    }

    private Kind unnamed() {
      named = false;
      return this;
    }

    /**
     * Every field the screens may save on it (its Id aside; its parent only on a new row). Worked
     * out once per kind and request; a copy is handed out.
     */
    public Set<Schema.SObjectField> saved() {
      if (savedFields == null) {
        savedFields = new Set<Schema.SObjectField>();
        if (named) {
          savedFields.add(PackageSchema.field(type, 'Name'));
        }
        if (order != null) {
          savedFields.add(order);
        }
        savedFields.addAll(fieldsByName.values());
        savedFields.addAll(elsewhereFields);
      }
      return savedFields.clone();
    }
  }
}
