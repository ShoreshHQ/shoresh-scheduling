/**
 * What the Manual Build screen needs besides the draft itself: the season's activities to place
 * (with the groups each is not set up for), and the slots where a group is not at camp (a
 * morning-only or afternoon-only group), other programs' use of places and activities that
 * week, and the week's published schedule. Worked out from today's setup. Runs in user mode.
 */
public with sharing class ManualBuildViews {
  // One answer the screen reads in one call: each field is a separate thing the week's screen
  // shows or checks, so it is kept whole rather than split to stay under PMD's field count.
  @SuppressWarnings('PMD.TooManyFields')
  public class DraftView {
    @AuraEnabled
    public ScheduleViews.ScheduleView schedule;
    @AuraEnabled
    public List<ActivityOption> activities = new List<ActivityOption>();
    @AuraEnabled
    public List<AwaySlots> away = new List<AwaySlots>();
    // The season's activity and location records, as the setup screen reads them
    // (SeasonSetupReader), read with the week so the screen's checks are as fresh as it is.
    @AuraEnabled
    public List<Activity__c> activityRecords = new List<Activity__c>();
    @AuraEnabled
    public List<Location__c> locationRecords = new List<Location__c>();
    // The program's groups (with their divisions) and where its fixed and recurring activities
    // take place, read with the week too, for the checks that compare divisions and places.
    @AuraEnabled
    public List<Group__c> groupRecords = new List<Group__c>();
    @AuraEnabled
    public List<FixedActivity__c> fixedActivityRecords = new List<FixedActivity__c>();
    @AuraEnabled
    public List<RecurringActivity__c> recurringActivityRecords = new List<RecurringActivity__c>();
    // Other programs' groups at the season's places and activities this week, for the checks
    // (OtherProgramUse; the same as Generated Schedule's engine counts).
    @AuraEnabled
    public List<OtherProgramUse.Entry> otherPrograms = new List<OtherProgramUse.Entry>();
    // The activities and places closed this week: a rainy day never switches a cell to one
    // (CLOSE-4.2, CLOSE-4.9).
    @AuraEnabled
    public List<Id> closed = new List<Id>();
    // Only just after Start a blank week: fixed or recurring activities whose slot was taken
    // ("Rest · Bunk 3 · Monday").
    @AuraEnabled
    public List<String> notPlaced = new List<String>();
    // Only just after Start from another week: what the other week had that couldn't go
    // ("Swim · Bunk 3 · Monday: not at camp then").
    @AuraEnabled
    public List<String> leftOut = new List<String>();
    // Only just after Start from another week: someone else had started the week first, so
    // theirs is shown and nothing was copied.
    @AuraEnabled
    public Boolean startedBySomeoneElse = false;
    // Only from a refused Restore: someone saved a day since the screen read the week, so
    // nothing changed (the rest of this view is empty).
    @AuraEnabled
    public Boolean changedSince = false;
    // The week's published schedule (when, by whom, and whether the draft has changed since),
    // or null when the week has not been published.
    @AuraEnabled
    public SchedulePublish.PublishState published;
    // The week's days a special day replaces (WeekSpecials, ADR 0014 slice 4).
    @AuraEnabled
    public WeekSpecials.Specials specials = new WeekSpecials.Specials();
    // Where setup puts each fixed and recurring activity this week (ManualSetUpCells).
    @AuraEnabled
    public List<ManualSetUpCells.Cell> setUpCells = new List<ManualSetUpCells.Cell>();
  }

  public class ActivityOption {
    @AuraEnabled
    public Id id;
    @AuraEnabled
    public String name;
    // How many time blocks one session runs.
    @AuraEnabled
    public Integer length;
    // Times a week each group should have it: at least minPerWeek (0 when not set), at most
    // maxPerWeek (null when it has no weekly limit).
    @AuraEnabled
    public Integer minPerWeek;
    @AuraEnabled
    public Integer maxPerWeek;
    // Groups it is not set up for (its "who can do it" leaves them out).
    @AuraEnabled
    public List<Id> notFor = new List<Id>();
    // Only from "Add <name>": its setup record (SeasonSetupReader.activitiesOf), so the screen's
    // checks know it at once, before the draft is read again.
    @AuraEnabled
    public Activity__c record;
    // Only from "Add <name>": true when this add made it (no activity had the name), so its Undo
    // may take it off again (LOCK-5.5); false when it found the season's own.
    @AuraEnabled
    public Boolean created = false;
  }

  /**
   * A schedule a week can start from: another week's Manual Build, a week's published schedule,
   * or a version (a published schedule replaced since is one).
   */
  public class WeekSource {
    @AuraEnabled
    public Id id;
    // The week's name ("Week 2").
    @AuraEnabled
    public String weekName;
    // The schedule's name: "Manual Build", or the version's.
    @AuraEnabled
    public String name;
    @AuraEnabled
    public Boolean isVersion;
    // The week's published schedule now (not one replaced since).
    @AuraEnabled
    public Boolean isPublished;
    @AuraEnabled
    public Datetime savedAt;
    // Still named by when it was published ("Published Oct 18, 2:40 PM"): PublishedRows.
    @AuraEnabled
    public Boolean namedByPublish;
  }

  /**
   * The program's other weeks' Manual Build drafts, each week's published schedule and all its
   * versions (the published schedules replaced since among them), by week, newest first.
   */
  public static List<WeekSource> weekSources(Id programId, Id weekId) {
    return weekSources(programId, weekId, ManualDrafts.MANUAL);
  }

  /**
   * The same list for a screen (origin: Manual or Generated): the other weeks' drafts of that
   * screen, each week's published schedule and every version. Generated Schedule's Copy from
   * another week (WEEK-6.20) lists none of this week's own: bringing one of those back is Restore.
   */
  public static List<WeekSource> weekSources(
    Id programId,
    Id weekId,
    String origin
  ) {
    Boolean otherWeeksOnly = origin != ManualDrafts.MANUAL;
    List<WeekSource> result = new List<WeekSource>();
    for (Schedule__c schedule : [
      SELECT
        Id,
        Name,
        Status__c,
        Origin__c,
        Week__c,
        Week__r.Name,
        PublishedAt__c,
        CreatedDate
      FROM Schedule__c
      WHERE
        Program__c = :programId
        AND (Status__c = 'Version'
        OR Status__c = :SchedulePublish.PUBLISHED
        OR (Status__c = 'Draft'
        AND Origin__c = :origin
        AND Week__c != :weekId))
      WITH USER_MODE
      ORDER BY Week__r.StartDate__c, Status__c, CreatedDate DESC, Id
      LIMIT 1000
    ]) {
      if (otherWeeksOnly && schedule.Week__c == weekId) {
        continue;
      }
      WeekSource source = new WeekSource();
      source.id = schedule.Id;
      source.weekName = schedule.Week__r.Name;
      source.name = schedule.Name;
      source.isVersion = schedule.Status__c == 'Version';
      source.isPublished = schedule.Status__c == SchedulePublish.PUBLISHED;
      source.savedAt = schedule.CreatedDate;
      source.namedByPublish = PublishedRows.namedByPublish(schedule, programId);
      result.add(source);
    }
    return result;
  }

  /** A group and the time blocks it is not at camp for. */
  public class AwaySlots {
    @AuraEnabled
    public Id groupId;
    @AuraEnabled
    public List<Id> blockIds = new List<Id>();
  }

  /** What a draft's view is built from: read once per request. */
  private class Read {
    private Id scheduleId;
    // As ProgramReads.programOf reads it (its days too, for where setup puts its set times).
    private Program__c program;
    // Id, Name, StartDate__c and EndDate__c.
    private Week__c week;
    private List<Group__c> groups;
    private List<TimeBlock__c> blocks;
    private List<WeekException__c> exceptions;
    private List<Activity__c> activities;
    // The week was read with its special days (GeneratedSetup): none to read again.
    private Boolean weekHasSpecialDays = false;
    // The setup a start has read, or null when the draft is opened on its own.
    private GeneratedSetup setup;
  }

  /** The draft opened for Manual Build. */
  public static DraftView open(Id scheduleId) {
    Schedule__c schedule = draftOf(scheduleId);
    Read read = new Read();
    read.scheduleId = scheduleId;
    read.program = schedule.Program__r;
    read.week = new Week__c(
      Id = schedule.Week__c,
      Name = schedule.Week__r.Name,
      StartDate__c = schedule.Week__r.StartDate__c,
      EndDate__c = schedule.Week__r.EndDate__c
    );
    read.groups = ProgramReads.groupsOf(schedule.Program__c);
    read.blocks = ProgramReads.blocksOf(schedule.Program__c);
    read.exceptions = OtherProgramUse.exceptionsOf(schedule.Week__c);
    read.activities = SeasonSetupReader.activitiesOf(
      schedule.Program__r.Season__c
    );
    return viewOf(read);
  }

  /**
   * The same, for the draft of the program and week the setup was read for (a start just made
   * or found it): nothing the setup has read is read again.
   */
  public static DraftView openWith(Id scheduleId, GeneratedSetup setup) {
    Read read = new Read();
    read.scheduleId = scheduleId;
    read.program = setup.program;
    read.week = setup.week;
    read.groups = setup.groups;
    read.blocks = setup.blocks;
    read.exceptions = setup.exceptions;
    read.activities = setup.activityRecords();
    read.weekHasSpecialDays = true;
    read.setup = setup;
    return viewOf(read);
  }

  private static Schedule__c draftOf(Id scheduleId) {
    List<Schedule__c> found = [
      SELECT
        Program__c,
        Program__r.Id,
        Program__r.Name,
        Program__r.Season__c,
        Program__r.Season__r.Id,
        Program__r.Season__r.Camp__c,
        Program__r.Season__r.NumberedDays__c,
        Program__r.Monday__c,
        Program__r.Tuesday__c,
        Program__r.Wednesday__c,
        Program__r.Thursday__c,
        Program__r.Friday__c,
        Program__r.Saturday__c,
        Program__r.Sunday__c,
        Week__c,
        Week__r.Name,
        Week__r.StartDate__c,
        Week__r.EndDate__c
      FROM Schedule__c
      WHERE Id = :scheduleId
      WITH USER_MODE
    ];
    if (found.isEmpty()) {
      throw new ShoreshException(ScreenErrorWords.SCHEDULE_NOT_FOUND);
    }
    return found[0];
  }

  private static DraftView viewOf(Read read) {
    DraftView view = new DraftView();
    view.schedule = ScheduleViews.open(read.scheduleId);
    view.activities = options(read.program.Season__c, read.groups);
    view.activityRecords = read.activities;
    view.locationRecords = read.setup == null
      ? SeasonSetupReader.locationsOf(read.program.Season__c)
      : read.setup.locationRecords();
    view.groupRecords = read.groups;
    readSetTimes(view, read);
    ManualBuildNamesNow names = namesNow(view, read);
    if (view.schedule != null) {
      names.applyTo(view.schedule);
    }
    view.away = away(read.groups, read.blocks);
    view.specials = read.weekHasSpecialDays
      ? WeekSpecials.ofWeek(read.week, read.groups)
      : WeekSpecials.read(read.week, read.groups);
    view.otherPrograms = new OtherProgramUse(read.week, read.exceptions)
      .read(read.program, read.activities);
    for (WeekException__c mark : read.exceptions) {
      for (Id closedId : new List<Id>{ mark.Activity__c, mark.Location__c }) {
        if (closedId != null) {
          view.closed.add(closedId);
        }
      }
    }
    // Beside the days as Publish would put them out (SchedulePublish), so a rename since the
    // week was published shows as a change to publish.
    view.published = SchedulePublish.stateOf(
      new Schedule__c(
        Id = read.scheduleId,
        Program__c = read.program.Id,
        Week__c = read.week.Id,
        // Read with its special days, when it has any, so they aren't read again.
        Week__r = read.weekHasSpecialDays ? read.week : null
      ),
      names
    );
    return view;
  }

  /**
   * The program's fixed and recurring activities, and where setup puts them this week
   * (ManualSetUpCells), worked out on them and what the view has read: nothing read again. Read
   * as they are named for a user who can't read all that placing them needs (SetTimeAccess), and
   * none placed until the season has activities, as Start a blank week (BlankWeek.checkActivities).
   */
  private static void readSetTimes(DraftView view, Read read) {
    if (!SetTimeAccess.canRead()) {
      view.fixedActivityRecords = [
        SELECT Id, Name, Location__c
        FROM FixedActivity__c
        WHERE Program__c = :read.program.Id
        WITH USER_MODE
        ORDER BY Id
      ];
      view.recurringActivityRecords = [
        SELECT Id, Name, Location__c
        FROM RecurringActivity__c
        WHERE Program__c = :read.program.Id
        WITH USER_MODE
        ORDER BY Id
      ];
      return;
    }
    GeneratedSetup setup = read.setup;
    if (setup == null) {
      setup = new GeneratedSetup(read.program, read.week);
      setup.blocks = read.blocks;
      setup.groups = read.groups;
      setup.exceptions = read.exceptions;
    }
    // Read once, with the setup a start or the week's checks read (SetupMatch places them too).
    view.fixedActivityRecords = setup.fixedActivityRecords();
    view.recurringActivityRecords = setup.recurringActivityRecords();
    if (read.activities.isEmpty()) {
      return;
    }
    view.setUpCells.addAll(
      ManualSetUpCells.of(
        setup,
        view.fixedActivityRecords,
        view.recurringActivityRecords
      )
    );
  }

  /** Setup's names now, from what the view has read (ManualBuildNamesNow). */
  private static ManualBuildNamesNow namesNow(DraftView view, Read read) {
    List<SObject> records = new List<SObject>();
    records.addAll(read.blocks);
    records.addAll(read.groups);
    records.addAll(read.activities);
    records.addAll(view.fixedActivityRecords);
    records.addAll(view.recurringActivityRecords);
    return new ManualBuildNamesNow(records, read.blocks);
  }

  /** The season's activities in the Activities screen's order. */
  public static List<ActivityOption> options(
    Id seasonId,
    List<Group__c> groups
  ) {
    Map<Id, Set<Id>> whoByActivity = whoCanDoIt(seasonId);
    List<ActivityOption> result = new List<ActivityOption>();
    for (Activity__c activity : [
      SELECT
        Id,
        Name,
        Length__c,
        TimesPerWeekMin__c,
        TimesPerWeekMax__c,
        NoWeeklyMax__c
      FROM Activity__c
      WHERE Season__c = :seasonId
      WITH USER_MODE
      ORDER BY SortOrder__c NULLS LAST, Name, Id
    ]) {
      result.add(option(activity, whoByActivity.get(activity.Id), groups));
    }
    return result;
  }

  /** Each activity's "who can do it": the divisions and groups named. */
  private static Map<Id, Set<Id>> whoCanDoIt(Id seasonId) {
    Map<Id, Set<Id>> whoByActivity = new Map<Id, Set<Id>>();
    for (ActivityEligibility__c row : [
      SELECT Activity__c, Division__c, Group__c
      FROM ActivityEligibility__c
      WHERE Activity__r.Season__c = :seasonId
      WITH USER_MODE
    ]) {
      if (!whoByActivity.containsKey(row.Activity__c)) {
        whoByActivity.put(row.Activity__c, new Set<Id>());
      }
      whoByActivity.get(row.Activity__c).add(row.Division__c);
      whoByActivity.get(row.Activity__c).add(row.Group__c);
    }
    return whoByActivity;
  }

  /** One activity as Manual Build offers it. who: the "who can do it" names, or null for everyone. */
  private static ActivityOption option(
    Activity__c activity,
    Set<Id> who,
    List<Group__c> groups
  ) {
    ActivityOption option = new ActivityOption();
    option.id = activity.Id;
    option.name = activity.Name;
    option.length = activity.Length__c == null
      ? 1
      : Math.max(1, activity.Length__c.intValue());
    option.minPerWeek = activity.TimesPerWeekMin__c == null
      ? 0
      : activity.TimesPerWeekMin__c.intValue();
    option.maxPerWeek = activity.NoWeeklyMax__c ||
      activity.TimesPerWeekMax__c == null
      ? null
      : activity.TimesPerWeekMax__c.intValue();
    for (Group__c grp : who == null ? new List<Group__c>() : groups) {
      if (!who.contains(grp.Id) && !who.contains(grp.Division__c)) {
        option.notFor.add(grp.Id);
      }
    }
    return option;
  }

  private static List<AwaySlots> away(
    List<Group__c> groups,
    List<TimeBlock__c> blocks
  ) {
    List<AwaySlots> result = new List<AwaySlots>();
    for (Group__c grp : groups) {
      AwaySlots slots = new AwaySlots();
      slots.groupId = grp.Id;
      for (TimeBlock__c block : blocks) {
        if (!SetTimePlan.atCamp(grp, block)) {
          slots.blockIds.add(block.Id);
        }
      }
      if (!slots.blockIds.isEmpty()) {
        result.add(slots);
      }
    }
    return result;
  }
}
