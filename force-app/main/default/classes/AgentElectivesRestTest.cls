/**
 * The rest of Elective seats through an agent or the command line (docs/protocol/api.md API-1.69
 * to API-1.72): a seat locked or unlocked, a new version of final seats, and the end-of-season
 * Clear, each the screen's own, refused with nothing changed when what the agent read changed
 * since. On AgentElectivesTestData's synthetic camp.
 */
@IsTest
private class AgentElectivesRestTest {
  // API-1.69 (its own test, so each request has its own query limits)
  @IsTest
  static void aLockFromSeatsSeenBeforeAChangeIsRefused() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.assigned();
      Map<String, Object> stale = new Map<String, Object>{
        'camper' => 'Synthetic Camper 1',
        'day' => 'Monday',
        'time' => 'Period 1',
        'locked' => true
      };
      stale.put(
        'seen',
        AgentElectivesTestData.seen(AgentElectivesTestData.revision() - 1)
      );
      Test.startTest();
      List<Object> refused = AgentElectivesTestData.send(
        'lock_elective_seat',
        'POST',
        AgentElectivesTestData.asked(stale)
      );
      Test.stopTest();
      Assert.areEqual(409, refused[0], String.valueOf(refused[1]));
      Assert.isFalse(AgentElectivesTestData.seats()[0].Locked__c, 'not locked');
    }
  }

  // API-1.69
  @IsTest
  static void aLockIsTheScreensPadlockWithTheSeatsSeen() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.assigned();
      Map<String, Object> lock = new Map<String, Object>{
        'camper' => 'Synthetic Camper 1',
        'day' => 'Monday',
        'time' => 'Period 1',
        'locked' => true
      };
      Test.startTest();
      Map<String, Object> current = lock.clone();
      current.put(
        'seen',
        AgentElectivesTestData.seen(AgentElectivesTestData.revision())
      );
      List<Object> locked = AgentElectivesTestData.send(
        'lock_elective_seat',
        'POST',
        AgentElectivesTestData.asked(current)
      );
      Boolean wasLocked = AgentElectivesTestData.seats()[0].Locked__c;
      Map<String, Object> unlock = lock.clone();
      unlock.put('locked', false);
      unlock.put(
        'seen',
        AgentElectivesTestData.seen(AgentElectivesTestData.revision())
      );
      List<Object> unlocked = AgentElectivesTestData.send(
        'lock_elective_seat',
        'POST',
        AgentElectivesTestData.asked(unlock)
      );
      Test.stopTest();
      Assert.areEqual(200, locked[0], String.valueOf(locked[1]));
      Assert.areEqual('Locked Synthetic Camper 1.', locked[1]);
      Assert.isTrue(wasLocked, 'locked');
      Assert.areEqual(200, unlocked[0], String.valueOf(unlocked[1]));
      Assert.areEqual('Unlocked Synthetic Camper 1.', unlocked[1]);
      Assignment__c seat = AgentElectivesTestData.seats()[0];
      Assert.isFalse(seat.Locked__c, 'unlocked');
      Assert.areEqual(
        AgentElectivesTestData.ids.get('Drama'),
        seat.Offering__c,
        'never moved'
      );
    }
  }

  // API-1.66, API-1.69
  @IsTest
  static void aSeenFromAnotherRunIsRefused() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.assigned();
      Map<String, Object> lock = new Map<String, Object>{
        'camper' => 'Synthetic Camper 1',
        'day' => 'Monday',
        'time' => 'Period 1',
        'locked' => true
      };
      Test.startTest();
      Map<String, Object> otherRun = lock.clone();
      otherRun.put(
        'seen',
        AgentElectives.seenText(
          AgentElectivesTestData.ids.get('Season'),
          AgentElectivesTestData.revision()
        )
      );
      List<Object> wrongRun = AgentElectivesTestData.send(
        'lock_elective_seat',
        'POST',
        AgentElectivesTestData.asked(otherRun)
      );
      Test.stopTest();
      Assert.areEqual(409, wrongRun[0], String.valueOf(wrongRun[1]));
      Assert.isFalse(
        AgentElectivesTestData.seats()[0].Locked__c,
        'nothing changed'
      );
    }
  }

  // API-1.66: a seen that names no revision is refused in the verb's own words
  @IsTest
  static void aSeenWithNoRevisionIsRefusedInTheVerbsWords() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.assigned();
      Test.startTest();
      List<Object> refused = AgentElectivesTestData.send(
        'lock_elective_seat',
        'POST',
        AgentElectivesTestData.asked(
          new Map<String, Object>{
            'camper' => 'Synthetic Camper 1',
            'day' => 'Monday',
            'time' => 'Period 1',
            'locked' => true,
            'seen' => 'Week 1'
          }
        )
      );
      Test.stopTest();
      Assert.areEqual(400, refused[0], String.valueOf(refused[1]));
      Assert.areEqual(
        'Send the seen read_elective_seats_now gave, so a change someone made since isn\'t replaced unseen.',
        refused[1]
      );
      Assert.isFalse(
        AgentElectivesTestData.seats()[0].Locked__c,
        'nothing changed'
      );
    }
  }

  // API-1.69: final seats aren't worked on, so a lock there is refused saying so
  @IsTest
  static void aLockOnFinalSeatsIsRefusedSayingTheyAreFinal() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.finalized();
      Test.startTest();
      List<Object> refused = AgentElectivesTestData.send(
        'lock_elective_seat',
        'POST',
        AgentElectivesTestData.asked(
          new Map<String, Object>{
            'camper' => 'Synthetic Camper 1',
            'day' => 'Monday',
            'time' => 'Period 1',
            'locked' => true,
            'seen' => AgentElectivesTestData.seen(
              AgentElectivesTestData.revision()
            )
          }
        )
      );
      Test.stopTest();
      Assert.areEqual(
        'Chugim in Week 1 is finalized, so its seats can\'t change. Change seats (change_seats) is the director\'s choice.',
        refused[1]
      );
      Assert.isFalse(
        AgentElectivesTestData.seats()[0].Locked__c,
        'nothing changed'
      );
    }
  }

  // API-1.66, API-1.70
  @IsTest
  static void aNewVersionIsTheScreensWithTheFinalRunSeen() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.finalized();
      Map<String, Object> none = new Map<String, Object>();
      Test.startTest();
      List<Object> read = AgentElectivesTestData.send(
        'elective_seats_now',
        'GET',
        AgentElectivesTestData.asked(none)
      );
      Map<String, Object> stale = new Map<String, Object>{
        'seen' => AgentElectivesTestData.seen(
          AgentElectivesTestData.revision() - 1
        )
      };
      List<Object> refused = AgentElectivesTestData.send(
        'change_seats',
        'POST',
        AgentElectivesTestData.asked(stale)
      );
      Map<String, Object> current = new Map<String, Object>{
        'seen' => AgentElectivesTestData.seen(AgentElectivesTestData.revision())
      };
      List<Object> started = AgentElectivesTestData.send(
        'change_seats',
        'POST',
        AgentElectivesTestData.asked(current)
      );
      List<Object> again = AgentElectivesTestData.send(
        'change_seats',
        'POST',
        AgentElectivesTestData.asked(current)
      );
      Test.stopTest();
      Assert.areEqual(200, read[0], String.valueOf(read[1]));
      Assert.isTrue(
        ((String) read[1]).contains('Final;'),
        String.valueOf(read[1])
      );
      Assert.areEqual(409, refused[0], String.valueOf(refused[1]));
      Assert.areEqual(200, started[0], String.valueOf(started[1]));
      Assert.areEqual(409, again[0], String.valueOf(again[1]));
      Assert.areEqual(
        1,
        [
          SELECT COUNT()
          FROM ElectiveRun__c
          WHERE
            NewVersionOf__c = :AgentElectivesTestData.runId
            AND Status__c = 'Committed'
          WITH SYSTEM_MODE
        ],
        'one new version, to work on'
      );
    }
  }

  // API-1.71, API-1.72
  @IsTest
  static void clearIsTheScreensClearWithThePictureSeen() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.finalized();
      Test.startTest();
      String season = (String) AgentElectivesTestData.asked(
          new Map<String, Object>()
        )
        .get('season');
      String stamp = ElectiveSeatsController.clearPicture(
          AgentElectivesTestData.ids.get('Season')
        )
        .stamp;
      List<Object> read = AgentElectivesTestData.send(
        'electives_to_clear',
        'GET',
        new Map<String, Object>{ 'season' => season }
      );
      List<Object> noSeen = AgentElectivesTestData.send(
        'clear_electives',
        'POST',
        new Map<String, Object>{ 'season' => season }
      );
      List<Object> stale = AgentElectivesTestData.send(
        'clear_electives',
        'POST',
        new Map<String, Object>{ 'season' => season, 'seen' => 'not it' }
      );
      Integer runsAfterRefused = [
        SELECT COUNT()
        FROM ElectiveRun__c
        WITH SYSTEM_MODE
      ];
      List<Object> cleared = AgentElectivesTestData.send(
        'clear_electives',
        'POST',
        new Map<String, Object>{
          'season' => season,
          'week' => 'Week 1',
          'seen' => stamp
        }
      );
      Test.stopTest();
      Assert.areEqual(200, read[0], String.valueOf(read[1]));
      Assert.isTrue(
        ((String) read[1]).contains('seen: ' + stamp),
        String.valueOf(read[1])
      );
      // Said as a person says it: never "1 draft or final (1 final)".
      Assert.isTrue(
        ((String) read[1]).contains(' seats, 1 set of seats, final'),
        String.valueOf(read[1])
      );
      Assert.areEqual(400, noSeen[0], String.valueOf(noSeen[1]));
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(1, runsAfterRefused, 'nothing cleared when refused');
      Assert.areEqual(200, cleared[0], String.valueOf(cleared[1]));
      Assert.areEqual('Cleared these seats and 2 campers.', cleared[1]);
      Assert.areEqual(0, [SELECT COUNT() FROM ElectiveRun__c WITH SYSTEM_MODE]);
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM ElectiveSet__c WITH SYSTEM_MODE],
        'the set stays'
      );
    }
  }

  // API-1.71, API-1.72, ELECT-5.17: an AI's Clear of Week 2 goes through while Week 1's was left
  // stopped, says only its own, and leaves Week 1 half cleared, as read.
  @IsTest
  static void anAIsSmallClearOfWeekTwoWhileWeekOneStandsStopped() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.finalized();
      Map<String, Id> ids = AgentElectivesTestData.ids;
      Schedule__c schedule = new Schedule__c(
        Program__c = ids.get('Main'),
        Week__c = ids.get('Week 2'),
        Name = 'Week 2',
        Status__c = 'Draft',
        Origin__c = 'Manual'
      );
      Database.insert(schedule, AccessLevel.USER_MODE);
      ElectiveRun__c two = new ElectiveRun__c(
        Season__c = ids.get('Season'),
        Name = 'Chugim · Week 2',
        ElectiveSet__c = ids.get('Chugim'),
        Week__c = ids.get('Week 2'),
        Schedule__c = schedule.Id,
        Status__c = 'Final',
        FinalizedAt__c = Datetime.now(),
        Revision__c = 3
      );
      Database.insert(two, AccessLevel.USER_MODE);
      Database.update(
        new ElectiveRun__c(
          Id = AgentElectivesTestData.runId,
          SaveDone__c = 4500,
          SaveTotal__c = 9000,
          SaveProblem__c = 'A part of it couldn\'t be saved, so the rest wasn\'t.'
        ),
        AccessLevel.USER_MODE
      );
      String season = (String) AgentElectivesTestData.asked(
          new Map<String, Object>()
        )
        .get('season');
      String stamp = ElectiveSeatsController.clearPicture(ids.get('Season'))
        .stamp;

      Test.startTest();
      List<Object> read = AgentElectivesTestData.send(
        'electives_to_clear',
        'GET',
        new Map<String, Object>{ 'season' => season }
      );
      List<Object> cleared = AgentElectivesTestData.send(
        'clear_electives',
        'POST',
        new Map<String, Object>{
          'season' => season,
          'week' => 'Week 2',
          'seen' => stamp
        }
      );
      Test.stopTest();

      Assert.isTrue(
        ((String) read[1])
          .contains('Week 1: The last clear stopped after 4,500 of 9,000'),
        String.valueOf(read[1])
      );
      Assert.areEqual(200, cleared[0], String.valueOf(cleared[1]));
      Assert.areEqual('Cleared these seats.', cleared[1]);
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id = :two.Id WITH SYSTEM_MODE]
      );
      ElectiveRun__c one = [
        SELECT SaveDone__c
        FROM ElectiveRun__c
        WHERE Id = :AgentElectivesTestData.runId
        WITH SYSTEM_MODE
      ];
      Assert.areEqual(
        4500,
        one.SaveDone__c.intValue(),
        'Week 1 stays half cleared'
      );
    }
  }

  // API-1.71, ELECT-5.17: an AI's Clear of campers with no runs, too many for one request, clears
  // as many as fit and says what is left, in the camp's words.
  @IsTest
  static void anAIsClearOfCampersWithNoRunsSaysHowManyAreLeft() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      Database.delete(
        new ElectiveRun__c(Id = AgentElectivesTestData.runId),
        AccessLevel.USER_MODE
      );
      ElectiveSeatSaves.rowBound = 2;
      String season = (String) AgentElectivesTestData.asked(
          new Map<String, Object>()
        )
        .get('season');
      String stamp = ElectiveSeatsController.clearPicture(
          AgentElectivesTestData.ids.get('Season')
        )
        .stamp;

      Test.startTest();
      List<Object> first = AgentElectivesTestData.send(
        'clear_electives',
        'POST',
        new Map<String, Object>{ 'season' => season, 'seen' => stamp }
      );
      String again = ElectiveSeatsController.clearPicture(
          AgentElectivesTestData.ids.get('Season')
        )
        .stamp;
      List<Object> second = AgentElectivesTestData.send(
        'clear_electives',
        'POST',
        new Map<String, Object>{ 'season' => season, 'seen' => again }
      );
      Test.stopTest();

      Assert.areEqual(200, first[0], String.valueOf(first[1]));
      Assert.isTrue(
        ((String) first[1]).startsWith('Cleared 1 of 2 '),
        String.valueOf(first[1])
      );
      Assert.areEqual(200, second[0], String.valueOf(second[1]));
      Assert.areEqual('Cleared these seats and 1 camper.', second[1]);
    }
  }

  // API-1.72, API-1.105: seats still being worked on are refused naming them, with nothing
  // cleared; the AI hears what is wrong, never the screen's "Finalize first, then clear".
  @IsTest
  static void clearOfSeatsStillWorkedOnSaysOnlyWhatIsWrong() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.assigned();
      String season = (String) AgentElectivesTestData.asked(
          new Map<String, Object>()
        )
        .get('season');
      String stamp = ElectiveSeatsController.clearPicture(
          AgentElectivesTestData.ids.get('Season')
        )
        .stamp;
      Test.startTest();
      List<Object> refused = AgentElectivesTestData.send(
        'clear_electives',
        'POST',
        new Map<String, Object>{ 'season' => season, 'seen' => stamp }
      );
      Test.stopTest();
      String said = String.valueOf(refused[1]);
      Assert.areEqual(400, refused[0], said);
      Assert.isTrue(said.endsWith(' is still being worked on.'), said);
      Assert.isFalse(said.contains('Finalize'), said);
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM ElectiveRun__c WITH SYSTEM_MODE],
        'nothing cleared'
      );
    }
  }

  // API-1.181: Clear while seats are still being worked on is refused straight away, in Clear's
  // own words, without asking: no question, no confirm, nothing cleared.
  @IsTest
  static void clearOfSeatsStillWorkedOnIsRefusedBeforeAsking() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.assigned();
      String season = (String) AgentElectivesTestData.asked(
          new Map<String, Object>()
        )
        .get('season');
      String stamp = ElectiveSeatsController.clearPicture(
          AgentElectivesTestData.ids.get('Season')
        )
        .stamp;
      Test.startTest();
      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'POST';
      RestContext.request.requestBody = Blob.valueOf(
        JSON.serialize(
          new Map<String, Object>{ 'season' => season, 'seen' => stamp }
        )
      );
      RestContext.response = new RestResponse();
      AgentClearElectives.post();
      Test.stopTest();
      Map<String, Object> asked = (Map<String, Object>) JSON.deserializeUntyped(
        RestContext.response.responseBody.toString()
      );
      String said = String.valueOf(asked.get('message'));
      Assert.areEqual(400, RestContext.response.statusCode, said);
      Assert.isTrue(said.contains(' is still being worked on.'), said);
      Assert.isFalse(asked.containsKey('confirm'), String.valueOf(asked));
      Assert.isFalse(asked.containsKey('preview'), String.valueOf(asked));
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM ElectiveRun__c WITH SYSTEM_MODE],
        'nothing cleared'
      );
    }
  }

  /** The camp's own words (CORE-1.0): Chug / Chugim, Spot / Spots, Chanich / Chanichim, Pair / Pairs. */
  private static void campWords() {
    List<CampLabel__c> labels = new List<CampLabel__c>();
    for (
      List<String> word : new List<List<String>>{
        new List<String>{ 'Elective', 'Chug', 'Chugim' },
        new List<String>{ 'Seats', 'Spot', 'Spots' },
        new List<String>{ 'Camper', 'Chanich', 'Chanichim' },
        new List<String>{ 'LinkedChoice', 'Pair', 'Pairs' }
      }
    ) {
      labels.add(
        new CampLabel__c(
          Camp__c = AgentElectivesTestData.ids.get('Camp'),
          ModelTerm__c = word[0],
          Singular__c = word[1],
          Plural__c = word[2]
        )
      );
    }
    Database.insert(labels, AccessLevel.SYSTEM_MODE);
  }

  // CORE-1.0, CORE-1.35: a seat move refused says the camp's own words, with its own plurals.
  @IsTest
  static void aSeatMoveIsRefusedInTheCampsOwnWords() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.assigned();
      campWords();
      Map<String, Object> move = new Map<String, Object>{
        'camper' => 'Synthetic Camper 1',
        'day' => 'Monday',
        'time' => 'Period 1',
        'elective' => 'Archery',
        'seen' => AgentElectivesTestData.seen(AgentElectivesTestData.revision())
      };
      Test.startTest();
      Map<String, Object> nobody = move.clone();
      nobody.put('camper', 'Nobody');
      List<Object> noCamper = AgentElectivesTestData.send(
        'move_elective_seat',
        'POST',
        AgentElectivesTestData.asked(nobody)
      );
      Map<String, Object> pottery = move.clone();
      pottery.put('elective', 'Pottery');
      List<Object> noElective = AgentElectivesTestData.send(
        'move_elective_seat',
        'POST',
        AgentElectivesTestData.asked(pottery)
      );
      Map<String, Object> lateTime = move.clone();
      lateTime.put('time', 'Period 9');
      List<Object> noTime = AgentElectivesTestData.send(
        'move_elective_seat',
        'POST',
        AgentElectivesTestData.asked(lateTime)
      );
      Test.stopTest();
      Assert.areEqual(
        'There is no Chanich called "Nobody" in these Spots. Read them with read_elective_seats_now.',
        noCamper[1]
      );
      String said = String.valueOf(noElective[1]);
      Assert.isTrue(
        said.startsWith(
          'There is no Chug called "Pottery" in these Spots. The Chugim: '
        ),
        said
      );
      Assert.isTrue(said.contains('Archery') && said.contains('Drama'), said);
      String noTimeSaid = String.valueOf(noTime[1]);
      Assert.isTrue(
        noTimeSaid.startsWith(
          'There is no Chug time on Monday at Period 9. The times: '
        ),
        noTimeSaid
      );
    }
  }

  // CORE-1.0, CORE-1.34, CORE-1.35: Clear's picture and its answer say the camp's own words; its
  // sets, which follow its Chug words, read "Chug sets" beside its Chugim.
  @IsTest
  static void clearSaysTheCampsOwnWords() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.finalized();
      Database.insert(
        new LinkedChoice__c(
          ElectiveSet__c = AgentElectivesTestData.ids.get('Chugim'),
          Name = 'Drama both days',
          Offering__c = AgentElectivesTestData.ids.get('Drama'),
          AppliesTo__c = 'All',
          SortOrder__c = 1
        ),
        AccessLevel.USER_MODE
      );
      campWords();
      Test.startTest();
      String season = (String) AgentElectivesTestData.asked(
          new Map<String, Object>()
        )
        .get('season');
      String stamp = ElectiveSeatsController.clearPicture(
          AgentElectivesTestData.ids.get('Season')
        )
        .stamp;
      List<Object> read = AgentElectivesTestData.send(
        'electives_to_clear',
        'GET',
        new Map<String, Object>{ 'season' => season }
      );
      List<Object> cleared = AgentElectivesTestData.send(
        'clear_electives',
        'POST',
        new Map<String, Object>{
          'season' => season,
          'week' => 'Week 1',
          'seen' => stamp
        }
      );
      Test.stopTest();
      String said = String.valueOf(read[1]);
      Assert.isTrue(said.contains(': 2 Chanichim in all.'), said);
      Assert.isTrue(said.contains(' Spots, 1 set of Spots, final'), said);
      Assert.isTrue(
        said.endsWith(
          'Stays for next summer: Chug sets Chugim; Chugim Archery, Drama; Pairs Drama both days.'
        ),
        said
      );
      Assert.areEqual('Cleared these Spots and 2 Chanichim.', cleared[1]);
    }
  }

  // API-1.105, CORE-1.0: a padlock on a seat the camper doesn't hold is refused in the camp's own
  // singular, without the screen's "Reload the page".
  @IsTest
  static void aLockWithNoSeatThereIsRefusedWithoutThePage() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      campWords();
      Map<String, Object> lock = new Map<String, Object>{
        'camper' => 'Synthetic Camper 1',
        'day' => 'Monday',
        'time' => 'Period 1',
        'locked' => true,
        'seen' => AgentElectivesTestData.seen(AgentElectivesTestData.revision())
      };
      Test.startTest();
      List<Object> refused = AgentElectivesTestData.send(
        'lock_elective_seat',
        'POST',
        AgentElectivesTestData.asked(lock)
      );
      Test.stopTest();
      Assert.areEqual(400, refused[0], String.valueOf(refused[1]));
      Assert.areEqual(
        'That Spot wasn\'t changed. That Spot is no longer there.',
        refused[1]
      );
    }
  }
}
