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
    System.runAs(ShoreshTestData.scheduler()) {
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
      GeneratedWeek.Save longer = GeneratedTestData.request(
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
}
