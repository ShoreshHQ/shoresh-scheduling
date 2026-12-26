/**
 * Undo and Redo for elective seats (ELECT-5.16): a seat moved or locked by hand put back as it was,
 * its lock with it, or taken away again, and what refuses it. Every test acts as a scheduler with
 * only the Shoresh Scheduler permission set and makes its records inside the same runAs. Names and
 * numbers are made up.
 */
@IsTest
private class ElectiveSeatsUndoTest {
  private static final Date MONDAY = Date.newInstance(2026, 6, 29);

  /** Undo (or Redo): the first camper's Monday seat as it was, or none (before is null). */
  private static ElectiveSeats.RunView putBack(
    ElectiveSeatsCamp camp,
    Decimal revision,
    Assignment__c before
  ) {
    ElectiveSeatChange.ChangeRequest request = new ElectiveSeatChange.ChangeRequest();
    request.runId = camp.runId;
    request.revision = revision;
    request.camperId = camp.campers[0];
    request.day = MONDAY;
    request.blockId = camp.ids.get('Period 1');
    request.putBack = new ElectiveSeatPutBack();
    if (before != null) {
      request.putBack.offeringId = before.Offering__c;
      request.putBack.locked = before.Locked__c;
      request.putBack.byHand = before.ByHand__c;
      request.putBack.linkedChoiceId = before.LinkedChoice__c;
    }
    return ElectiveSeatsController.changeSeat(JSON.serialize(request));
  }

  /** What putting the first camper's Monday seat back is refused with. */
  private static String refusalOf(
    ElectiveSeatsCamp camp,
    Decimal revision,
    Assignment__c before
  ) {
    try {
      putBack(camp, revision, before);
    } catch (AuraHandledException e) {
      return e.getMessage();
    }
    Assert.fail('Refused');
    return null;
  }

  /**
   * Ends the requests under test, with room left: a test holds at most two saves, so a query added
   * to one save can't fail a test here on the limit.
   */
  private static void stopWithRoom() {
    Integer queries = Limits.getQueries();
    Test.stopTest();
    Assert.isTrue(queries <= 60, 'Queries: ' + queries);
  }

  // ELECT-5.16
  @IsTest
  static void aMoveTakenBackIsTheOldSeatAndItsLock() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      LinkedChoice__c both = camp.dramaBothDays('All', null);
      ElectiveSeats.RunView view = camp.assign(camp.firstAsSet(1, both.Id));
      Assignment__c before = camp.mondaySeat(0);

