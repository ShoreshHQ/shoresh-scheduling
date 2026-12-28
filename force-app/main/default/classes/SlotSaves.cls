/**
 * Manual Build's saves: each edit changes a run of slots (one group, one day, one or more time
 * blocks next to each other, and only the blocks the screen made it on, which it names) and says what those slots held when the director saw them (SlotIds).
 * An edit is made only if its slots still hold that, so two people can work on the same day at
 * once and nobody's change is overwritten unseen: an edit whose slots someone else changed since
 * comes back as a conflict, for the screen to ask "keep theirs or use yours" (Greg, 2026-10-17).
 *
 * Generated Schedule's hand edits are saved the same way (GeneratedHandEdit, through saveLocked):
 * there each run also goes by the draft's marks (RunLocks: GeneratedEdits), so building the week
 * again keeps what the director did (Greg, 2026-10-17).
 *
 * A hand edit is never refused for what the director knows better than setup (Greg, 2026-10-26,
 * engine care Q4): a closed activity or place, a group away or not at camp then, or a fixed or
 * recurring activity moved, covered or cleared. Each shows as a reminder in the Why list instead
 * ("Update to match setup", SetupMatch). What is still refused protects the data: a stale or
 * changed cell (a conflict), a Lock the screen didn't see, a cell a Lock keeps (LockGate: only
 * an Undo or Redo changes one; a person unlocks it first), a record that isn't the season's, a
 * day or group or time block that isn't the draft's, a run cutting into a placement, and anything
 * but a draft (repo docs/adr/0008-manual-build.md, hand edits are reminders).
 *
 * Only a draft can be changed, and only as SlotRules allows. Runs in user mode; the days are
 * written by ScheduleDaySaves under the schedule's lock.
 */
