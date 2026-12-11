/**
 * The program's setup for one week, read once per request and shared by everything Generated
 * Schedule does in it (GeneratedInputs, GeneratedSaves, GeneratedChecks, GeneratedClosures,
 * GeneratedSetupChanges, and BlankWeek for a blank week): the program and week, the time blocks,
 * every group, and this week's exceptions. A save reads it only once it holds its lock. Reading
 * it once keeps a request to a fixed, small number of queries, whatever the size of the week.
 * Runs in user mode.
 */
public with sharing class GeneratedSetup {
  public Program__c program;
  public Week__c week;
  public List<TimeBlock__c> blocks;
  // Every group of the program, those away this week included.
  public List<Group__c> groups;
  public List<WeekException__c> exceptions;
  // The program's fixed and recurring activities by name, read with it (none when the user can't
  // read them, or the program was already read).
  public List<SObject> setTimes = new List<SObject>();
  private CampLabels wordsRead;
  private List<Activity__c> activitiesRead;
  private List<Location__c> locationsRead;
  private List<FixedActivity__c> fixedRead;
  private List<RecurringActivity__c> recurringRead;

  public GeneratedSetup(Id programId, Id weekId) {
    program = SetTimeAccess.canReadNames()
      ? ProgramReads.programWithSetTimes(programId, setTimes)
      : ProgramReads.programOf(programId);
    DayWords.use(program.Season__r);
    // With its special days (ADR 0014 slice 4), in the same query.
    week = ProgramReads.weekWithSpecialDays(weekId, program);
    // With the elective sets at each (repo ADR 0027), for a fresh week, in the same query.
    blocks = ElectiveSetTimes.blocksOf(program.Id);
    groups = ProgramReads.groupsOf(program.Id);
    exceptions = [
      SELECT
        Id,
        Week__c,
        Activity__c,
        Location__c,
        Location__r.Name,
        Group__c,
        Group__r.Name,
        FixedActivity__c,
        RecurringActivity__c
      FROM WeekException__c
      WHERE Week__c = :week.Id
      WITH USER_MODE
      ORDER BY Id
    ];
  }

  /**
   * The same, on what a screen has already read (Manual Build's open): program as
   * ProgramReads.programOf reads it, week with its Name and dates; the caller sets blocks, groups
   * and exceptions. Reads nothing.
   */
  public GeneratedSetup(Program__c program, Week__c week) {
    this.program = program;
    this.week = week;
  }

  /**
   * The same setup, on the season's activities and locations a request has already read as setup
   * reads them (SeasonSetupReader.read): not read again.
   */
  public GeneratedSetup withSeason(SeasonSetupReader.SeasonSetup season) {
    activitiesRead = season.activities;
    locationsRead = season.locations;
    return this;
  }

  /** The season's activities as setup reads them (SeasonSetupReader), read when first needed. */
  public List<Activity__c> activityRecords() {
    if (activitiesRead == null) {
      activitiesRead = SeasonSetupReader.activitiesOf(program.Season__c);
    }
    return activitiesRead;
  }

  /** The season's locations as every screen gets them (SeasonSetupReader), read when first needed. */
  public List<Location__c> locationRecords() {
    if (locationsRead == null) {
      locationsRead = SeasonSetupReader.locationsOf(program.Season__c);
    }
    return locationsRead;
  }

  /**
   * The program's fixed activities, with what placing them needs (ManualSetUpCells.fixedOf), read
   * when first needed. For a user who can read it all (SetTimeAccess).
   */
  public List<FixedActivity__c> fixedActivityRecords() {
    if (fixedRead == null) {
      fixedRead = ManualSetUpCells.fixedOf(program.Id);
    }
    return fixedRead;
  }

  /** The same for its recurring activities (ManualSetUpCells.recurringOf). */
  public List<RecurringActivity__c> recurringActivityRecords() {
    if (recurringRead == null) {
      recurringRead = ManualSetUpCells.recurringOf(program.Id);
    }
    return recurringRead;
  }

  /** The camp's words, read when first needed. */
  public CampLabels labels() {
    if (wordsRead == null) {
      wordsRead = CampLabels.forCamp(program.Season__r.Camp__c);
    }
    return wordsRead;
  }

  /** The groups away this week (a week exception on the group). */
  public Set<Id> away() {
    Set<Id> result = new Set<Id>();
    for (WeekException__c mark : exceptions) {
      if (mark.Group__c != null) {
        result.add(mark.Group__c);
      }
    }
    return result;
  }

  /** The program's groups in order, without those away this week (ProgramReads.groupsAtCamp). */
  public List<Group__c> atCamp() {
    Set<Id> awayIds = away();
    List<Group__c> result = new List<Group__c>();
    for (Group__c grp : groups) {
      if (!awayIds.contains(grp.Id)) {
        result.add(grp);
      }
    }
    return result;
  }

  /** Start a blank week (BlankWeek), on what is already read. */
  public BlankWeek.Week blankWeek() {
    return BlankWeek.build(this);
  }

  /**
   * The same week, on the program's own fixed and recurring activities as Manual Build's open
   * reads them (SetTimePlanReader.planOf), not the whole season's: only this program's run in it,
   * so it is the same week in fewer queries (Update to match setup's preview, SetupMatch). Without
   * access to them, refused in Start a blank week's words.
   */
  public BlankWeek.Week blankWeekOfItsOwn() {
    if (!SetTimeAccess.canRead()) {
      return blankWeek();
    }
    return BlankWeek.build(
      this,
      SetTimePlanReader.planOf(
        this,
        fixedActivityRecords(),
        recurringActivityRecords()
      )
    );
  }

  /**
   * Manual Build's rules for the cells (SlotRules), with the activities placed: on the season's
   * activities when this request has read them already (activityRecords), else read for these.
   */
  public SlotRules rules(Set<Id> activityIds) {
    SlotRules.Setup setup = new SlotRules.Setup();
    setup.seasonId = program.Season__c;
    setup.labels = labels();
    setup.groups = groups;
    setup.blocks = blocks;
    return activitiesRead == null
      ? new SlotRules(setup, activityIds)
      : new SlotRules(setup, activitiesRead);
  }
}
