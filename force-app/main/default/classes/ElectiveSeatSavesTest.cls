/**
 * Assign seats' save on the screen's door (ElectiveSeatsController.assignSeats; ElectiveSeatSaves):
 * what did not run is kept only when it names a time and an activity of the run (ELECT-6.1); a
 * day of the schedule it can't read refuses Assign, said (CORE-6.19); a request without its run is
 * refused with a support code (CORE-6.15). On ElectiveSeatsCamp's synthetic camp, made by a
 * scheduler inside the same runAs.
 */
@IsTest
private class ElectiveSeatSavesTest {
  private static ElectiveSeatSaves.DroppedIn dropped(
    String atTime,
    Id activityId,
    Integer had
  ) {
    ElectiveSeatSaves.DroppedIn each = new ElectiveSeatSaves.DroppedIn();
    each.t = atTime;
    each.a = activityId;
    each.h = had;
    each.m = 3;
    return each;
  }

  // ELECT-6.1: what did not run is kept as sent when it names a time and an activity of this run,
  // with what it had and needed; the rest is left out.
  @IsTest
  static void whatDidNotRunIsKeptOnlyWhenItIsThisRuns() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);
      ElectiveSeats.RunView before = ElectiveSeatsController.openRun(
        camp.runId
      );
      String monday = before.times[0].key;
      ElectiveSeatSaves.DroppedIn kept = dropped(
        monday,
        camp.ids.get('Pottery'),
        1
      );
      ElectiveSeatSaves.AssignRequest request = camp.everyoneInDrama(
        before.revision
      );
      request.dropped = new List<ElectiveSeatSaves.DroppedIn>{
        kept,
        dropped('no such time', camp.ids.get('Pottery'), 1),
        dropped(monday, camp.ids.get('Archery'), null)
      };
      Test.startTest();
      ElectiveSeats.RunView after = camp.assign(request);
      Test.stopTest();
      Assert.areEqual(8, after.seats.size());
      Assert.areEqual(
        JSON.serialize(new List<ElectiveSeatSaves.DroppedIn>{ kept }, true),
        after.dropped
      );
    }
  }

  // CORE-6.19: a day of the run's schedule that can't be read refuses Assign, saying so; nothing
  // is assigned.
  @IsTest
  static void aDayThatCantBeReadRefusesAssign() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);
      Decimal revision = ElectiveSeatsController.openRun(camp.runId).revision;
      List<ScheduleDay__c> days = [
        SELECT Id
        FROM ScheduleDay__c
        WHERE Schedule__c = :camp.scheduleId
        WITH USER_MODE
        ORDER BY Date__c
        LIMIT 1
      ];
      days[0].Grid__c = 'not a grid';
      Database.update(days, AccessLevel.SYSTEM_MODE);
      String refusal;
      Test.startTest();
      try {
        camp.assign(camp.everyoneInDrama(revision));
      } catch (AuraHandledException e) {
        refusal = e.getMessage();
      }
      Test.stopTest();
      Assert.isNotNull(refusal, 'Refused');
      Assert.isTrue(
        refusal.startsWith('A day of the schedule could not be read ('),
        refusal
      );
      Assert.isTrue(refusal.endsWith('so no seats were assigned.'), refusal);
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Assignment__c WHERE ElectiveRun__c = :camp.runId]
      );
    }
  }

  // CORE-6.15: a request without its run can't be used: refused with a support code.
  @IsTest
  static void aRequestWithoutItsRunIsRefusedWithASupportCode() {
    System.runAs(TestData.scheduler()) {
      String refusal;
      Test.startTest();
      try {
        ElectiveSeatsController.assignSeats('{"seats": []}');
      } catch (AuraHandledException e) {
        refusal = e.getMessage();
      }
      Test.stopTest();
      Assert.isNotNull(refusal, 'Refused');
      Assert.isTrue(
        refusal.startsWith('The seats could not be sent. Try again.'),
        refusal
      );
      Assert.isTrue(refusal.contains('For support: '), refusal);
    }
  }

  // CORE-6.22: a new seat is held by its values until it is written (ElectiveSeatDifference,
  // HeldRows): made a record again, it has every field ElectiveSeatChecks.newSeat set, each with
  // the same value, so none is dropped or swapped.
  @IsTest
  static void aNewSeatHeldByItsValuesIsWrittenAsNewSeatMadeIt() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);
      ElectiveRunState state = new ElectiveRunState(camp.runId);
      ElectiveSeatSaves.SeatIn sent = camp.everyoneInDrama(null).seats[0];
      Assignment__c made = ElectiveSeatChecks.newSeat(
        state,
        sent,
        ElectiveSeatChecks.offeredAt(state, sent)
      );
      ElectiveSeatDifference difference = new ElectiveSeatDifference(state);
      difference.add(made);
      Assert.areEqual(1, difference.inserts.size());
      Map<String, Object> written = difference.inserts.get(0)
        .getPopulatedFieldsAsMap();
      Map<String, Object> given = made.getPopulatedFieldsAsMap();
      for (String field : given.keySet()) {
        Assert.isTrue(written.containsKey(field), field + ' was dropped');
        Assert.areEqual(given.get(field), written.get(field), field);
      }
    }
  }
}
