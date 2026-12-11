/**
 * Setup as it is now, as "Update to match setup" (SetupMatch) reads it: which activities are
 * still in the season and which are closed this week (themselves or by their place, as the
 * desktop's computeWeekClosures.js marks them), the program's groups and those away this week,
 * its time blocks, and the words a dot says. Everything comes from GeneratedSetup, read once per
 * request in user mode; the camp's words are read only when a dot needs one.
 */
public with sharing class SetupMatchRules {
  public static final String DELETED = 'Deleted from setup';
  public static final String NOT_AT_CAMP_THEN = 'Not at camp then';
  // When it runs leaves this day and time block out (ADR 0031 piece A).
  public static final String NOT_RUNNING_THEN = 'Not running then';

  private GeneratedSetup setup;
  public Map<Id, Activity__c> activities;
  public Set<Id> closed = new Set<Id>();
  // An activity closed only by its place: the place's name, which its dot names.
  private Map<Id, String> closedBy = new Map<Id, String>();
  private Map<Id, Group__c> groups;
  private Set<Id> away;
  private Map<Id, TimeBlock__c> blocks;
  // The draft's placed special events, special days and elective sets (withPlaced); null when
  // not looked for.
  private SetupMatchPlaced placed;
  // What lines call the week's groups (shownOver); null until given its days.
  private GroupNamesShown shown;
  // The draft is Generated Schedule's: an unlocked activity is one the build placed.
  public Boolean built = false;

  public SetupMatchRules(GeneratedSetup setup) {
    this.setup = setup;
    activities = new Map<Id, Activity__c>(setup.activityRecords());
    groups = new Map<Id, Group__c>(setup.groups);
    away = setup.away();
    blocks = new Map<Id, TimeBlock__c>(setup.blocks);
    Map<Id, String> closedPlaces = new Map<Id, String>();
    for (WeekException__c mark : setup.exceptions) {
      if (mark.Activity__c != null) {
        closed.add(mark.Activity__c);
      }
      if (mark.Location__c != null) {
        closedPlaces.put(mark.Location__c, mark.Location__r.Name);
      }
    }
    for (Activity__c activity : activities.values()) {
      if (
        closedPlaces.containsKey(activity.Location__c) &&
        !closed.contains(activity.Id)
      ) {
        closed.add(activity.Id);
        closedBy.put(activity.Id, closedPlaces.get(activity.Location__c));
      }
    }
  }

  /** The program's name, for the words that name it. */
  public String programName() {
    return setup.program.Name;
  }

  /** The draft's placed records, so one deleted since is said (SetupMatchPlaced). */
  public SetupMatchRules withPlaced(List<ScheduleDays.DayGrid> days) {
    placed = new SetupMatchPlaced(days);
    return this;
  }

  /** The week's days, the draft's and setup's, so two groups of one name are told apart (DIV-1.4). */
  public SetupMatchRules shownOver(List<ScheduleGrid> grids) {
    shown = new GroupNamesShown(grids, groups.values());
    return this;
  }

  /**
   * Why a placement can't stay this week, or null when it can: an activity deleted from setup or
   * closed this week; a placed special event, special day or elective set deleted since.
   */
  public String whyNotActivity(String owner) {
    if (!owner.startsWith(SlotIds.ACTIVITY)) {
      return placed != null && placed.isGone(owner) ? DELETED : null;
    }
    Id activityId = SlotIds.activityIn(owner);
    if (activityId == null || !activities.containsKey(activityId)) {
      return DELETED;
    }
    if (!closed.contains(activityId)) {
      return null;
    }
    // Closed by its place: the place is named, as the desktop and Generated Schedule name it
    // ("Pool is closed this week"); the activity's own mark is on its cell already.
    String week = setup.labels().singularInSentence('Week');
    return closedBy.containsKey(activityId)
      ? closedBy.get(activityId) + ' is closed this ' + week
      : 'Not running this ' + week;
  }

  /**
   * Not running then, when an activity's placement on this day (its cells, "groupId|blockId")
   * covers a time block its When it runs leaves out (ADR 0031 piece A); else null.
   */
  public String whyNotRunning(String owner, List<String> placement, Date day) {
    Activity__c activity = owner.startsWith(SlotIds.ACTIVITY)
      ? activities.get(SlotIds.activityIn(owner))
      : null;
    for (String cell : activity == null ? new List<String>() : placement) {
      Id blockId = Id.valueOf(SetupMatchCells.blockOf(cell));
      if (!ActivityOffTimes.runs(activity, blockId, day)) {
        return NOT_RUNNING_THEN;
      }
    }
    return null;
  }

  /** Why a group's row is not in the week now: away this week, or no longer in the program. */
  public String whyNoRow(Id groupId) {
    if (groups.containsKey(groupId) && away.contains(groupId)) {
      return 'Not at camp this ' + setup.labels().singularInSentence('Week');
    }
    return 'No longer in ' + programName();
  }

  /** Whether a group is at camp in a time block (a morning-only group's afternoon is not). */
  public Boolean atCamp(Id groupId, Id blockId) {
    Group__c grp = groups.get(groupId);
    TimeBlock__c block = blocks.get(blockId);
    return grp != null && block != null && SetTimePlan.atCamp(grp, block);
  }

  /**
   * The group's name now, with its division when another has it too (DIV-1.4), or null when it is
   * no longer in the program.
   */
  public String groupName(Id groupId) {
    Group__c grp = groups.get(groupId);
    if (grp == null) {
      return null;
    }
    return shown == null ? grp.Name : shown.nameOf(groupId, grp.Name);
  }

  /** "Period 5 is no longer set up". */
  public String blockGone(String blockName) {
    return blockName + ' is no longer set up';
  }

  /** "Its periods changed": a time block was added inside a placement. */
  public String blocksChanged() {
    return 'Its ' + setup.labels().pluralInSentence('TimeBlock') + ' changed';
  }

  /** "Periods changed": the day's time blocks are in a new order. */
  public String blocksReordered() {
    return setup.labels().plural('TimeBlock') + ' changed';
  }

  /** "Period 2 now 10:30 AM – 11:15 AM": a time block whose times changed ("HH:mm" times). */
  public String blockAt(String blockName, String startTime, String endTime) {
    String range = TimeBlockTriggerHandler.rangeLabel(
      timeOf(startTime),
      timeOf(endTime)
    );
    return blockName + ' now ' + (range == null ? 'at other times' : range);
  }

  private static Time timeOf(String clock) {
    try {
      return Time.newInstance(
        Integer.valueOf(clock.substringBefore(':')),
        Integer.valueOf(clock.substringAfter(':')),
        0,
        0
      );
    } catch (Exception e) {
      return null;
    }
  }

  /** "Lunch goes here": setup puts it in this cell now (coordinator's wording, 2026-11-12). */
  public String setUpHere(String name) {
    return name + ' goes here';
  }

  /** "Not a day of Main now". */
  public String notADay() {
    return 'Not a day of ' + programName() + ' now';
  }
}
