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

  @IsTest
  static void anotherSetsClosedElectiveAtTheSamePlaceTakesNoRoom() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(1);
      Location__c range = new Location__c(
        Season__c = camp.ids.get('Season'),
        Name = 'Range',
        GroupsThatFit__c = 1
      );
      Database.insert(range, AccessLevel.USER_MODE);
      Activity__c fencing = TestData.activity(
        camp.ids.get('Season'),
        'Fencing',
        range.Id
      );
      Database.insert(fencing, AccessLevel.USER_MODE);
      Database.update(
        new Activity__c(Id = camp.ids.get('Archery'), Location__c = range.Id),
        AccessLevel.USER_MODE
      );
      ElectiveSet__c other = new ElectiveSet__c(
        Season__c = camp.ids.get('Season'),
        Name = 'Other'
      );
      Database.insert(other, AccessLevel.USER_MODE);
      Database.insert(
        new Offering__c(
          ElectiveSet__c = other.Id,
          Activity__c = fencing.Id,
          NoSeatLimit__c = true
        ),
        AccessLevel.USER_MODE
      );
      // Group A holds Chugim (Archery at the Range), Group B the other set (Fencing there).
      Date monday = Date.newInstance(2026, 6, 29);
      List<ScheduleDaySaves.DaySave> days = new List<ScheduleDaySaves.DaySave>();
      for (Date day : new List<Date>{ monday, monday.addDays(1) }) {
        ScheduleGrid grid = camp.grid(new List<String>{ '1,', '2,' });
        grid.items.add(new ScheduleGrid.Item('E', other.Id, 'Other'));
        days.add(new ScheduleDaySaves.DaySave(day, grid, null));
      }
      ScheduleDaySaves.write(camp.scheduleId, days);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      String refusal;
      try {
        ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      } catch (AuraHandledException e) {
        refusal = e.getMessage();
      }
      Assert.isTrue(
        refusal != null &&
        refusal.startsWith('Double-booked on the schedule (Range'),
        'Two electives on a range that fits one: ' + refusal
      );

      close(camp.ids.get('Week 1'), fencing.Id);
      view = ElectiveSeatsController.openRun(camp.runId);
      view = ElectiveSeatsController.finalizeRun(camp.runId, view.revision);

      Assert.areEqual('Final', view.run.status);
    }
  }

  @IsTest
  static void aFinalRunKeepsItsRostersWhateverIsClosedAfterwards() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      view = ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      Integer seated = view.seats.size();
      Assert.areEqual(4, seated);

      close(camp.ids.get('Week 1'), camp.ids.get('Drama'));
      ElectiveSeats.RunView later = ElectiveSeatsController.openRun(camp.runId);

      Assert.areEqual('Final', later.run.status);
      Assert.areEqual(seated, later.seats.size());
      Assert.isTrue(
        later.times[0].offeringIds.contains(camp.ids.get('o:Drama')),
        'as finalized'
      );
    }
  }
}
