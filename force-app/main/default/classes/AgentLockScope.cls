/**
 * What a Lock or Unlock through an agent reaches (AgentLock, docs/protocol/api.md API-1.37), named
 * as the screen's Lock menu names it: one cell (day, group and time: "Bunk 1 · Monday ·
 * Period 2"), a day ("Monday"), a group ("Bunk 1") or a group's day ("Bunk 1 · Monday"); the
 * change as setLocks takes it. A name that isn't there is refused naming what there is.
 */
public with sharing class AgentLockScope {
  public GeneratedWeek.LockChange change = new GeneratedWeek.LockChange();
  public String place;
  // The week's days as read, the revision the change is made at.
  public List<ScheduleDays.DayGrid> days;
  // The week, and the camp's words for what is refused (CORE-1.0), read only when refusing.
  private AgentWeeks.Week week;
  private CampLabels campWords;
  // What the screen calls the week's groups (DIV-1.4).
  private GroupNamesShown shown;

  /** The scope body names in the week, for action (Lock or Unlock). */
  public AgentLockScope(
    String action,
    Map<String, Object> body,
    AgentWeeks.Week week
  ) {
    change.action = action;
    this.week = week;
    days = ScheduleDays.read(week.draft.Id);
    String groupAsked = scoped(AgentFields.text(body, 'group'), 'group');
    String dayAsked = scoped(AgentFields.text(body, 'day'), 'day');
    String timeAsked = AgentFields.text(body, 'time');
    checkAsked(dayAsked, groupAsked, timeAsked);
    if (String.isNotBlank(groupAsked)) {
      nameAsShown(String.isNotBlank(timeAsked));
    }
    ScheduleGrid grid = null;
    if (String.isNotBlank(dayAsked)) {
      ScheduleDays.DayGrid day = AgentWeeks.dayOf(days, dayAsked, week.name);
      change.dateValue = day.day;
      grid = day.grid;
    }
    List<String> names = new List<String>();
    if (String.isNotBlank(groupAsked)) {
      ScheduleGrid.GroupRef found = groupIn(gridsOf(days, grid), groupAsked);
      change.groupId = found.id;
      names.add(shown.nameOf(found.id, found.name));
    }
    if (change.dateValue != null) {
      names.add(DayWords.say(change.dateValue));
    }
    if (String.isNotBlank(timeAsked)) {
      ScheduleGrid.Block block = blockIn(grid, timeAsked);
      change.blockId = block.id;
      names.add(block.name);
    }
    place = String.join(names, ' · ');
  }

  /**
   * The days by the names the screen shows, setup's now (WEEK-6.21), so a group, and a time block
   * when one is asked for, is found by them.
   */
  private void nameAsShown(Boolean withBlocks) {
    List<TimeBlock__c> blocks = withBlocks
      ? ProgramReads.blocksOf(week.program.Id)
      : new List<TimeBlock__c>();
    List<Group__c> groups = ProgramReads.groupsOf(week.program.Id);
    List<SObject> named = new List<SObject>();
    named.addAll(blocks);
    named.addAll(groups);
    new ManualBuildNamesNow(named, blocks).applyTo(days);
    shown = new GroupNamesShown(gridsOf(days, null), groups);
  }

  /**
   * A day or group is never left out (API-1.107): leaving one out would reach every one, so
   * "all" says that on purpose, and nothing said is refused naming what is missing, a group in
   * the camp's word.
   */
  private String scoped(String asked, String field) {
    if (String.isBlank(asked)) {
      String word = field == 'group'
        ? words().singularInSentence('Group')
        : field;
      throw new SchedulingException(
        'Nothing was changed: say which ' +
          word +
          ' (' +
          field +
          ') to ' +
          change.action.toLowerCase() +
          ', or "all" for every ' +
          word +
          '.'
      );
    }
    return asked.equalsIgnoreCase('all') ? '' : asked;
  }

  /** Refused unless a scope is named, and a time comes with a day and a group (one cell). */
  private void checkAsked(
    String dayAsked,
    String groupAsked,
    String timeAsked
  ) {
    if (String.isBlank(dayAsked) && String.isBlank(groupAsked)) {
      throw new SchedulingException(
        'Nothing was changed: "all" days of "all" ' +
          words().pluralInSentence('Group') +
          ' is the whole week, which the Lock menu has no shortcut for. Name a day, ' +
          words().withArticle('Group') +
          ', or both.'
      );
    }
    if (
      String.isNotBlank(timeAsked) &&
      (String.isBlank(dayAsked) || String.isBlank(groupAsked))
    ) {
      throw new SchedulingException(
        'One cell is a day, ' +
          words().withArticle('Group') +
          ' and ' +
          words().withArticle('TimeBlock') +
          ': say all three (day, group, time).'
      );
    }
  }

  /** The camp's words, read the first time something is refused. */
  private CampLabels words() {
    if (campWords == null) {
      campWords = AgentSchedules.campWordsOf(week);
    }
    return campWords;
  }

  /**
   * Where the one name found as asked is (FoundByName), or -1; two or more are asked about, the
   * camp's word for term read only then.
   */
  private Integer onlyOne(List<String> names, String asked, String term) {
    List<Integer> found = FoundByName.called(names, asked);
    if (found.size() > 1) {
      FoundByName.at(names, asked, words().pluralInSentence(term));
    }
    return found.isEmpty() ? -1 : found[0];
  }

  /** The day's grid when a day was named; otherwise every readable day of the week. */
  private static List<ScheduleGrid> gridsOf(
    List<ScheduleDays.DayGrid> days,
    ScheduleGrid grid
  ) {
    List<ScheduleGrid> grids = new List<ScheduleGrid>();
    if (grid != null) {
      grids.add(grid);
      return grids;
    }
    for (ScheduleDays.DayGrid day : days) {
      if (day.grid != null) {
        grids.add(day.grid);
      }
    }
    return grids;
  }

  /** The group by its name, on the first of those grids that has it. */
  private ScheduleGrid.GroupRef groupIn(
    List<ScheduleGrid> grids,
    String asked
  ) {
    List<String> names = new List<String>();
    for (ScheduleGrid each : grids) {
      List<String> here = new List<String>();
      for (ScheduleGrid.GroupRef g : each.groups) {
        here.add(g.name);
        String said = shown.nameOf(g.id, g.name);
        if (!names.contains(said)) {
          names.add(said);
        }
      }
      Integer found = onlyOne(here, asked, 'Group');
      if (found < 0) {
        // Two of one name, said with the division the screen shows them with.
        found = onlyOne(shownIn(each), asked, 'Group');
      }
      if (found >= 0) {
        return each.groups[found];
      }
    }
    throw new SchedulingException(
      'There is no ' +
        words().singularInSentence('Group') +
        ' called "' +
        asked.left(80) +
        '" in this schedule. ' +
        AgentWeeks.namesSaid(words().pluralInSentence('Group'), names)
    );
  }

  private List<String> shownIn(ScheduleGrid grid) {
    List<String> result = new List<String>();
    for (ScheduleGrid.GroupRef g : grid.groups) {
      result.add(shown.nameOf(g.id, g.name));
    }
    return result;
  }

  /** The time block by its name ("Period 2") or its start ("09:00"), as AgentCell finds it. */
  private ScheduleGrid.Block blockIn(ScheduleGrid grid, String asked) {
    List<String> names = new List<String>();
    List<String> starts = new List<String>();
    for (ScheduleGrid.Block block : grid.blocks) {
      names.add(block.name);
      starts.add(block.startTime == null ? '' : block.startTime.left(5));
    }
    Integer found = onlyOne(names, asked, 'TimeBlock');
    if (found < 0) {
      found = onlyOne(starts, asked, 'TimeBlock');
    }
    if (found >= 0) {
      return grid.blocks[found];
    }
    throw new SchedulingException(
      'There is no ' +
        words().singularInSentence('TimeBlock') +
        ' called "' +
        asked.left(80) +
        '" on that day. ' +
        AgentWeeks.namesSaid(words().pluralInSentence('TimeBlock'), names)
    );
  }
}