      Test.startTest();
      Decimal movedAt = camp.move(view.revision, 0, 'Archery').revision;
      view = putBack(camp, movedAt, before);
      stopWithRoom();
      Assignment__c undone = camp.mondaySeat(0);
      Assert.areEqual(movedAt + 1, view.revision, 'One save');
      Assert.areEqual(before.Id, undone.Id);
      Assert.areEqual(camp.ids.get('o:Drama'), undone.Offering__c);
      Assert.areEqual(both.Id, undone.LinkedChoice__c, 'Its set again');
      Assert.isFalse(undone.Locked__c || undone.ByHand__c);
    }
  }

  // ELECT-5.16
  @IsTest
  static void aMoveMadeAgainIsTheNewSeatAndItsLock() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      LinkedChoice__c both = camp.dramaBothDays('All', null);
      ElectiveSeats.RunView view = camp.assign(camp.firstAsSet(1, both.Id));
      Assignment__c before = camp.mondaySeat(0);
      view = camp.move(view.revision, 0, 'Archery');
      Assignment__c moved = camp.mondaySeat(0);

      Test.startTest();
      view = putBack(camp, view.revision, before);
      putBack(camp, view.revision, moved);
      stopWithRoom();
      Assignment__c redone = camp.mondaySeat(0);
      Assert.areEqual(camp.ids.get('o:Archery'), redone.Offering__c);
      Assert.isNull(redone.LinkedChoice__c);
      Assert.isTrue(redone.Locked__c && redone.ByHand__c);
    }
  }

  // ELECT-5.16
  @IsTest
  static void aLockTakenBackIsAsItWas() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      view = camp.move(view.revision, 0, 'Archery');
      Assignment__c moved = camp.mondaySeat(0);

      Test.startTest();
      view = camp.unlockSeat(view.revision, 0);
      Assert.isFalse(camp.mondaySeat(0).ByHand__c);
      putBack(camp, view.revision, moved);
      stopWithRoom();
      Assignment__c seat = camp.mondaySeat(0);
      Assert.isTrue(seat.Locked__c && seat.ByHand__c, 'By hand as before');
    }
  }

  // ELECT-5.16: a padlock alone is not a move by hand, before or after.
  @IsTest
  static void anUnlockTakenBackIsThePadlockAlone() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      view = camp.lockSeat(view.revision, 0);
      Assignment__c padlocked = camp.mondaySeat(0);
      Assert.isTrue(padlocked.Locked__c && !padlocked.ByHand__c);

      Test.startTest();
      view = camp.unlockSeat(view.revision, 0);
      Assert.isFalse(camp.mondaySeat(0).Locked__c);
      putBack(camp, view.revision, padlocked);
      stopWithRoom();
      Assignment__c seat = camp.mondaySeat(0);
      Assert.isTrue(seat.Locked__c, 'Locked as before');
      Assert.isFalse(seat.ByHand__c, 'Not by hand, as before');
    }
  }

  // ELECT-5.16: by hand only while it is locked.
  @IsTest
  static void aSeatPutBackUnlockedIsNotByHand() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      view = camp.move(view.revision, 0, 'Archery');
      Assignment__c moved = camp.mondaySeat(0);
      moved.Locked__c = false;

      Test.startTest();
      putBack(camp, view.revision, moved);
      stopWithRoom();
      Assignment__c seat = camp.mondaySeat(0);
      Assert.isFalse(seat.Locked__c || seat.ByHand__c);
    }
  }

  // ELECT-5.16
  @IsTest
  static void aCamperWhoHadNoSeatHasNoneAgain() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(1);

      Test.startTest();
      ElectiveSeats.RunView view = camp.move(1, 0, 'Archery');
      view = putBack(camp, view.revision, null);
      stopWithRoom();
      Assert.areEqual(0, view.seats.size());
    }
  }

  // ELECT-5.16
  @IsTest
  static void aSeatTakenAwayIsPutBackAndIsNotTakenAwayTwice() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(1);
      ElectiveSeats.RunView view = camp.move(1, 0, 'Archery');
      Assignment__c placed = camp.mondaySeat(0);
      view = putBack(camp, view.revision, null);

      Test.startTest();
      Assert.areEqual(
        'That seat is no longer there. Reload the page.',
        refusalOf(camp, view.revision, null)
      );
      putBack(camp, view.revision, placed);
      stopWithRoom();
      Assignment__c again = camp.mondaySeat(0);
      Assert.areEqual(camp.ids.get('o:Archery'), again.Offering__c);
      Assert.isTrue(again.Locked__c && again.ByHand__c);
    }
  }

  // ELECT-5.16
  @IsTest
  static void aSeatIsNotPutBackOverALaterChange() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      Assignment__c before = camp.mondaySeat(0);

      Test.startTest();
      view = camp.move(view.revision, 0, 'Archery');
      Assert.areEqual(
        'These seats have changed since you opened them. Reload the page to see them.',
        refusalOf(camp, view.revision - 1, before)
      );
      stopWithRoom();
      assertStillInArchery(camp);
    }
  }

  // ELECT-5.16
  @IsTest
  static void aSeatIsNotPutBackIntoALinkedChoiceThatIsNotItsOwn() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      LinkedChoice__c both = camp.dramaBothDays('All', null);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      Assignment__c wrong = camp.mondaySeat(0);
      wrong.LinkedChoice__c = both.Id;
      view = camp.move(view.revision, 0, 'Archery');
      // For nobody now.
      Database.update(
        new LinkedChoice__c(Id = both.Id, AppliesTo__c = 'OnlyThese'),
        AccessLevel.USER_MODE
      );

      Test.startTest();
      String refusal = refusalOf(camp, view.revision, wrong);
      stopWithRoom();
      Assert.isTrue(refusal.contains('doesn\'t match it'), refusal);
      assertStillInArchery(camp);
    }
  }

  // ELECT-5.16, ELECT-4.13: back to an elective closed that week since is refused, and nothing changes.
  @IsTest
  static void aSeatIsNotPutBackIntoSomethingClosedThatWeek() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      Assignment__c before = camp.mondaySeat(0);
      view = camp.move(view.revision, 0, 'Archery');
      Database.insert(
        new WeekException__c(
          Week__c = camp.ids.get('Week 1'),
          Activity__c = camp.ids.get('Drama')
        ),
        AccessLevel.SYSTEM_MODE
      );

      Test.startTest();
      String refusal = refusalOf(camp, view.revision, before);
      stopWithRoom();
      Assert.isNotNull(refusal);
      assertStillInArchery(camp);
    }
  }

  private static void assertStillInArchery(ElectiveSeatsCamp camp) {
    Assignment__c seat = camp.mondaySeat(0);
    Assert.areEqual(camp.ids.get('o:Archery'), seat.Offering__c);
    Assert.isTrue(seat.Locked__c, 'Nothing changed');
  }
}