public with sharing class SlotSaves {
  private SlotRules rules;
  // The program's setup as saveOn read it (not read by makeWith).
  private SlotRules.Setup setup;
  private Map<Date, ScheduleDays.DayGrid> days = new Map<Date, ScheduleDays.DayGrid>();
  // The days in date order, as read before the edits.
  private List<ScheduleDays.DayGrid> asRead;
  private Set<Date> changed = new Set<Date>();
  // Each written day's new revision (ScheduleDaySaves.write).
  private Map<Date, Integer> written = new Map<Date, Integer>();
  // The "Rain plan full" marks an edit made leaves on a day (a rainy day, or its Undo).
  private Map<Date, List<String>> rain = new Map<Date, List<String>>();
  // Generated Schedule: each run goes by the draft's locks (NoLocks on Manual Build).
  private RunLocks locks = new NoLocks();
  // The cells the edit being made found marked otherwise than its screen saw (RunLocks.notSeen).
  private List<GeneratedWeek.Cell> notSeen = new List<GeneratedWeek.Cell>();
  // Each working grid's group and time block Ids, read once for all its edit's runs (they never
  // change): a large week's edit has hundreds of runs a day (CORE-6.22).
  private List<String> groupIdsOf;
  private List<String> blockIdsOf;

  /** What a run adds on a draft that keeps locks (Generated Schedule: GeneratedEdits); Manual Build has none. */
  public interface RunLocks {
    /**
     * Whether the run's cells are locked as the screen saw them; if not, the edit is a conflict.
     * A run that would change what a lock keeps is refused (LockGate, LOCK-4.13).
     */
    Boolean asSeen(RunAt made, ScheduleGrid grid);
    /** The run's cells whose mark the screen didn't see, each with the one it had (no conflict). */
    List<GeneratedWeek.Cell> notSeen(RunAt made, ScheduleGrid grid);
    /** The marks after the run's slots are written. */
    void lock(RunAt made, ScheduleGrid grid);
  }

  /** Manual Build's: its draft has no marks, so none is asked of or left. */
  private class NoLocks implements RunLocks {
    public Boolean asSeen(RunAt made, ScheduleGrid grid) {
      return true;
    }
    public List<GeneratedWeek.Cell> notSeen(RunAt made, ScheduleGrid grid) {
      return new List<GeneratedWeek.Cell>();
    }
    public void lock(RunAt made, ScheduleGrid grid) {
      return;
    }
  }

  /**
   * A run where it is made: its group and first block positions, what its group held before it,
   * and (start) its day as it stood before the edit the run is part of, locks and all.
   */
  public class RunAt {
    public SlotEdits.Run run;
    public List<Integer> at;
    public List<String> was;
    public ScheduleGrid start;
    // The time blocks whose cells it changed, by position (GeneratedEdits.lock).
    public Set<Integer> changed = new Set<Integer>();
    // The week's days as read (a refusal names a group as the whole week shows it).
    public List<ScheduleDays.DayGrid> week = new List<ScheduleDays.DayGrid>();

    public RunAt(SlotEdits.Run run, List<Integer> at, List<String> was) {
      this.run = run;
      this.at = at;
      this.was = was;
    }
  }

  /**
   * Makes the edits that still fit, in order; the answer has the week after the save (weekAfter),
   * by setup's names now as both build screens show it (ManualBuildNamesNow, WEEK-6.21).
   */
  public static SlotEdits.Result save(
    Id scheduleId,
    List<SlotEdits.Edit> edits
  ) {
    return new SlotSaves().saveOn(ManualDrafts.locked(scheduleId), edits);
  }

  /**
   * The week every save on both build screens answers with: the schedule as it now is, its days
   * by the names they were saved with, and anything deleted since marked exactly as the Schedules
   * page marks it (ScheduleViews.open), so the same week always shows the same notes, whichever
   * answer it came from (repo docs/adr/0010, "deleted since"). Every save (saveOn) and a Lock or
   * Unlock (GeneratedLocks) then puts setup's names now on it (WEEK-6.21). known: records the
   * save has just read in user mode, so they are not looked for again; null when it read none.
   */
  public static ScheduleViews.ScheduleView weekAfter(
    Id scheduleId,
    Set<String> known
  ) {
    return ScheduleViews.open(scheduleId, known);
  }

  /**
   * Start from another week's copy: on setup already read (GeneratedSetup.rules) and the draft's
   * days as the start read them (Prepared), and without reading the schedule back (the start reads the
   * whole draft once afterwards anyway). The draft must be one this request inserted or has locked
   * (Apply to other weeks, WeekApply), so nobody else can save it meanwhile. What it fills is
   * marked changed by hand only when the draft says so (locks), as a hand edit's is.
   */
  public static SlotEdits.Result makeWith(
    Prepared draft,
    List<SlotEdits.Edit> edits
  ) {
    SlotSaves saves = new SlotSaves();
    saves.rules = draft.rules;
    saves.locks = draft.locks ?? saves.locks;
    return saves.saveAll(draft.scheduleId, draft.days, edits);
  }

  /** A draft this request made or locked, with its days as read and the rules its edits go by (makeWith). */
  public class Prepared {
    public Id scheduleId;
    public List<ScheduleDays.DayGrid> days;
    public SlotRules rules;
    // A Generated draft Apply to other weeks fills: what it fills is changed by hand, as a hand edit's
    // (GeneratedEdits), so the next build keeps the director's own action (WEEK-6.2).
    public RunLocks locks;
  }

  /**
   * The same, on a draft the caller has locked (Generated Schedule's hand edit:
   * GeneratedHandEdit), each run going by locks. The answer has the week after the save, as save's.
   */
  public static Saved saveLocked(
    Schedule__c draft,
    List<SlotEdits.Edit> edits,
    RunLocks locks
  ) {
    SlotSaves saves = new SlotSaves();
    saves.locks = locks;
    Saved saved = new Saved();
    saved.result = saves.saveOn(draft, edits);
    saved.read = saves.asRead;
    saved.written = saves.written;
    return saved;
  }

  /** What saveLocked did: its answer (with the week after it), the days as read before it, and each written day's new revision. */
  public class Saved {
    public SlotEdits.Result result;
    public List<ScheduleDays.DayGrid> read;
    public Map<Date, Integer> written;
  }

  /**
   * The edits on the program's setup (schedule: with Program__r's Id, Season__c and
   * Season__r.Camp__c), answered with the week after them (weekAfter), what the save read of
   * setup known to be there.
   */
  private SlotEdits.Result saveOn(
    Schedule__c schedule,
    List<SlotEdits.Edit> edits
  ) {
    Program__c program = schedule.Program__r;
    setup = new SlotRules.Setup();
    setup.seasonId = program.Season__c;
    setup.labels = CampLabels.forCamp(program.Season__r.Camp__c);
    setup.groups = ProgramReads.groupsOf(program.Id);
    setup.blocks = ProgramReads.blocksOf(program.Id);
    rules = new SlotRules(setup, SlotRules.activityIdsIn(edits))
      .withEvents(edits);
    SlotEdits.Result result = saveAll(
      schedule.Id,
      ScheduleDays.read(schedule.Id),
      edits
    );
    // Setup now, on the setup the save read: what is still there and what it is called.
    ManualBuildNamesNow names = ManualBuildSetupNow.of(
      days.values(),
      setup.blocks,
      setup.groups
    );
    result.schedule = weekAfter(schedule.Id, names.stillThere());
    names.applyTo(result.schedule);
    return result;
  }

  /** The edits, on the rules already set, on the schedule's days as read. */
  private SlotEdits.Result saveAll(
    Id scheduleId,
    List<ScheduleDays.DayGrid> read,
    List<SlotEdits.Edit> edits
  ) {
    asRead = read;
    for (ScheduleDays.DayGrid day : read) {
      days.put(day.day, day);
    }
    SlotEdits.Result result = new SlotEdits.Result();
    for (Integer i = 0; i < edits.size(); i++) {
      notSeen.clear();
      if (apply(edits[i])) {
        result.marksFound.addAll(notSeen);
      } else {
        result.conflicts.add(i);
      }
    }
    write(scheduleId);
    return result;
  }

  private void write(Id scheduleId) {
    List<Date> ordered = new List<Date>(changed);
    ordered.sort();
    List<ScheduleDaySaves.DaySave> toSave = new List<ScheduleDaySaves.DaySave>();
    for (Date day : ordered) {
      ScheduleDays.DayGrid read = days.get(day);
      read.grid.dropUnusedItems();
      ScheduleGridLocks.tidy(read.grid);
      ScheduleDaySaves.DaySave save = new ScheduleDaySaves.DaySave(
        day,
        read.grid,
        read.revision
      );
      // The marks an edit left on the day; none named, the day keeps its own.
      save.rain = rain.get(day);
      toSave.add(save);
    }
    if (!toSave.isEmpty()) {
      written = ScheduleDaySaves.write(scheduleId, toSave);
    }
  }

  /** Makes one edit, or returns false when someone changed its slots since. */
  private Boolean apply(SlotEdits.Edit edit) {
    // Worked on copies, so an edit that does not fit leaves the days as they were.
    Map<Date, ScheduleGrid> working = new Map<Date, ScheduleGrid>();
    Map<Date, List<List<String>>> idsByDay = new Map<Date, List<List<String>>>();
    for (SlotEdits.Run run : edit.runs) {
      ScheduleDays.DayGrid day = readable(run.day);
      if (!working.containsKey(run.day)) {
        working.put(run.day, ScheduleGrid.fromText(day.grid.toText()));
        idsByDay.put(
          run.day,
          new List<List<String>>{
            working.get(run.day).groupIds(),
            working.get(run.day).blockIds()
          }
        );
      }
      groupIdsOf = idsByDay.get(run.day)[0];
      blockIdsOf = idsByDay.get(run.day)[1];
      if (!applyRun(run, working.get(run.day), day.grid)) {
        return false;
      }
    }
    // The "Rain plan full" marks it leaves (a rainy day, or its Undo), on days that can be read.
    Map<Date, List<String>> marks = RainMarks.ofEdit(edit, days);
    for (Date day : working.keySet()) {
      days.get(day).grid = working.get(day);
      changed.add(day);
    }
    rain.putAll(marks);
    changed.addAll(marks.keySet());
    return true;
  }

  /** A day of the schedule that can be read; anything else is refused, not a conflict. */
  private ScheduleDays.DayGrid readable(Date day) {
    ScheduleDays.DayGrid read = days.get(day);
    if (read == null) {
      throw new SchedulingException(
        AgentRefusal.reload('That day is not in this schedule.')
      );
    }
    if (read.grid == null) {
      throw new SchedulingException(
        'This day could not be read: ' + read.problem + '.'
      );
    }
    return read;
  }

  /** start: the run's day before its edit (each edit is worked on a copy of it, grid). */
  private Boolean applyRun(
    SlotEdits.Run run,
    ScheduleGrid grid,
    ScheduleGrid start
  ) {
    Integer g = SlotIds.indexOf(groupIdsOf, run.groupId);
    Integer first = SlotIds.indexOf(blockIdsOf, run.firstBlockId);
    if (
      g < 0 ||
      !run.fits(first, grid.blocks.size()) ||
      !run.onBlocks(blockIdsOf, first)
    ) {
      return false;
    }
    List<String> was = SlotIds.ofRow(grid, g);
    for (Integer i = 0; i < run.before.size(); i++) {
      if (!was[first + i].equals(SlotIds.normal(run.before[i]))) {
        return false;
      }
    }
    RunAt made = new RunAt(run, new List<Integer>{ g, first }, was);
    made.start = start;
    made.week = days.values();
    if (!locks.asSeen(made, grid)) {
      return false;
    }
    notSeen.addAll(locks.notSeen(made, grid));
    // A run starts where a placement starts: starting inside one would cut off its first part.
    SlotRunChecks.checkStartsClean(was[first]);
    for (Integer i = 0; i < run.after.size(); i++) {
      writeSlot(grid, new List<Integer>{ g, first + i }, run.after[i]);
    }
    locks.lock(made, grid);
    return SlotCells.trailingKept(
      grid,
      new List<Integer>{ g, first + run.after.size() },
      was
    );
  }

  /** One slot (at: group and block positions) given what it should now hold. */
  private void writeSlot(ScheduleGrid grid, List<Integer> at, String after) {
    Integer g = at[0];
    Integer b = at[1];
    String slot = SlotIds.normal(after);
    if (slot.equals(SlotCells.ofCell(grid, g, b))) {
      return;
    }
    if (slot == SlotIds.OPEN) {
      grid.rows[g][b] = SlotIds.OPEN;
    } else if (SlotIds.isCarryOn(slot)) {
      String previous = b == 0
        ? SlotIds.OPEN
        : SlotCells.ofCell(grid, g, b - 1);
      if (!SlotIds.owner(previous).equals(slot.substring(1))) {
        throw new SchedulingException(
          AgentRefusal.reload('That change could not be read.', 'and try again')
        );
      }
      grid.rows[g][b] = ScheduleGrid.CARRIES_ON;
    } else {
      SlotSetTimeItems.bring(grid, slot, days.values());
      grid.rows[g][b] = rules.startToken(grid, slot);
    }
  }
}
