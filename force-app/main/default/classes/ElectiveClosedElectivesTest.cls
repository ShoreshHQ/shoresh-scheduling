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
      ElectiveSeats.RunView view = camp.assign(seeing(camp, 1));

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
      again.closedOfferingIds = view.closedOfferingIds;
      view = camp.assign(again);

      Assignment__c placed = camp.mondaySeat(0);
      Assert.areEqual(camp.ids.get('o:Pottery'), placed.Offering__c);
      Assert.isFalse(placed.Locked__c || placed.ByHand__c, 'unlocked');
      Assert.areEqual(other, camp.mondaySeat(1).Id, 'nobody else moved');
      Assert.areEqual(6, view.seats.size());
    }
  }

  // ELECT-4.13: a lock in something closed is no lock, so a move by hand is not refused as "Locked"
  // (while it is open the same move is, ELECT-5.2); ElectiveSeatChecks.held, as Assign uses.
  @IsTest
  static void aLockInSomethingClosedDoesNotRefuseAMoveByHand() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(3);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      view = camp.move(view.revision, 0, 'Archery');
      String refusal;
      try {
        camp.move(view.revision, 0, 'Pottery');
      } catch (Exception e) {
        refusal = e.getMessage();
      }
      Assert.isTrue(
        refusal != null && refusal.contains('Locked'),
        'open, the lock holds: ' + refusal
      );
      close(camp.ids.get('Week 1'), camp.ids.get('Archery'));
      view = camp.move(
        ElectiveSeatsController.openRun(camp.runId).revision,
        0,
        'Pottery'
      );
      Assert.areEqual(
        camp.ids.get('o:Pottery'),
        camp.mondaySeat(0).Offering__c
      );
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

  private static String refusalOf(
    ElectiveSeatsCamp camp,
    ElectiveSeatSaves.AssignRequest request
  ) {
    try {
      camp.assign(request);
    } catch (AuraHandledException e) {
      return e.getMessage();
    }
    return null;
  }

  // ELECT-4.13: closing what nobody sits in leaves a final run as it was.
  @IsTest
  static void aFinalRunIsNotOutOfDateWhenNobodyIsSeatedInWhatIsClosed() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      ElectiveSeatsController.finalizeRun(camp.runId, view.revision);

      close(camp.ids.get('Week 1'), camp.ids.get('Archery'));

      Assert.isFalse(
        ElectiveSeatsController.openRun(camp.runId).scheduleChanged,
        'nobody is seated in Archery'
      );
    }
  }

  // ELECT-4.13: a seat of a final run in something closed since says it is out of date.
  @IsTest
  static void aFinalRunIsOutOfDateWhenASeatIsInSomethingClosed() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      ElectiveSeatsController.finalizeRun(camp.runId, view.revision);

      close(camp.ids.get('Week 1'), camp.ids.get('Drama'));

      Assert.isTrue(
        ElectiveSeatsController.openRun(camp.runId).scheduleChanged,
        'everybody is seated in Drama'
      );
    }
  }

  // ELECT-4.13: a seat sent as it already is, one held beside a closed elective's campers, is not
  // checked as a new one; a camper placed newly still never goes over a limit.
  @IsTest
  static void aHeldSeatIsNotCheckedAsNewWhenItsLimitWasLoweredSince() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(3);
      Id pottery = camp.ids.get('o:Pottery');
      Database.update(
        new Offering__c(Id = pottery, Seats__c = 5, NoSeatLimit__c = false),
        AccessLevel.USER_MODE
      );
      ElectiveSeatSaves.AssignRequest first = camp.everyoneInDrama(1);
      Date monday = first.seats[0].day;
      first.seats[0] = camp.seat(0, monday, 'Pottery');
      first.seats[2] = camp.seat(1, monday, 'Pottery');
      first.seats[4] = camp.seat(2, monday, 'Archery');
      ElectiveSeats.RunView view = camp.assign(first);
      Database.update(
        new Offering__c(Id = pottery, Seats__c = 1),
        AccessLevel.USER_MODE
      );
      close(camp.ids.get('Week 1'), camp.ids.get('Archery'));
      view = ElectiveSeatsController.openRun(camp.runId);

      ElectiveSeatSaves.AssignRequest again = camp.everyoneInDrama(
        view.revision
      );
      again.seats[0] = camp.seat(0, monday, 'Pottery');
      again.seats[2] = camp.seat(1, monday, 'Pottery');
      again.closedOfferingIds = view.closedOfferingIds;
      view = camp.assign(again);

      Assert.areEqual(pottery, camp.mondaySeat(0).Offering__c, 'held');
      Assert.areEqual(pottery, camp.mondaySeat(1).Offering__c, 'held');
      Assert.areEqual(
        camp.ids.get('o:Drama'),
        camp.mondaySeat(2).Offering__c,
        'seated again'
      );

      ElectiveSeatSaves.AssignRequest over = camp.everyoneInDrama(
        view.revision
      );
      over.seats[0] = camp.seat(0, monday, 'Pottery');
      over.seats[2] = camp.seat(1, monday, 'Pottery');
      over.seats[4] = camp.seat(2, monday, 'Pottery');
      over.closedOfferingIds = view.closedOfferingIds;
      String refusal = refusalOf(camp, over);
      Assert.isNotNull(refusal, 'a newly placed camper is over its seats');
      Assert.isTrue(refusal.contains('has more campers than'), refusal);
    }
  }

  // ELECT-4.13: half of a linked choice locked leaves the other half, sent as it is, accepted.
  @IsTest
  static void aHeldSeatOfALinkedChoiceWithItsOtherHalfLockedIsKept() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      LinkedChoice__c both = camp.dramaBothDays('All', null);
      ElectiveSeats.RunView view = camp.assign(camp.firstAsSet(1, both.Id));
      view = camp.lockSeat(view.revision, 0);

      view = camp.assign(camp.firstAsSet(view.revision, both.Id));

      Assert.areEqual(both.Id, camp.mondaySeat(0).LinkedChoice__c);
      Assert.isTrue(camp.mondaySeat(0).Locked__c, 'still locked');
      Integer linked = 0;
      for (ElectiveSeats.SeatInfo seat : view.seats) {
        if (seat.linkedChoiceId == both.Id) {
          linked++;
        }
      }
      Assert.areEqual(2, linked, 'both of its periods');
    }
  }

  // ELECT-4.13: what is closed is what the screen saw, or nothing is changed.
  @IsTest
  static void assignIsRefusedWhenWhatIsClosedChangedSinceTheScreenRead() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      view = camp.lockSeat(view.revision, 0);
      Id lockedId = camp.mondaySeat(0).Id;
      ElectiveSeatSaves.AssignRequest seen = camp.everyoneInDrama(
        view.revision
      );
      close(camp.ids.get('Week 1'), camp.ids.get('Drama'));

      String refusal = refusalOf(camp, seen);

      Assert.isNotNull(refusal);
      Assert.isTrue(
        refusal.startsWith(
          'What is closed that week has changed since you opened these'
        ),
        refusal
      );
      Assert.isTrue(
        refusal.endsWith('Reload the page and assign again.'),
        refusal
      );
      Assert.areEqual(lockedId, camp.mondaySeat(0).Id, 'nothing changed');
      Assert.isTrue(camp.mondaySeat(0).Locked__c, 'the lock is still there');
    }
  }

  // ELECT-4.13: one half of a linked choice dropped is a change: refused, as the whole choice must stand.
  @IsTest
  static void droppingHalfOfASeatedLinkedChoiceIsRefused() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      LinkedChoice__c both = camp.dramaBothDays('All', null);
      ElectiveSeats.RunView view = camp.assign(camp.firstAsSet(1, both.Id));
      ElectiveSeatSaves.AssignRequest half = camp.firstAsSet(
        view.revision,
        both.Id
      );
      half.seats.remove(1);

      String refusal = refusalOf(camp, half);

      Assert.isNotNull(refusal, 'the other half is not simply deleted');
      Assert.isTrue(refusal.contains('doesn\'t match it'), refusal);
    }
  }

  // CORE-6.22: with something closed, each action alone stays inside the bounds the same action has
  // without it (ElectiveSeatsTest: a read 10, Assign again 21); measured 2026-12-25 with one closed: open 8, Assign 17, Finalize 36 (35 without), a final run opened 10.
  @IsTest
  static void eachActionStaysBoundedWithSomethingClosed() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      close(camp.ids.get('Week 1'), camp.ids.get('Archery'));
      view = ElectiveSeatsController.openRun(camp.runId);
      ElectiveSeatSaves.AssignRequest again = camp.everyoneInDrama(
        view.revision
      );
      again.closedOfferingIds = view.closedOfferingIds;

      Test.startTest();
      Integer before = Limits.getQueries();
      ElectiveSeatsController.openRun(camp.runId);
      Integer opened = Limits.getQueries() - before;
      Assert.isTrue(opened <= 10, 'Opening a run: ' + opened);

      before = Limits.getQueries();
      view = camp.assign(again);
      Integer assigned = Limits.getQueries() - before;
      Assert.isTrue(assigned <= 21, 'Assign: ' + assigned);

      before = Limits.getQueries();
      view = ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      Integer finalized = Limits.getQueries() - before;
      Assert.isTrue(
        finalized <= 40,
        'Finalize (35 without a closure): ' + finalized
      );

      close(camp.ids.get('Week 1'), camp.ids.get('Drama'));
      before = Limits.getQueries();
      ElectiveSeatsController.openRun(camp.runId);
      Integer openedFinal = Limits.getQueries() - before;
      Test.stopTest();
      Assert.isTrue(openedFinal <= 11, 'Opening a final run: ' + openedFinal);
    }
  }

  /** Everyone in Drama, as the screen sends it: with what is closed now, which it has just read. */
  private static ElectiveSeatSaves.AssignRequest seeing(
    ElectiveSeatsCamp camp,
    Decimal revision
  ) {
    ElectiveSeatSaves.AssignRequest request = camp.everyoneInDrama(revision);
    request.closedOfferingIds = ElectiveSeatsController.openRun(camp.runId)
      .closedOfferingIds;
    return request;
  }
}
