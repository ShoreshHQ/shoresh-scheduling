/**
 * A closed elective in the seats screen's own reads and checks (ELECT-4.13; CLOSE-4.2, 4.4): the
 * run opened with an activity closed in its week, another week's closure, a place that takes no room
 * once its elective is closed, and a final run that keeps its rosters. Every test acts as a scheduler
 * with only the Shoresh Scheduler permission set and makes its records inside the same runAs. Names
 * and numbers are made up.
 */
@IsTest
private class ElectiveClosedElectivesTest {
  private static void close(Id weekId, Id activityId) {
    Database.insert(
      new WeekException__c(Week__c = weekId, Activity__c = activityId),
      AccessLevel.SYSTEM_MODE
    );
  }

  @IsTest
  static void aClosedActivityIsOfferedAtNoTimeAndOthersStay() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);
      close(camp.ids.get('Week 1'), camp.ids.get('Archery'));

      Test.startTest();
      ElectiveSeats.RunView view = ElectiveSeatsController.openRun(camp.runId);
      Test.stopTest();

      for (ElectivePeriod at : view.times) {
        Assert.areEqual(2, at.offeringIds.size(), 'Drama and Pottery remain');
        Assert.isFalse(at.offeringIds.contains(camp.ids.get('o:Archery')));
      }
    }
  }

  @IsTest
  static void anotherWeeksClosureDoesNotCount() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);
      close(camp.ids.get('Week 2'), camp.ids.get('Archery'));

      ElectiveSeats.RunView view = ElectiveSeatsController.openRun(camp.runId);

      Assert.areEqual(3, view.times[0].offeringIds.size());
      Assert.isTrue(
        view.times[0].offeringIds.contains(camp.ids.get('o:Archery'))
      );
    }
  }

  @IsTest
  static void aClosedElectiveTakesNoRoomAtItsPlaceWhenFinalizing() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      Division__c seniors = TestData.division(camp.ids.get('Main'), 'Seniors');
      Database.update(
        new Group__c(Id = camp.ids.get('Group B'), Division__c = seniors.Id),
        AccessLevel.USER_MODE
      );
      Location__c range = new Location__c(
        Season__c = camp.ids.get('Season'),
        Name = 'Range',
        GroupsThatFit__c = 1
      );
      Database.insert(range, AccessLevel.USER_MODE);
      Database.update(
        new Activity__c(Id = camp.ids.get('Archery'), Location__c = range.Id),
        AccessLevel.USER_MODE
      );
      // Both divisions take Archery then, on a range that fits one: refused while it is open.
      close(camp.ids.get('Week 1'), camp.ids.get('Archery'));
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));

      view = ElectiveSeatsController.finalizeRun(camp.runId, view.revision);

      Assert.areEqual('Final', view.run.status);
    }
  }

  // ELECT-4.13: a locked hand move into something closed is no lock: Assign seats the camper again,
  // unlocked, and every other seat stays the very row it was.
  @IsTest
  static void aLockedSeatInSomethingClosedIsSeatedAgainUnlocked() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(3);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      view = camp.move(view.revision, 0, 'Archery');
      Id other = camp.mondaySeat(1).Id;
      close(camp.ids.get('Week 1'), camp.ids.get('Archery'));
      view = ElectiveSeatsController.openRun(camp.runId);
      Assert.areEqual(
        new List<Id>{ camp.ids.get('o:Archery') },
        view.closedOfferingIds
      );

      ElectiveSeatSaves.AssignRequest again = camp.everyoneInDrama(
        view.revision
      );
      again.seats[0] = camp.seat(0, Date.newInstance(2026, 6, 29), 'Pottery');
      view = camp.assign(again);

      Assignment__c placed = camp.mondaySeat(0);
      Assert.areEqual(camp.ids.get('o:Pottery'), placed.Offering__c);
      Assert.isFalse(placed.Locked__c || placed.ByHand__c, 'unlocked');
      Assert.areEqual(other, camp.mondaySeat(1).Id, 'nobody else moved');
      Assert.areEqual(6, view.seats.size());
    }
  }

  // ELECT-4.13: Finalize is refused while a draft seat is in something closed, in these words.
  @IsTest
  static void finalizeIsRefusedWhileADraftSeatIsInSomethingClosed() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      close(camp.ids.get('Week 1'), camp.ids.get('Drama'));
      view = ElectiveSeatsController.openRun(camp.runId);
      String refusal;
      try {
        ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      } catch (AuraHandledException e) {
        refusal = e.getMessage();
      }
      Assert.isNotNull(refusal);
      Assert.isTrue(
        refusal.contains('no longer fits: Drama is closed that week.'),
        refusal
      );
      Assert.isTrue(
        refusal.endsWith('Move it, or assign again, then finalize.'),
        refusal
      );
    }
  }

  @IsTest
  static void aFinalRunKeepsItsRostersWhateverIsClosedAfterwards() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      view = ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      Integer seated = view.seats.size();
      Assert.areEqual(8, seated, 'four campers, two days');

      close(camp.ids.get('Week 1'), camp.ids.get('Drama'));
      ElectiveSeats.RunView later = ElectiveSeatsController.openRun(camp.runId);

      Assert.areEqual('Final', later.run.status);
      Assert.isTrue(later.scheduleChanged, 'it says it is out of date');
      Assert.areEqual(seated, later.seats.size());
      Assert.isTrue(
        later.times[0].offeringIds.contains(camp.ids.get('o:Drama')),
        'as finalized'
      );
    }
  }
}
