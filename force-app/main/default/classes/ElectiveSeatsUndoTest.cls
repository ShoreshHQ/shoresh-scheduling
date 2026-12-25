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

  // ELECT-5.16
  @IsTest
  static void aMoveTakenBackIsTheOldSeatAndItsLock() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      LinkedChoice__c both = camp.dramaBothDays('All', null);
      ElectiveSeats.RunView view = camp.assign(camp.firstAsSet(1, both.Id));
      Assignment__c before = camp.mondaySeat(0);

      Test.startTest();
      view = camp.move(view.revision, 0, 'Archery');
      Assignment__c moved = camp.mondaySeat(0);
      Decimal movedAt = view.revision;
      view = putBack(camp, view.revision, before);
      Assignment__c undone = camp.mondaySeat(0);
      Assert.areEqual(movedAt + 1, view.revision, 'One save');
      Assert.areEqual(before.Id, undone.Id);
      Assert.areEqual(camp.ids.get('o:Drama'), undone.Offering__c);
      Assert.areEqual(both.Id, undone.LinkedChoice__c, 'Its set again');
      Assert.isFalse(undone.Locked__c || undone.ByHand__c);

      view = putBack(camp, view.revision, moved);
      Test.stopTest();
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

      Test.startTest();
      view = camp.move(view.revision, 0, 'Archery');
      Assignment__c moved = camp.mondaySeat(0);
      view = camp.unlockSeat(view.revision, 0);
      Assert.isFalse(camp.mondaySeat(0).ByHand__c);
      view = putBack(camp, view.revision, moved);
      Assignment__c seat = camp.mondaySeat(0);
      Assert.isTrue(seat.Locked__c && seat.ByHand__c, 'By hand as before');

      // By hand only while it is locked.
      moved.Locked__c = false;
      putBack(camp, view.revision, moved);
      Test.stopTest();
      seat = camp.mondaySeat(0);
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
      Assignment__c placed = camp.mondaySeat(0);
      view = putBack(camp, view.revision, null);
      Assert.areEqual(0, view.seats.size());
      Assert.areEqual(
        'That seat is no longer there. Reload the page.',
        refusalOf(camp, view.revision, null)
      );
      putBack(camp, view.revision, placed);
      Test.stopTest();
      Assignment__c again = camp.mondaySeat(0);
      Assert.areEqual(camp.ids.get('o:Archery'), again.Offering__c);
      Assert.isTrue(again.Locked__c && again.ByHand__c);
    }
  }

  // ELECT-5.16
  @IsTest
  static void aSeatIsNotPutBackOverALaterChangeOrIntoALinkedChoiceThatIsNotItsOwn() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      LinkedChoice__c both = camp.dramaBothDays('All', null);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      Assignment__c before = camp.mondaySeat(0);

      Test.startTest();
      view = camp.move(view.revision, 0, 'Archery');
      Assert.areEqual(
        'These seats have changed since you opened them. Reload the page to see them.',
        refusalOf(camp, view.revision - 1, before)
      );
      Assignment__c wrong = camp.mondaySeat(1);
      wrong.Offering__c = camp.ids.get('o:Drama');
      wrong.LinkedChoice__c = both.Id;
      // For nobody now.
      both.AppliesTo__c = 'OnlyThese';
      Database.update(both, AccessLevel.USER_MODE);
      String refusal = refusalOf(camp, view.revision, wrong);
      Test.stopTest();

      Assert.isTrue(refusal.contains('doesn\'t match it'), refusal);
      Assignment__c seat = camp.mondaySeat(0);
      Assert.areEqual(camp.ids.get('o:Archery'), seat.Offering__c);
      Assert.isTrue(seat.Locked__c, 'Nothing changed');
    }
  }
}
