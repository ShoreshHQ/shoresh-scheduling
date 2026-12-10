/**
 * Finalize and seats over their limit (ELECT-5.7): its own class beside ElectiveSeatsTest, which
 * sits at Code Analyzer's limit.
 */
@IsTest
private class ElectiveFinalizeOverTest {
  // ELECT-5.7
  @IsTest
  static void finalizeIsRefusedWhileAnOfferingIsOverItsSeats() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      // Drama given a limit of 1 after both campers were seated in it.
      Database.update(
        new Offering__c(
          Id = camp.ids.get('o:Drama'),
          NoSeatLimit__c = false,
          Seats__c = 1
        ),
        AccessLevel.USER_MODE
      );

      String refusal;
      try {
        ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      } catch (AuraHandledException e) {
        refusal = e.getMessage();
      }
      Assert.areEqual(
        'Drama is over its seats on Monday, Period 1: 2 of 1. Move a camper, then finalize.',
        refusal
      );
      Assert.areEqual(
        'Committed',
        [SELECT Status__c FROM ElectiveRun__c WHERE Id = :camp.runId].Status__c
      );
    }
  }

  // ELECT-5.7, ELECT-4.11: with two offerings over at one time, Finalize names the one the AI's
  // read lists first (by time, then by elective), never one picked by the order records were made.
  @IsTest
  static void finalizeNamesTheFirstOfferingOverAsTheReadListsIt() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(8);
      ElectiveSeatSaves.AssignRequest request = camp.everyoneInDrama(1);
      // Group A's first two campers (made first) in Pottery on Monday, its next two in Archery.
      Date monday = request.seats[0].day;
      request.seats[0] = camp.seat(0, monday, 'Pottery');
      request.seats[4] = camp.seat(2, monday, 'Pottery');
      request.seats[8] = camp.seat(4, monday, 'Archery');
      request.seats[12] = camp.seat(6, monday, 'Archery');
      ElectiveSeats.RunView view = camp.assign(request);
      Database.update(
        new List<Offering__c>{
          new Offering__c(Id = camp.ids.get('o:Pottery'), Seats__c = 1),
          new Offering__c(Id = camp.ids.get('o:Archery'), Seats__c = 1)
        },
        AccessLevel.USER_MODE
      );

      List<String> read = ElectiveRunSeats.read(camp.runId).overSeats();
      String refusal;
      try {
        ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      } catch (AuraHandledException e) {
        refusal = e.getMessage();
      }
      Assert.areEqual(
        new List<String>{
          'Archery is over its seats on Monday, Period 1: 2 of 1.',
          'Pottery is over its seats on Monday, Period 1: 2 of 1.'
        },
        read
      );
      Assert.areEqual(
        'Archery is over its seats on Monday, Period 1: 2 of 1. Move a camper, then finalize.',
        refusal
      );
    }
  }
}
