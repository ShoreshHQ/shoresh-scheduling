/**
 * What a cell changed by hand means to the server (ScheduleGridLocks), as a scheduler
 * with the Shoresh Scheduler permission set: every build keeps it, as it keeps a lock; the person
 * may still change it, as any cell; and a page or connector that can't read the mark is refused,
 * never let take it off. The marks are written straight into the saved week. Camp and helpers:
 * GeneratedTestData (Main runs Monday to Thursday; Group A, Group B, Group C; Period 1 with
 * Flagpole, Period 2 with Gym games, Lunch Open but for Group C on Mondays).
 */
@IsTest
private class HandMarksTest {
  private static final String BY_HAND = ScheduleGridLocks.BY_HAND;
  // Monday's marks, all four of them: Group A's Period 2 by hand and its Lunch cleared by hand,
  // Group B's Period 2 locked, Group C's both.
  private static final List<String> MIXED = new List<String>{
    ',2,2',
    ',1,',
    ',3,'
  };

  /** The generated week, Monday saved with these marks. */
  private static Id weekWith(List<String> marks) {
    Id draftId = GeneratedTestData.generated();
    ScheduleDays.DayGrid monday = ScheduleDays.read(draftId)[0];
    monday.grid.locks.clear();
    for (String row : marks) {
      monday.grid.locks.add(row.split(',', -1));
    }
    ScheduleDaySaves.write(
      draftId,
      new List<ScheduleDaySaves.DaySave>{
        new ScheduleDaySaves.DaySave(monday.day, monday.grid, monday.revision)
      }
    );
    return draftId;
  }

  private static List<String> marksOf(Id scheduleId) {
    List<String> rows = new List<String>();
    for (List<String> row : ScheduleDays.read(scheduleId)[0].grid.locks) {
      rows.add(String.join(row, ','));
    }
    return rows;
  }

  private static void useBlocks(Map<String, Id> ids) {
    SlotRunsTestData.useBlocks(
      new List<Id>{ ids.get('Period 1'), ids.get('Period 2'), ids.get('Lunch') }
    );
  }

  /** Group A's Monday Period 2 changed, from a screen that saw this mark there. */
  private static SlotEdits.Edit change(
    String before,
    String after,
    String saw
  ) {
    SlotEdits.Edit edit = SlotRunsTestData.edit(
      SlotRunsTestData.at(
        GeneratedTestData.MONDAY,
        GeneratedTestData.ids.get('Group A'),
        GeneratedTestData.ids.get('Period 2')
      ),
      new List<String>{ GeneratedTestData.a(before) },
      new List<String>{ GeneratedTestData.a(after) }
    );
    edit.runs[0].locksBefore = new List<String>{ saw };
    return edit;
  }

  private static SlotEdits.Result made(Id draftId, SlotEdits.Edit edit) {
    return GeneratedTestData.handEdits(
      draftId,
      new List<SlotEdits.Edit>{ edit },
      WeekTickets.stamp(ScheduleDays.read(draftId))
    );
  }

