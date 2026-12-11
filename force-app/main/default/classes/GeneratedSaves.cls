/**
 * Saves a generated week into the program's Generated draft: the whole week at once (Generate,
 * Rebuild, Try another, Fill the open cells, Start over), protected by the schedule-level revision
 * check (ADR 0005 §9). If someone else saved the week since it was read, nothing is written and
 * the answer is a conflict, for the screen to say so; nothing is overwritten unseen. Rebuild and
 * Start over save the draft as a version first (Greg, 2026-10-17), and so does Try another (as on
 * the desktop, which keeps one before every build that replaces a week), through ManualVersions. The save takes its lock
 * (the program's for a first save, the draft's after) before it reads anything it checks, so a
 * save that waited sees what the one before it left. What it checks against is GeneratedSetup,
 * read once; the days are checked by GeneratedFrames, GeneratedChecks (with GeneratedClosures for
 * this week's exceptions) and, before a first save, GeneratedSetupChanges against a blank week
 * built again (BlankWeek). Runs in user mode; the days are written by ScheduleDaySaves under the
 * lock.
 */
public with sharing class GeneratedSaves {
  public static final String GENERATE = 'Generate';
  public static final String REBUILD = 'Rebuild';
  public static final String TRY_ANOTHER = 'TryAnother';
  public static final String FILL_OPEN = 'FillOpen';
  public static final String START_OVER = 'StartOver';
  // What replaces the whole week keeps it first, as a version with this name.
  public static final Map<String, String> VERSION_FIRST = new Map<String, String>{
    REBUILD => 'Before Rebuild',
    TRY_ANOTHER => 'Before Try another',
    START_OVER => 'Before Start over'
  };
  private static final Set<String> ON_A_DRAFT = new Set<String>{
    REBUILD,
    TRY_ANOTHER,
    FILL_OPEN,
    START_OVER
  };

  private GeneratedWeekSave request;
  private GeneratedSetup setup;
  private Program__c program;

  private GeneratedSaves(GeneratedWeekSave request, GeneratedSetup setup) {
    this.request = request;
    this.setup = setup;
    this.program = setup.program;
  }

  public static GeneratedWeek.Result save(GeneratedWeekSave request) {
    if (request == null) {
      throw GeneratedFrames.unreadable();
    }
    Boolean isFirst = request.scheduleId == null;
    request.check(isFirst ? new Set<String>{ GENERATE } : ON_A_DRAFT);
    if (isFirst) {
      if (String.isNotEmpty(request.revision)) {
        throw GeneratedFrames.unreadable();
      }
      GeneratedDrafts.lockProgram(request.programId);
      return new GeneratedSaves(request, setupNow(request)).first();
    }
    Schedule__c draft = GeneratedDrafts.locked(
      request.scheduleId,
      request.programId,
      request.weekId
    );
    return new GeneratedSaves(request, setupNow(request)).again(draft);
  }

  /** Setup as it is now: read after the lock is taken, never before. */
  private static GeneratedSetup setupNow(GeneratedWeekSave request) {
    return new GeneratedSetup(request.programId, request.weekId);
  }

  /** The week's first save makes its Generated draft, from a blank week as it is now. */
  private GeneratedWeek.Result first() {
    // Looked for again under the lock: a save that waited sees the one before it.
    if (GeneratedDrafts.find(program.Id, request.weekId) != null) {
      return conflict(ScheduleDaySaves.CHANGED_SINCE);
    }
    List<ScheduleDays.DayGrid> blank = GeneratedInputs.daysOf(
      setup.blankWeek().days
    );
    // The blank week was read before; if setup has changed it since, the week is opened again.
    String changed = GeneratedSetupChanges.of(setup, blank, request.days);
    if (changed != null) {
      return conflict(changed);
    }
    List<ScheduleGrid> grids = GeneratedChecks.check(setup, blank, request);
    Savepoint beforeSave = Database.setSavepoint();
    try {
      String notes = GeneratedEngineNotes.kept(request.engineNotes);
      Schedule__c draft = new Schedule__c(
        Program__c = program.Id,
        Week__c = request.weekId,
        Name = GeneratedDrafts.NAME,
        Status__c = ManualDrafts.DRAFT,
        Origin__c = GeneratedDrafts.GENERATED,
        EngineOption__c = request.option,
        EngineNotes__c = notes
      );
      Database.insert(draft, AccessLevel.USER_MODE);
      Map<Date, Integer> written = ScheduleDaySaves.write(
        draft.Id,
        daySaves(blank, grids, false)
      );
      GeneratedWeek.Result result = saved(
        draft.Id,
        WeekTickets.afterWrite(blank, written),
        null
      );
      result.published = publishedBeside(blank, grids);
      result.engineNotes = notes;
      return result;
    } catch (Exception e) {
      Database.rollback(beforeSave);
      throw e;
    }
  }

  /** A later save replaces the draft's days, if no one has saved them since they were read. */
  private GeneratedWeek.Result again(Schedule__c draft) {
    List<ScheduleDays.DayGrid> days = ScheduleDays.read(draft.Id);
    if (
      !WeekTickets.stillAsSeen(
        WeekTickets.Change.SAVE,
        WeekTickets.stamp(days),
        request.revision
      )
    ) {
      return conflict(ScheduleDaySaves.CHANGED_SINCE);
    }
    GeneratedFrames.checkReadable(days);
    // Same revision, so the same days: anything else wasn't built from this draft.
    if (!GeneratedFrames.sameFrame(days, request.days)) {
      throw GeneratedFrames.unreadable();
    }
    List<ScheduleGrid> grids = GeneratedChecks.check(setup, days, request);
    Savepoint beforeSave = Database.setSavepoint();
    try {
      Id versionId = VERSION_FIRST.containsKey(request.action)
        ? ManualVersions.keepAutomatically(
            draft,
            VERSION_FIRST.get(request.action),
            days
          )
        : null;
      // The engine's notes are this build's: none kept from the week it replaces. Accepted
      // lines go too (WeekAccepts, CORE-6.8), as the desktop's Rebuild clears set-aside findings.
      String notes = GeneratedEngineNotes.kept(request.engineNotes);
      Database.update(
        new Schedule__c(
          Id = draft.Id,
          EngineOption__c = request.option,
          EngineNotes__c = notes,
          AcceptedLines__c = null
        ),
        AccessLevel.USER_MODE
      );
      Map<Date, Integer> written = ScheduleDaySaves.write(
        draft.Id,
        daySaves(days, grids, true)
      );
      GeneratedWeek.Result result = saved(
        draft.Id,
        WeekTickets.afterWrite(days, written),
        versionId
      );
      result.locks = GeneratedLockCells.lockedIn(days, grids);
      result.published = publishedBeside(days, grids);
      result.engineNotes = notes;
      return result;
    } catch (Exception e) {
      Database.rollback(beforeSave);
      throw e;
    }
  }

  /**
   * The week's published schedule beside the days as just written (the grids), or null when the
   * week has none: two queries, and only one when there is none.
   */
  private SchedulePublish.PublishState publishedBeside(
    List<ScheduleDays.DayGrid> days,
    List<ScheduleGrid> grids
  ) {
    List<ScheduleDays.DayGrid> written = new List<ScheduleDays.DayGrid>();
    for (Integer i = 0; i < days.size(); i++) {
      ScheduleDays.DayGrid day = new ScheduleDays.DayGrid();
      day.day = days[i].day;
      day.grid = grids[i];
      written.add(day);
    }
    // By setup's names now, as Publish puts them out (WEEK-6.21). The check before the save
    // named the activities so already (GeneratedChecks).
    List<SObject> named = new List<SObject>(setup.setTimes);
    named.addAll(setup.blocks);
    named.addAll(setup.groups);
    new ManualBuildNamesNow(named, setup.blocks).applyTo(written);
    return SchedulePublish.stateOf(program.Id, setup.week, written);
  }

  /** The days to write: each one's grid, at the revision it was read at (or as new). */
  private static List<ScheduleDaySaves.DaySave> daySaves(
    List<ScheduleDays.DayGrid> days,
    List<ScheduleGrid> grids,
    Boolean atRevision
  ) {
    List<ScheduleDaySaves.DaySave> saves = new List<ScheduleDaySaves.DaySave>();
    for (Integer i = 0; i < days.size(); i++) {
      saves.add(
        new ScheduleDaySaves.DaySave(
          days[i].day,
          grids[i],
          atRevision ? days[i].revision : null
        )
      );
    }
    return saves;
  }

  private static GeneratedWeek.Result conflict(String message) {
    GeneratedWeek.Result result = new GeneratedWeek.Result();
    result.conflict = true;
    result.message = message;
    return result;
  }

  /**
   * What the save leaves: its revision is the week's ticket after the write (WeekTickets.afterWrite
   * on what ScheduleDaySaves.write returned), so nothing is read again.
   */
  private static GeneratedWeek.Result saved(
    Id draftId,
    String revision,
    Id versionId
  ) {
    GeneratedWeek.Result result = new GeneratedWeek.Result();
    result.scheduleId = draftId;
    result.revision = revision;
    result.versionId = versionId;
    return result;
  }
}
