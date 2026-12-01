/**
 * Reads everything set up in one season, shaped the way the setup screen shows it:
 * the season, its weeks, each program with its time blocks, divisions, groups, and fixed and
 * recurring activities (with who each recurring one covers), and the
 * season's location types, locations, and activities (with who can do each), which weeks
 * and programs have saved schedules, its special days and events (SpecialItems), and its
 * elective sets (ElectiveMenus).
 * Runs in user mode, so the scheduler sees only what they are allowed to see.
 *
 * Its ORDER BY clauses are the screens' order. A person's AI lists the same records in the same
 * order (the Agent classes repeat these clauses, as static SOQL can't share one);
 * AgentListOrderTest checks activities, locations and divisions.
 */
public with sharing class SeasonSetupReader {
  // Outside systems whose last batch Roots offers to undo: more than a camp ever connects.
  private static final Integer MAX_SOURCES = 20;
  /**
   * The season for the setup screen; refused when it is gone or out of reach, in the words of the
   * camp the screen is showing (the season's own camp cannot be read when it is out of reach).
   */
  public static SeasonSetup readForScreen(Id seasonId, Id campId) {
    SeasonSetup setup = read(seasonId);
    // A season from another camp is not this screen's, whatever the person may see.
    if (setup == null || (campId != null && setup.season.Camp__c != campId)) {
      CampLabels labels = campId == null
        ? CampLabels.modelTermsOnly()
        : CampLabels.forCamp(campId);
      throw new ShoreshException(
        AgentRefusal.withFix(
          'That ' + labels.singularInSentence('Season') + ' wasn\'t found.',
          'Reload the page.'
        )
      );
    }
    // What a list or worksheet import reviewed against, handed back with its save (CORE-6.29).
    setup.seen = AgentImportStamp.of(seasonId, setup.season.Camp__c);
    return setup;
  }

  public static SeasonSetup read(Id seasonId) {
    List<Season__c> seasons = [
      SELECT
        Id,
        Name,
        Camp__c,
        StartDate__c,
        EndDate__c,
        Status__c,
        ShrinkShortWeek__c,
        NumberedDays__c,
        CopiedFrom__c,
        CopiedFrom__r.Name
      FROM Season__c
      WHERE Id = :seasonId
      WITH USER_MODE
    ];
    if (seasons.isEmpty()) {
      return null;
    }
    SeasonSetup result = new SeasonSetup();
    result.season = seasons[0];
    // Its camp's time zone, so every time a screen says is on the camp's clock (CORE-6.11): read
    // in system mode (CampClock) and handed on with the season, as its camp.
    result.season.Camp__r = new Camp__c(
      Id = seasons[0].Camp__c,
      TimeZone__c = CampClock.zoneOfSeason(seasonId)
    );
    result.weeks = [
      SELECT Id, Name, StartDate__c, EndDate__c, SortOrder__c
      FROM Week__c
      WHERE Season__c = :seasonId
      WITH USER_MODE
      ORDER BY StartDate__c, SortOrder__c, Id
    ];
    result.programs = readPrograms(seasonId);
    result.locationTypes = [
      SELECT Id, Name, SortOrder__c
      FROM LocationType__c
      WHERE Season__c = :seasonId
      WITH USER_MODE
      ORDER BY SortOrder__c NULLS LAST, Name, Id
    ];
    result.locations = locationsOf(seasonId);
    result.staff = staffOf(seasonId);
    result.activities = activitiesOf(seasonId);
    result.weekExceptions = [
      SELECT
        Id,
        Week__c,
        Group__c,
        Activity__c,
        Location__c,
        FixedActivity__c,
        RecurringActivity__c
      FROM WeekException__c
      WHERE Week__r.Season__c = :seasonId
      WITH USER_MODE
    ];
    // Only what Delete season counts: the season's saved schedules (a setup record's own delete
    // asks SetupDelete).
    result.schedules = [
      SELECT Id, Program__c, Week__c, Status__c, Origin__c
      FROM Schedule__c
      WHERE Program__r.Season__c = :seasonId
      WITH USER_MODE
    ];
    // The director's most recent import, for Roots' Undo last import; none once it is undone
    // (Greg, 2026-10-17: Undo goes back one import only, and comes back with the next import).
    // Each outside system's last batch has its own Undo, by the same rule (API-2.6).
    result.lastImport = lastStanding(seasonId, null);
    result.lastFromOutside = new List<Import__c>();
    for (AggregateResult source : [
      SELECT Source__c sent
      FROM Import__c
      WHERE Season__c = :seasonId AND Source__c != NULL
      WITH USER_MODE
      GROUP BY Source__c
      ORDER BY Source__c
      LIMIT :MAX_SOURCES
    ]) {
      Import__c last = lastStanding(seasonId, (String) source.get('sent'));
      if (last != null) {
        result.lastFromOutside.add(last);
      }
    }
    // Each send to a saved destination that failed last time, in its own sentence (API-6.3).
    result.failedSends = SendLog.failedLast(seasonId);
    // The Special events screen's items, plans in brief and days (ADR 0014 choice 11).
    result.special = SpecialItems.forSeason(seasonId);
    // The Electives screen's sets, offerings and linked choices (repo ADR 0018, slice E4).
    result.electives = ElectiveMenus.forSeason(seasonId);
    result.labels = CampLabels.forCamp(result.season.Camp__c).all();
    // What an import guessed and no one has looked at or changed since (ADR 0006 §21).
    result.guesses = SetupGuesses.forSetup(result);
    return result;
  }

  /** The season's last import from one source (null: the director's own), unless it is undone. */
  private static Import__c lastStanding(Id seasonId, String source) {
    List<Import__c> imports = [
      SELECT Id, Files__c, CreatedDate, UndoneAt__c, Open__c, Source__c
      FROM Import__c
      WHERE Season__c = :seasonId AND Source__c = :source
      WITH USER_MODE
      ORDER BY CreatedDate DESC, Name DESC
      LIMIT 1
    ];
    return imports.isEmpty() || imports[0].UndoneAt__c != null
      ? null
      : imports[0];
  }

  /** Each program with its time blocks, divisions, groups, fixed and recurring activities. */
  public static List<ProgramSetup> readPrograms(Id seasonId) {
    Map<Id, ProgramSetup> programs = new Map<Id, ProgramSetup>();
    for (Program__c program : [
      SELECT
        Id,
        Name,
        Monday__c,
        Tuesday__c,
        Wednesday__c,
        Thursday__c,
        Friday__c,
        Saturday__c,
        Sunday__c,
        SortOrder__c
      FROM Program__c
      WHERE Season__c = :seasonId
      WITH USER_MODE
      ORDER BY SortOrder__c NULLS LAST, Name, Id
    ]) {
      programs.put(program.Id, new ProgramSetup(program));
    }
    for (TimeBlock__c block : [
      SELECT
        Id,
        Name,
        Program__c,
        StartTime__c,
        EndTime__c,
        PartOfDay__c,
        SortOrder__c
      FROM TimeBlock__c
      WHERE Program__c IN :programs.keySet()
      WITH USER_MODE
      ORDER BY StartTime__c, SortOrder__c, Id
    ]) {
      programs.get(block.Program__c).timeBlocks.add(block);
    }
    Map<Id, DivisionSetup> divisions = new Map<Id, DivisionSetup>();
    for (Division__c division : [
      SELECT Id, Name, Program__c, SortOrder__c, NoDivision__c, FormerNames__c
      FROM Division__c
      WHERE Program__c IN :programs.keySet()
      WITH USER_MODE
      ORDER BY SortOrder__c NULLS LAST, Name, Id
    ]) {
      DivisionSetup setup = new DivisionSetup(division);
      divisions.put(division.Id, setup);
      programs.get(division.Program__c).divisions.add(setup);
    }
    for (Group__c grp : [
      SELECT
        Id,
        Name,
        Division__c,
        Availability__c,
        SortOrder__c,
        FormerNames__c,
        CreatedDate
      FROM Group__c
      WHERE Division__c IN :divisions.keySet()
      WITH USER_MODE
      ORDER BY SortOrder__c NULLS LAST, Name, Id
    ]) {
      divisions.get(grp.Division__c).groups.add(grp);
    }
    readSetTimeItems(programs);
    return programs.values();
  }

  private static void readSetTimeItems(Map<Id, ProgramSetup> programs) {
    for (FixedActivity__c item : [
      SELECT
        Id,
        Name,
        Program__c,
        TimeBlock__c,
        Length__c,
        EarlyDay__c,
        EarlyBlocks__c,
        Location__c,
        LastTimeBlock__c,
        SortOrder__c
      FROM FixedActivity__c
      WHERE Program__c IN :programs.keySet()
      WITH USER_MODE
      ORDER BY SortOrder__c NULLS LAST, Name, Id
    ]) {
      programs.get(item.Program__c).fixedActivities.add(item);
    }
    for (RecurringActivity__c item : [
      SELECT
        Id,
        Name,
        Program__c,
        TimeBlock__c,
        Length__c,
        Location__c,
        LastTimeBlock__c,
        Monday__c,
        Tuesday__c,
        Wednesday__c,
        Thursday__c,
        Friday__c,
        Saturday__c,
        Sunday__c,
        SortOrder__c,
        (SELECT Id, Division__c, Group__c FROM Coverages__r)
      FROM RecurringActivity__c
      WHERE Program__c IN :programs.keySet()
      WITH USER_MODE
      ORDER BY SortOrder__c NULLS LAST, Name, Id
    ]) {
      programs.get(item.Program__c).recurringActivities.add(item);
    }
  }

  /** The season's locations, as every screen gets them (Manual Build's checks read them too). */
  public static List<Location__c> locationsOf(Id seasonId) {
    return [
      SELECT
        Id,
        Name,
        GroupsThatFit__c,
        LocationType__c,
        Area__c,
        Notes__c,
        SortOrder__c,
        CreatedDate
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

  /** The season's staff (ADR 0031 piece B), in the Staff list's order. */
  public static List<StaffMember__c> staffOf(Id seasonId) {
    return [
      SELECT Id, Name, Notes__c, SortOrder__c, SourceSystem__c, OutsideId__c
      FROM StaffMember__c
      WHERE Season__c = :seasonId
      WITH USER_MODE
      ORDER BY SortOrder__c NULLS LAST, Name, Id
    ];
  }

  /**
   * The season's activities, with who can do each, when each can't run (its off times, ADR
   * 0031 A2) and who leads each (piece B), as every screen gets them. Manual Build's
   * draft carries them too, and "Add <name>" sends back the one it added, so its checks read the
   * same records as the setup screen, as fresh as the draft. Generated Schedule's engine reads
   * these same records (GeneratedInputs, through GeneratedSetup), so this is the one list of an
   * activity's fields and children: a field or child added here reaches every screen and the
   * engine (GeneratedInputsTest).
   */
  public static List<Activity__c> activitiesOf(Id seasonId) {
    return [
      SELECT
        Id,
        Name,
        Location__c,
        Length__c,
        TimesPerWeekMin__c,
        TimesPerWeekMax__c,
        NoWeeklyMax__c,
        Priority__c,
        Outdoor__c,
        RainPlan__c,
        GroupsAtOnce__c,
        NoGroupLimit__c,
        SameDivisionOnly__c,
        EarlyWeekCount__c,
        EarlyWeekByDay__c,
        Notes__c,
        SortOrder__c,
        FormerNames__c,
        CreatedDate,
        // With its activity, so Generated Schedule's engine reads the rows as one list
        // (GeneratedInputs) without querying them again.
        (SELECT Id, Activity__c, Division__c, Group__c FROM Eligibilities__r),
        (
          SELECT Id, TimeBlock__c, Day__c
          FROM OffTimes__r
          WHERE TimeBlock__c != NULL
          ORDER BY TimeBlock__c, Day__c
        ),
        (
          SELECT Id, StaffMember__c, StaffMember__r.Name
          FROM Leaders__r
          WHERE StaffMember__c != NULL
          ORDER BY StaffMember__r.SortOrder__c NULLS LAST, StaffMember__r.Name
        )
      FROM Activity__c
      WHERE Season__c = :seasonId
      WITH USER_MODE
      ORDER BY SortOrder__c NULLS LAST, Name, Id
    ];
  }

  public class SeasonSetup {
    @AuraEnabled
    public Season__c season;
    /**
     * The setup's stamp as read (AgentImportStamp), for the screen only: a list or worksheet
     * import sends it back with its save, which is refused if the setup changed since (CORE-6.29).
     */
    @AuraEnabled
    public String seen;
    @AuraEnabled
    public List<Week__c> weeks;
    @AuraEnabled
    public List<WeekException__c> weekExceptions;
    @AuraEnabled
    public List<ProgramSetup> programs;
    @AuraEnabled
    public List<LocationType__c> locationTypes;
    @AuraEnabled
    public List<Location__c> locations;
    @AuraEnabled
    public List<StaffMember__c> staff;
    @AuraEnabled
    public List<Activity__c> activities;
    @AuraEnabled
    public List<Schedule__c> schedules;
    @AuraEnabled
    public List<CampLabels.TermLabel> labels;
    @AuraEnabled
    public Import__c lastImport;
    /** Each outside system's last batch that stands, by source (API-2.6). */
    @AuraEnabled
    public List<Import__c> lastFromOutside;
    /** The last send of each thing to each destination, where it failed (API-6.3). */
    @AuraEnabled
    public List<String> failedSends;
    @AuraEnabled
    public List<SetupGuesses.Guess> guesses;
    @AuraEnabled
    public SpecialItems.Setup special;
    @AuraEnabled
    public ElectiveMenus.Setup electives;
  }

  public class ProgramSetup {
    @AuraEnabled
    public Program__c program;
    @AuraEnabled
    public List<TimeBlock__c> timeBlocks = new List<TimeBlock__c>();
    @AuraEnabled
    public List<DivisionSetup> divisions = new List<DivisionSetup>();
    @AuraEnabled
    public List<FixedActivity__c> fixedActivities = new List<FixedActivity__c>();
    @AuraEnabled
    public List<RecurringActivity__c> recurringActivities = new List<RecurringActivity__c>();

    public ProgramSetup(Program__c program) {
      this.program = program;
    }
  }

  public class DivisionSetup {
    @AuraEnabled
    public Division__c division;
    @AuraEnabled
    public List<Group__c> groups = new List<Group__c>();

    public DivisionSetup(Division__c division) {
      this.division = division;
    }
  }
}
