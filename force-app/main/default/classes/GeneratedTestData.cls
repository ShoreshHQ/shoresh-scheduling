/**
 * Synthetic camp and saves for Generated Schedule's tests (GeneratedScheduleTest,
 * GeneratedRefusalsTest). The camp is SetTimeTestData's: Group A and Group B (Juniors), Group C
 * (Seniors); Period 1, Period 2, Lunch; Main runs Monday to Thursday; Group A is away in Week 3;
 * plus Flagpole (fixed) in Period 1 for everyone and Rest (recurring) at Monday's Lunch for the
 * Seniors. The tests place cells as the engine would; the engine itself runs in the browser.
 */
@IsTest
public class GeneratedTestData {
  public static final Date MONDAY = Date.newInstance(2026, 6, 29);
  public static final Integer GROUP_A = 0;
  public static final Integer GROUP_B = 1;
  public static final Integer GROUP_C = 2;
  public static final Integer PERIOD_1 = 0;
  public static final Integer PERIOD_2 = 1;
  public static final Integer LUNCH = 2;
  public static final String UNREADABLE = 'That change could not be read. Reload the page and try again.';

  // The camp's records by name, from camp().
  public static Map<String, Id> ids;

  public static Map<String, Id> camp() {
    // The clash check runs once, at the end, as a screen save does (SetTimeGuard), not after
    // every insert: the setup fits in one test's queries alongside a generated week.
    SetTimeGuard.defer();
    try {
      ids = SetTimeTestData.camp();
      FixedActivity__c flagpole = SetTimeTestData.fixed(
        ids,
        'Flagpole',
        'Period 1'
      );
      Database.insert(flagpole, AccessLevel.SYSTEM_MODE);
      ids.put('Flagpole', flagpole.Id);
      RecurringActivity__c rest = SetTimeTestData.recurring(
        ids,
        'Rest',
        'Lunch'
      );
      Database.insert(rest, AccessLevel.SYSTEM_MODE);
      Database.insert(
        new Coverage__c(
          RecurringActivity__c = rest.Id,
          Division__c = ids.get('Seniors'),
          Season__c = ids.get('Season')
        ),
        AccessLevel.SYSTEM_MODE
      );
      ids.put('Rest', rest.Id);
      SetTimeGuard.checkPending();
    } finally {
      SetTimeGuard.resume();
    }
    return ids;
  }

  /** The first Generate of Week 1: Gym games in every group's Period 2. */
  public static Id generated() {
    return save(
        filled(request(inputs(), GeneratedSaves.GENERATE, 1), 'Gym games')
      )
      .scheduleId;
  }

  /** Marks Group A's Monday Period 2 changed by hand, written straight into the saved week. */
  public static void changedByHand(Id draftId) {
    ScheduleDays.DayGrid monday = ScheduleDays.read(draftId)[0];
    ScheduleGridLocks.put(
      monday.grid,
      new List<Integer>{ GROUP_A, PERIOD_2 },
      ScheduleGridLocks.BY_HAND
    );
    ScheduleDaySaves.write(
      draftId,
      new List<ScheduleDaySaves.DaySave>{
        new ScheduleDaySaves.DaySave(monday.day, monday.grid, monday.revision)
      }
    );
  }

  /** That cell as an agent's answer names it for Undo (AgentUndoRecord's marks_found). */
  public static List<Object> changedByHandFound() {
    return new List<Object>{
      new Map<String, Object>{
        'dateValue' => String.valueOf(MONDAY),
        'groupId' => ids.get('Group A'),
        'blockId' => ids.get('Period 2'),
        'mark' => ScheduleGridLocks.BY_HAND
      }
    };
  }

  /** Week 1 of Main, as the screen reads it. */
  public static GeneratedInputs.Inputs inputs() {
    return GeneratedScheduleController.getInputs(
      ids.get('Main'),
      ids.get('Week 1')
    );
  }

  /** The week as read, sent back unchanged (Fill the open cells finding nothing to fill). */
  public static GeneratedWeekSave request(
    GeneratedInputs.Inputs read,
    String action,
    Integer option
  ) {
    GeneratedWeekSave save = new GeneratedWeekSave();
    save.programId = ids.get('Main');
    save.weekId = ids.get('Week 1');
    save.scheduleId = read.scheduleId;
    save.revision = read.revision;
    save.action = action;
    save.option = option;
    save.days = new List<GeneratedWeek.Day>();
    for (ScheduleViews.DayView view : read.days) {
      save.days.add(dayOf(view));
    }
    return save;
  }

  private static GeneratedWeek.Day dayOf(ScheduleViews.DayView view) {
    GeneratedWeek.Day day = new GeneratedWeek.Day();
    day.dateValue = view.dateValue;
    day.blockIds = new List<String>();
    for (ScheduleViews.Ref block : view.blocks) {
      day.blockIds.add(block.id);
    }
    day.groupIds = new List<String>();
    for (ScheduleViews.Ref grp : view.groups) {
      day.groupIds.add(grp.id);
    }
    day.items = new List<GeneratedWeek.Item>();
    for (ScheduleViews.Ref ref : view.items) {
      day.items.add(item(ref.kind, ref.id, ref.name));
    }
    day.rows = new List<String>(view.rows);
    return day;
  }

