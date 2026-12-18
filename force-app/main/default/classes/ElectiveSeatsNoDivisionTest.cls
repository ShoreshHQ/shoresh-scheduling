/**
 * Elective seats for bunks in No division (Greg 2026-11-11; ELECT-4.10): bunks holding one set at
 * one time share one session and its seats, so their campers mix. As a scheduler with the Shoresh
 * Scheduler permission set; synthetic camp (ElectiveSeatsCamp).
 */
@IsTest
private class ElectiveSeatsNoDivisionTest {
  // ELECT-4.10
  @IsTest
  static void bunksInNoDivisionAtOneTimeShareOneSessionAndItsSeats() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);
      // Each bunk in No division: held alone in a record of its own (DIV-1.1).
      update as user new Division__c(
        Id = camp.ids.get('Juniors'),
        NoDivision__c = true
      );
      Division__c holding = new Division__c(
        Program__c = camp.ids.get('Main'),
        Name = 'Group B',
        NoDivision__c = true
      );
      insert as user holding;
      update as user new Group__c(
        Id = camp.ids.get('Group B'),
        Division__c = holding.Id
      );

      Test.startTest();
      ElectiveSeats.RunView view = ElectiveSeatsController.openRun(camp.runId);
      Test.stopTest();

      // Greg 2026-11-11: the two bunks mix, one session a day, not one per bunk.
      Assert.areEqual(2, view.times.size(), JSON.serialize(view.times));
      Assert.areEqual(2, view.times[0].groupIds.size());
      Assert.isNull(view.times[0].divisionId);
    }
  }

  // ELECT-4.10; register 111: a division whose order is blank ties with No division's shared
  // session (order 0). The screen opens, the division's time first, then the shared session.
  @IsTest
  static void noDivisionBesideADivisionOfTheSameOrderOpensAfterIt() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(4);
      update as user new Division__c(
        Id = camp.ids.get('Juniors'),
        SortOrder__c = null
      );
      Division__c holding = new Division__c(
        Program__c = camp.ids.get('Main'),
        Name = 'Group B',
        NoDivision__c = true
      );
      insert as user holding;
      update as user new Group__c(
        Id = camp.ids.get('Group B'),
        Division__c = holding.Id
      );

      Test.startTest();
      ElectiveSeats.RunView view = ElectiveSeatsController.openRun(camp.runId);
      Test.stopTest();

      // Two times a day: Juniors' (Group A), then the shared session (Group B), each day.
      Assert.areEqual(4, view.times.size(), JSON.serialize(view.times));
      for (Integer i = 0; i < 4; i += 2) {
        Assert.areEqual(camp.ids.get('Juniors'), view.times[i].divisionId);
        Assert.isNull(view.times[i + 1].divisionId);
        Assert.areEqual(
          new List<Id>{ camp.ids.get('Group B') },
          view.times[i + 1].groupIds
        );
      }
    }
  }
}