  // As LOCK-4.3 has it for a lock: each build leaves every mark as it was, and its answer has them
  // for the screen to go on with. Group B's Open Lunch is filled, so the build does write the day.
  private static void keepsEveryMark(String action, Integer option) {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = weekWith(MIXED);
      Test.startTest();
      GeneratedInputs.Inputs read = GeneratedTestData.inputs();
      GeneratedWeekSave built = GeneratedTestData.request(read, action, option);
      GeneratedTestData.put(
        built.days[0],
        GeneratedTestData.at(
          GeneratedTestData.GROUP_B,
          GeneratedTestData.LUNCH
        ),
        'Soccer'
      );
      GeneratedWeek.Result saved = GeneratedTestData.save(built);
      Test.stopTest();
      Assert.isFalse(saved.conflict);
      List<String> marks = new List<String>();
      for (GeneratedWeek.Cell cell : saved.locks) {
        marks.add(cell.mark);
      }
      Assert.areEqual(new List<String>{ '2', '2', '1', '3' }, marks);
      Assert.areEqual(MIXED, marksOf(draftId));
      Assert.areEqual(
        GeneratedTestData.a('Soccer'),
        GeneratedTestData.slots(
          draftId,
          GeneratedTestData.at(0, GeneratedTestData.GROUP_B)
        )[
          GeneratedTestData.LUNCH
        ]
      );
    }
  }

  @IsTest
  static void rebuildKeepsEveryMark() {
    keepsEveryMark(GeneratedSaves.REBUILD, 1);
  }

  @IsTest
  static void tryAnotherKeepsEveryMark() {
    keepsEveryMark(GeneratedSaves.TRY_ANOTHER, 2);
  }

  @IsTest
  static void fillOpenKeepsEveryMark() {
    keepsEveryMark(GeneratedSaves.FILL_OPEN, 1);
  }

  // The same, from the server's side: a build from a page that can't read the mark takes the cell for its own.
  @IsTest
  static void aBuildThatChangesACellChangedByHandIsRefused() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = weekWith(MIXED);
      Test.startTest();
      GeneratedInputs.Inputs read = GeneratedTestData.inputs();
      GeneratedWeekSave other = GeneratedTestData.request(
        read,
        GeneratedSaves.REBUILD,
        1
      );
      GeneratedTestData.put(
        other.days[0],
        GeneratedTestData.at(
          GeneratedTestData.GROUP_A,
          GeneratedTestData.PERIOD_2
        ),
        'Swim'
      );
      Assert.areEqual(
        'Changed by hand: Group A · Monday · Period 2. Reload the page and try again.',
        GeneratedTestData.refusal(other)
      );
      GeneratedWeekSave filled = GeneratedTestData.request(
        read,
        GeneratedSaves.FILL_OPEN,
        1
      );
      GeneratedTestData.put(
        filled.days[0],
        GeneratedTestData.at(
          GeneratedTestData.GROUP_A,
          GeneratedTestData.LUNCH
        ),
        'Swim'
      );
      Assert.areEqual(
        'Changed by hand: Group A · Monday · Lunch. Reload the page and try again.',
        GeneratedTestData.refusal(filled)
      );
      Test.stopTest();
      Assert.areEqual(
        read.revision,
        WeekTickets.stamp(ScheduleDays.read(draftId))
      );
    }
  }

  // LOCK-4.1: Gym games runs Period 2 and Lunch, and only one of the two has the mark.
  @IsTest
  static void aMarkOnEitherBlockKeepsTheWholePlacementFromABuild() {
    for (String mark : new List<String>{ ',2,', ',,2', ',3,', ',,1' }) {
      ScheduleGrid grid = new ScheduleGrid();
      grid.locks.add(mark.split(',', -1));
      for (
        List<String> now : new List<List<String>>{
          new List<String>{ '', 'A:b', '' },
          new List<String>{ '', 'A:a', '' },
          new List<String>{ '', '', 'A:a' }
        }
      ) {
        LockGate.RowChange change = new LockGate.RowChange(grid, null, 0);
        change.was = new List<String>{ '', 'A:a', '^A:a' };
        change.now = now;
        change.byBuild = true;
        Assert.isTrue(LockGate.firstKept(change) > 0, mark + ' ' + now);
        change.byBuild = false;
        Assert.areEqual(
          !mark.contains('2'),
          LockGate.firstKept(change) > 0,
          mark + ' ' + now
        );
      }
    }
  }

  // The person changes a cell changed by hand as any other, seen so or not.
  @IsTest
  static void aCellChangedByHandCanBeChangedAgain() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id draftId = weekWith(MIXED);
      useBlocks(ids);
      Test.startTest();
      Assert.isTrue(
        made(draftId, change('Gym games', 'Swim', BY_HAND)).conflicts.isEmpty()
      );
      Assert.areEqual(
        GeneratedTestData.a('Swim'),
        GeneratedTestData.slots(draftId, GeneratedTestData.at(0, 0))[
          GeneratedTestData.PERIOD_2
        ]
      );
      Test.stopTest();
    }
  }

  // LOCK-5.2: an Undo names the marks it leaves. From a page that reads "changed by hand" as
  // nothing it is a conflict, and the mark stays; from one that saw the mark it is put back.
  @IsTest
  static void anUndoThatDidNotSeeTheMarkIsAConflict() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id draftId = weekWith(MIXED);
      useBlocks(ids);
      Test.startTest();
      for (String saw : new List<String>{ '', '1', '3' }) {
        SlotEdits.Edit unseen = change('Gym games', 'Swim', saw);
        unseen.runs[0].locksAfter = new List<String>{ '' };
        Assert.areEqual(
          new List<Integer>{ 0 },
          made(draftId, unseen).conflicts,
          'Saw ' + saw
        );
      }
      Assert.areEqual(MIXED, marksOf(draftId));
      SlotEdits.Edit undo = change('Gym games', 'Swim', BY_HAND);
      undo.runs[0].locksAfter = new List<String>{ BY_HAND };
      Assert.isTrue(made(draftId, undo).conflicts.isEmpty());
      Assert.areEqual(MIXED, marksOf(draftId));
      Test.stopTest();
    }
  }

  // LOCK-5.1, LOCK-5.4: a version has the marks, and Restore brings each back.
  @IsTest
  static void aVersionKeepsEveryMarkAndRestoreBringsThemBack() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = weekWith(MIXED);
      Test.startTest();
      GeneratedWeekSave over = StartOverTestData.cleared(
        GeneratedTestData.request(
          GeneratedTestData.inputs(),
          GeneratedSaves.START_OVER,
          1
        )
      );
      Id versionId = GeneratedTestData.save(over).versionId;
      Assert.isTrue(marksOf(draftId).isEmpty(), 'Start over clears them all');
      Assert.areEqual(MIXED, marksOf(versionId));
      GeneratedScheduleController.restoreVersion(
        draftId,
        versionId,
        GeneratedTestData.inputs().revision
      );
      Test.stopTest();
      Assert.areEqual(MIXED, marksOf(draftId));
    }
  }

  // LOCK-5.3, LOCK-5.6: Update to match setup names a hand edit it takes, keeps the rest.
  @IsTest
  static void updateToMatchNamesAHandEditItTakesAndKeepsTheOthers() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id draftId = weekWith(MIXED);
      useBlocks(ids);
      ScheduleDays.DayGrid monday = ScheduleDays.read(draftId)[0];
      monday.grid.items.add(
        new ScheduleGrid.Item('A', ids.get('Swim'), 'Swim')
      );
      monday.grid.rows[0][1] = String.valueOf(monday.grid.items.size());
      ScheduleDaySaves.write(
        draftId,
        new List<ScheduleDaySaves.DaySave>{
          new ScheduleDaySaves.DaySave(monday.day, monday.grid, monday.revision)
        }
      );
      Database.delete(ids.get('Swim'), AccessLevel.SYSTEM_MODE);
      Test.startTest();
      SetupMatch.Preview preview = SetupMatchController.getSetupChanges(
        draftId
      );
      Assert.areEqual(1, preview.changes.size(), JSON.serialize(preview));
      SetupMatch.Change change = preview.changes[0];
      Assert.areEqual('Swim (changed by hand)', change.lines[0].before);
      Assert.isTrue(change.lines[0].byHand);
      Assert.isTrue(change.takesChoices);
      SetupMatchAsk ask = new SetupMatchAsk();
      ask.keys = new List<String>{ change.key };
      ask.seenRevisions = preview.revisions;
      ask.versionKept = false;
      Assert.isTrue(SetupMatchController.updateToMatchSetup(draftId, ask).kept);
      Test.stopTest();
      Assert.areEqual(
        new List<String>{ ',,2', ',1,', ',3,' },
        marksOf(draftId)
      );
    }
  }

  // LOCK-5.6: what a line says of each kind of mark.
  @IsTest
  static void aLineSaysWhatAMarkMeans() {
    SetupMatchLines lines = new SetupMatchLines(null, null, null);
    Assert.areEqual(
      'Cleared by hand',
      lines.withLock('Open', new Set<String>{ SetupMatchChoices.CLEARED })
    );
    Assert.areEqual(
      'Swim (Locked)',
      lines.withLock(
        'Swim',
        new Set<String>{ SetupMatchChoices.LOCKED, SetupMatchChoices.BY_HAND }
      )
    );
  }
}