  public static GeneratedWeek.Item item(String kind, String id, String name) {
    GeneratedWeek.Item item = new GeneratedWeek.Item();
    item.kind = kind;
    item.id = id;
    item.name = name;
    return item;
  }

  /** A cell: a group and a time block, by position. */
  public static List<Integer> at(Integer g, Integer b) {
    return new List<Integer>{ g, b };
  }

  /** Puts something in one cell of a day (one block long), as the engine would. */
  public static void put(
    GeneratedWeek.Day day,
    List<Integer> cell,
    GeneratedWeek.Item placed
  ) {
    Integer position = day.items.size() + 1;
    for (Integer i = day.items.size() - 1; i >= 0; i--) {
      position = sameItem(day.items[i], placed) ? i + 1 : position;
    }
    if (position > day.items.size()) {
      day.items.add(placed);
    }
    setCell(day, cell, String.valueOf(position));
  }

  private static Boolean sameItem(GeneratedWeek.Item a, GeneratedWeek.Item b) {
    return a.kind == b.kind && a.id == b.id;
  }

  /** Puts one of the camp's activities in a cell. */
  public static void put(
    GeneratedWeek.Day day,
    List<Integer> cell,
    String activity
  ) {
    put(day, cell, item('A', ids.get(activity), activity));
  }

  public static void setCell(
    GeneratedWeek.Day day,
    List<Integer> cell,
    String token
  ) {
    List<String> cells = day.rows[cell[0]].split(',', -1);
    cells[cell[1]] = token;
    day.rows[cell[0]] = String.join(cells, ',');
  }

  /** The activity in every group's Period 2, every day: what a generated week holds here. */
  public static GeneratedWeekSave filled(
    GeneratedWeekSave save,
    String activity
  ) {
    for (GeneratedWeek.Day day : save.days) {
      for (Integer g = 0; g < day.groupIds.size(); g++) {
        put(day, at(g, PERIOD_2), activity);
      }
    }
    return save;
  }

  /** Hand edits on a Generated draft from a screen that read it at revision; no engine notes. */
  public static SlotEdits.Result handEdits(
    Id scheduleId,
    List<SlotEdits.Edit> edits,
    String revision
  ) {
    GeneratedHandEdits request = new GeneratedHandEdits();
    request.scheduleId = scheduleId;
    request.edits = edits;
    request.revision = revision;
    return GeneratedScheduleController.saveSlots(request);
  }

  /** The sentence hand edits are refused with; fails the test if they are saved. */
  public static String handEditRefusal(
    Id scheduleId,
    List<SlotEdits.Edit> edits,
    String revision
  ) {
    try {
      handEdits(scheduleId, edits, revision);
    } catch (AuraHandledException e) {
      return e.getMessage();
    }
    Assert.fail('Expected the hand edit to be refused');
    return null;
  }

  public static GeneratedWeek.Result save(GeneratedWeekSave request) {
    return GeneratedScheduleController.saveWeek(request);
  }

  /** The sentence a save is refused with; fails the test if it is saved. */
  public static String refusal(GeneratedWeekSave request) {
    try {
      save(request);
    } catch (AuraHandledException e) {
      return e.getMessage();
    }
    Assert.fail('Expected the save to be refused');
    return null;
  }

  /** What a group's cells hold on a day of a saved schedule ('' Open, 'A:<Id>', '^A:<Id>'). */
  /**
   * The Generated draft of Week 1 of Main as read now: its revision, the ticket (seen) an AI's
   * edit, lock or unlock hands back; null before the week is built.
   */
  public static String weekNow() {
    List<Schedule__c> drafts = [
      SELECT Id
      FROM Schedule__c
      WHERE
        Status__c = :ManualDrafts.DRAFT
        AND Origin__c = :GeneratedDrafts.GENERATED
      WITH SYSTEM_MODE
      LIMIT 1
    ];
    return drafts.isEmpty()
      ? null
      : WeekTickets.stamp(ScheduleDays.read(drafts[0].Id));
  }

  public static List<String> slots(Id scheduleId, List<Integer> dayAndGroup) {
    return SlotIds.ofRow(
      ScheduleDays.read(scheduleId)[dayAndGroup[0]].grid,
      dayAndGroup[1]
    );
  }

  public static String a(String name) {
    return 'A:' + ids.get(name);
  }

  public static Integer generatedDrafts() {
    return [
      SELECT COUNT()
      FROM Schedule__c
      WHERE
        Program__c = :ids.get('Main')
        AND Week__c = :ids.get('Week 1')
        AND Status__c = 'Draft'
        AND Origin__c = 'Generated'
      WITH SYSTEM_MODE
    ];
  }

  public static Integer versions() {
    return [
      SELECT COUNT()
      FROM Schedule__c
      WHERE Status__c = 'Version'
      WITH SYSTEM_MODE
    ];
  }
}
