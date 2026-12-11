/**
 * The one lock gate (LockGate, LOCK-4.13) through Generated Schedule's own saves, as a scheduler
 * with the Shoresh Scheduler permission set. Camp and helpers: GeneratedTestData (Main runs Monday
 * to Thursday; Group A, Group B, Group C; Period 1 with Flagpole, Period 2, Lunch). The gate's
 * cases themselves, shared with the week editor: GeneratedEditLocksTest GATE_CASES.
 */
@IsTest
private class LockGateTest {
  // LOCK-4.13: a build never makes a locked placement longer (or shorter), as it never changes
  // a locked cell.
  @IsTest
  static void aBuildThatMakesALockedPlacementLongerIsRefused() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      GeneratedWeek.LockChange lock = new GeneratedWeek.LockChange();
      lock.action = GeneratedWeek.LOCK;
      lock.dateValue = GeneratedTestData.MONDAY;
      lock.groupId = ids.get('Group A');
      lock.blockId = ids.get('Period 2');
      GeneratedScheduleController.setLocks(
        draftId,
        new List<GeneratedWeek.LockChange>{ lock },
        WeekTickets.stamp(ScheduleDays.read(draftId))
      );
      Test.startTest();
      // Try another that carries Group A's locked Gym games on into its Lunch.
      GeneratedInputs.Inputs read = GeneratedTestData.inputs();
      GeneratedWeekSave longer = GeneratedTestData.request(
        read,
        GeneratedSaves.TRY_ANOTHER,
        2
      );
      GeneratedTestData.setCell(
        longer.days[0],
        GeneratedTestData.at(
          GeneratedTestData.GROUP_A,
          GeneratedTestData.LUNCH
        ),
        ScheduleGrid.CARRIES_ON
      );
      Assert.areEqual(
        'Group A · Monday · Period 2 is locked.',
        GeneratedTestData.refusal(longer)
      );
      Test.stopTest();
      Assert.areEqual(
        read.revision,
        WeekTickets.stamp(ScheduleDays.read(draftId))
      );
    }
  }

  // WEEK-6.21, DIV-1.4: the refusal names the cell as the screen does now.
  @IsTest
  static void aRefusalNamesTheCellAsItsScreenDoesNow() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      lockMonday(draftId, ids.get('Group A'), ids.get('Period 2'));
      Test.startTest();
      // Group C is in the week's other days only: the screen tells the two apart all week.
      ScheduleDays.DayGrid monday = ScheduleDays.read(draftId)[0];
      monday.grid.groups.remove(GeneratedTestData.GROUP_C);
      monday.grid.rows.remove(GeneratedTestData.GROUP_C);
      monday.grid.locks.remove(GeneratedTestData.GROUP_C);
      monday.grid.dropUnusedItems();
      ScheduleDaySaves.write(
        draftId,
        new List<ScheduleDaySaves.DaySave>{
          new ScheduleDaySaves.DaySave(monday.day, monday.grid, monday.revision)
        }
      );
      // Group A and Group B are in Juniors, Group C in Seniors.
      Database.update(
        new List<Group__c>{
          new Group__c(Id = ids.get('Group A'), Name = 'Bunk Nine'),
          new Group__c(Id = ids.get('Group C'), Name = 'Bunk Nine')
        },
        AccessLevel.SYSTEM_MODE
      );
      GeneratedWeekSave other = GeneratedTestData.request(
        GeneratedTestData.inputs(),
        GeneratedSaves.TRY_ANOTHER,
        2
      );
      GeneratedTestData.setCell(
        other.days[0],
        GeneratedTestData.at(
          GeneratedTestData.GROUP_A,
          GeneratedTestData.PERIOD_2
        ),
        ''
      );
      Assert.areEqual(
        'Bunk Nine (Juniors) · Monday · Period 2 is locked.',
        GeneratedTestData.refusal(other)
      );
      Test.stopTest();
    }
  }

  /** Locks one Monday cell, as the Lock menu does, from a screen that has the week as it is now. */
  private static void lockMonday(Id draftId, Id groupId, Id blockId) {
    GeneratedWeek.LockChange lock = new GeneratedWeek.LockChange();
    lock.action = GeneratedWeek.LOCK;
    lock.dateValue = GeneratedTestData.MONDAY;
    lock.groupId = groupId;
    lock.blockId = blockId;
    GeneratedScheduleController.setLocks(
      draftId,
      new List<GeneratedWeek.LockChange>{ lock },
      WeekTickets.stamp(ScheduleDays.read(draftId))
    );
  }

  /** One run of an edit on Group A's Monday, from a block, with what it saw and should hold. */
  private static SlotEdits.Run runAt(
    Id blockId,
    List<String> before,
    List<String> after
  ) {
    return SlotRunsTestData.edit(
        SlotRunsTestData.at(
          GeneratedTestData.MONDAY,
          GeneratedTestData.ids.get('Group A'),
          blockId
        ),
        before,
        after
      )
      .runs[0];
  }

  // LOCK-4.13, LOCK-4.4: a placement made longer while someone locked it since the screen looked
  // (previousLock not locked) is a conflict, so the screen names the lock, never a failed save.
  @IsTest
  static void makingLongerAPlacementLockedSinceIsAConflict() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      SlotRunsTestData.useBlocks(
        new List<Id>{
          ids.get('Period 1'),
          ids.get('Period 2'),
          ids.get('Lunch')
        }
      );
      Id draftId = GeneratedTestData.generated();
      String seen = WeekTickets.stamp(ScheduleDays.read(draftId));
      // Someone locks Group A's Gym games; the screen, not knowing, carries it on into Lunch.
      lockMonday(draftId, ids.get('Group A'), ids.get('Period 2'));
      SlotEdits.Edit longer = new SlotEdits.Edit();
      longer.runs = new List<SlotEdits.Run>{
        runAt(
          ids.get('Lunch'),
          new List<String>{ '' },
          new List<String>{ '^' + GeneratedTestData.a('Gym games') }
        )
      };
      longer.runs[0].locksBefore = new List<String>{ '' };
      longer.runs[0].previousLock = '';
      Test.startTest();
      SlotEdits.Result result = GeneratedTestData.handEdits(
        draftId,
        new List<SlotEdits.Edit>{ longer },
        seen
      );
      Test.stopTest();
      Assert.areEqual(new List<Integer>{ 0 }, result.conflicts);
      Assert.areEqual(
        '',
        GeneratedTestData.slots(draftId, GeneratedTestData.at(0, 0))[
          GeneratedTestData.LUNCH
        ]
      );
    }
  }

  // LOCK-4.13: a placement made longer over a lock the caller saw (previousLock) is refused in the
  // screen's words, nothing changed: never a conflict that trying again can't clear.
  @IsTest
  static void makingLongerAPlacementSeenLockedIsRefused() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      SlotRunsTestData.useBlocks(
        new List<Id>{
          ids.get('Period 1'),
          ids.get('Period 2'),
          ids.get('Lunch')
        }
      );
      Id draftId = GeneratedTestData.generated();
      lockMonday(draftId, ids.get('Group A'), ids.get('Period 2'));
      SlotEdits.Edit longer = new SlotEdits.Edit();
      longer.runs = new List<SlotEdits.Run>{
        runAt(
          ids.get('Lunch'),
          new List<String>{ '' },
          new List<String>{ '^' + GeneratedTestData.a('Gym games') }
        )
      };
      longer.runs[0].locksBefore = new List<String>{ '' };
      longer.runs[0].previousLock = ScheduleGridLocks.LOCKED;
      Test.startTest();
      String refused = GeneratedTestData.handEditRefusal(
        draftId,
        new List<SlotEdits.Edit>{ longer },
        WeekTickets.stamp(ScheduleDays.read(draftId))
      );
      Test.stopTest();
      Assert.areEqual('Group A · Monday · Period 2 is locked.', refused);
      Assert.areEqual(
        '',
        GeneratedTestData.slots(draftId, GeneratedTestData.at(0, 0))[
          GeneratedTestData.LUNCH
        ]
      );
    }
  }

  // LOCK-4.13: the gate judges the locks as they stood before the step, so a step whose first run
  // places (and so locks) a cell may change that cell again in a later run.
  @IsTest
  static void aStepMayChangeAgainACellItsOwnFirstRunLocked() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      SlotRunsTestData.useBlocks(
        new List<Id>{
          ids.get('Period 1'),
          ids.get('Period 2'),
          ids.get('Lunch')
        }
      );
      Id draftId = GeneratedTestData.generated();
      SlotEdits.Edit twice = new SlotEdits.Edit();
      SlotEdits.Run first = runAt(
        ids.get('Lunch'),
        new List<String>{ '' },
        new List<String>{ GeneratedTestData.a('Soccer') }
      );
      first.locksBefore = new List<String>{ '' };
      // The second run names the lock the first made, as the screen stamps it.
      SlotEdits.Run second = runAt(
        ids.get('Lunch'),
        new List<String>{ GeneratedTestData.a('Soccer') },
        new List<String>{ GeneratedTestData.a('Swim') }
      );
      second.locksBefore = new List<String>{ ScheduleGridLocks.LOCKED };
      twice.runs = new List<SlotEdits.Run>{ first, second };
      Test.startTest();
      SlotEdits.Result result = GeneratedTestData.handEdits(
        draftId,
        new List<SlotEdits.Edit>{ twice },
        WeekTickets.stamp(ScheduleDays.read(draftId))
      );
      Test.stopTest();
      Assert.isTrue(result.conflicts.isEmpty());
      ScheduleGrid monday = ScheduleDays.read(draftId)[0].grid;
      Assert.areEqual(
        GeneratedTestData.a('Swim'),
        SlotIds.ofRow(monday, GeneratedTestData.GROUP_A)[
          GeneratedTestData.LUNCH
        ]
      );
      Assert.isTrue(
        ScheduleGridLocks.isLocked(
          monday,
          GeneratedTestData.GROUP_A,
          GeneratedTestData.LUNCH
        )
      );
    }
  }

  // LOCK-4.13: Apply to other weeks' own save (WeekApplyPlan.save) goes by the gate too: a run
  // that would change a locked cell, as a planner mistake might send, is refused, nothing changed.
  @IsTest
  static void applyToOtherWeeksOwnSaveNeverChangesALockedCell() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      SlotRunsTestData.useBlocks(
        new List<Id>{
          ids.get('Period 1'),
          ids.get('Period 2'),
          ids.get('Lunch')
        }
      );
      Id draftId = GeneratedTestData.generated();
      lockMonday(draftId, ids.get('Group A'), ids.get('Period 2'));
      Schedule__c source = [
        SELECT Id, Origin__c, Week__r.Name, Program__c, Week__c
        FROM Schedule__c
        WHERE Id = :draftId
        WITH USER_MODE
      ];
      SlotEdits.Edit over = new SlotEdits.Edit();
      over.runs = new List<SlotEdits.Run>{
        runAt(
          ids.get('Period 2'),
          new List<String>{ GeneratedTestData.a('Gym games') },
          new List<String>{ GeneratedTestData.a('Soccer') }
        )
      };
      over.runs[0].locksBefore = new List<String>{ ScheduleGridLocks.LOCKED };
      Test.startTest();
      GeneratedSetup setup = new GeneratedSetup(
        source.Program__c,
        source.Week__c
      );
      Schedule__c draft = GeneratedDrafts.lockedToEdit(draftId);
      try {
        new WeekApplyPlan(setup, source, GeneratedDrafts.GENERATED)
          .save(
            draft,
            ScheduleDays.read(draftId),
            new List<SlotEdits.Edit>{ over }
          );
        Assert.fail('Apply never changes a locked cell');
      } catch (SchedulingException e) {
        Assert.areEqual(
          'Group A · Monday · Period 2 is locked.',
          e.getMessage()
        );
      }
      Test.stopTest();
      Assert.areEqual(
        GeneratedTestData.a('Gym games'),
        GeneratedTestData.slots(draftId, GeneratedTestData.at(0, 0))[
          GeneratedTestData.PERIOD_2
        ]
      );
    }
  }
}
