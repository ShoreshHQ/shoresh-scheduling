/**
 * Finalizing elective seats and reopening them through an AI (docs/protocol/api.md API-1.23,
 * API-1.70), and a big save or clear the AI reads (API-1.66, API-1.71) while it is still being written or after it stopped, on
 * AgentElectivesTestData's camp (two campers, both choosing Drama). Records are made inside the
 * scheduler's runAs.
 */
@IsTest
private class AgentFinalizeTest {
  private static final Map<String, Object> NONE = new Map<String, Object>();

  private static String status() {
    return [
      SELECT Status__c
      FROM ElectiveRun__c
      WHERE Id = :AgentElectivesTestData.runId
      WITH SYSTEM_MODE
    ]
    .Status__c;
  }

  // API-1.23, API-1.106: Finalize through an AI asks first, with nothing finalized on the ask.
  // (The ask tries Finalize as its yes would, API-1.181, so the ask and the yes don't both fit in
  // one test's limits: the yes is its own test below.)
  @IsTest
  static void finalizeAsksFirst() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.assigned();
      Test.startTest();
      Map<String, Object> asked = finalizeAsSent(
        AgentElectivesTestData.asked(NONE)
      );
      Integer queries = Limits.getQueries();
      Test.stopTest();
      String said = String.valueOf(asked.get('message'));
      Assert.areEqual(200, asked.get('status'), said);
      // The ask tries Finalize as its yes would (API-1.181), so it costs what the yes costs
      // (measured 61 in the test org, 2026-12-08): well under 100 for one request.
      Assert.isTrue(queries < 70, 'The ask used ' + queries + ' queries');
      Assert.isTrue(
        said.contains('This finalizes Chugim in Week 1'),
        'The web address asks first: ' + said
      );
      Assert.isNotNull(asked.get('confirm'), String.valueOf(asked));
      Assert.areEqual(
        ElectiveRunState.COMMITTED,
        status(),
        'Nothing finalized on the ask'
      );
    }
  }

  // API-1.23, API-1.106: on the yes (the confirm its question gives), Finalize is the screen's
  // Finalize: the seats being worked on become the final ones; a second Finalize is refused,
  // nothing changed.
  @IsTest
  static void finalizeOnTheYesMakesTheSeatsFinal() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.assigned();
      Map<String, Object> yes = AgentElectivesTestData.asked(NONE);
      yes.put(
        AgentAskFirst.FIELD,
        AgentAskFirstTestCalls.confirmUntried(new AgentFinalize(), yes)
      );
      Test.startTest();
      List<Object> finalized = AgentElectivesTestData.send(
        'finalize_electives',
        'POST',
        yes
      );
      List<Object> again = AgentElectivesTestData.send(
        'finalize_electives',
        'POST',
        AgentElectivesTestData.asked(NONE)
      );
      Test.stopTest();
      Assert.areEqual(200, finalized[0], String.valueOf(finalized[1]));
      Assert.areEqual('Finalized Chugim in Week 1.', finalized[1]);
      Assert.areEqual(ElectiveRunState.FINAL_STATUS, status());
      Assert.areEqual(400, again[0], String.valueOf(again[1]));
      Assert.areEqual('Chugim in Week 1 is already finalized.', again[1]);
    }
  }

  /** One POST to finalize_electives as sent, no yes added; answers its parts and status. */
  private static Map<String, Object> finalizeAsSent(Map<String, Object> body) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();
    AgentFinalize.post();
    Map<String, Object> answered = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    answered.put('status', RestContext.response.statusCode);
    return answered;
  }

  /** Drama limited to one seat, with both campers already in it: over its seats (ELECT-5.7). */
  private static void dramaOverItsSeats() {
    Database.update(
      new Offering__c(
        Id = AgentElectivesTestData.ids.get('Drama'),
        NoSeatLimit__c = false,
        Seats__c = 1
      ),
      AccessLevel.USER_MODE
    );
  }

  // API-1.181, ELECT-5.7: Finalize while an elective is over its seats is refused straight away,
  // in Finalize's own words, without asking: no question, no confirm, nothing finalized.
  @IsTest
  static void finalizeOverItsSeatsIsRefusedBeforeAsking() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.assigned();
      dramaOverItsSeats();
      Test.startTest();
      Map<String, Object> asked = finalizeAsSent(
        AgentElectivesTestData.asked(NONE)
      );
      Test.stopTest();
      String said = String.valueOf(asked.get('message'));
      Assert.areEqual(400, asked.get('status'), said);
      Assert.isTrue(
        said.startsWith(
          'Not finalized. Drama is over its seats on Monday, Period 1: 2 of 1.'
        ),
        said
      );
      Assert.isFalse(said.contains('Move a camper'), said);
      Assert.isFalse(asked.containsKey('confirm'), String.valueOf(asked));
      Assert.isFalse(asked.containsKey('preview'), String.valueOf(asked));
      Assert.areEqual(ElectiveRunState.COMMITTED, status());
    }
  }

  // API-1.181, ELECT-5.7: the yes is checked again: an elective put over its seats after the
  // question refuses the yes, nothing finalized.
  @IsTest
  static void finalizeIsCheckedAgainAtTheYes() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.assigned();
      Test.startTest();
      Map<String, Object> asked = finalizeAsSent(
        AgentElectivesTestData.asked(NONE)
      );
      dramaOverItsSeats();
      Map<String, Object> yes = finalizeAsSent(
        AgentElectivesTestData.asked(
          new Map<String, Object>{ 'confirm' => asked.get('confirm') }
        )
      );
      Test.stopTest();
      Assert.isNotNull(asked.get('confirm'), String.valueOf(asked));
      String said = String.valueOf(yes.get('message'));
      Assert.areEqual(400, yes.get('status'), said);
      Assert.isTrue(
        said.startsWith('Not finalized. Drama is over its seats'),
        said
      );
      Assert.areEqual(ElectiveRunState.COMMITTED, status());
    }
  }

  // API-1.23: with no elective set named, a season with two is asked which, naming both, and
  // nothing is finalized.
  @IsTest
  static void finalizeAsksWhichSetWhenTheSeasonHasTwo() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.assigned();
      Database.insert(
        new ElectiveSet__c(
          Season__c = AgentElectivesTestData.ids.get('Season'),
          Name = 'Evening'
        ),
        AccessLevel.USER_MODE
      );
      Map<String, Object> noSet = AgentElectivesTestData.asked(NONE);
      noSet.remove('elective_set');
      Test.startTest();
      List<Object> asked = AgentElectivesTestData.send(
        'finalize_electives',
        'POST',
        noSet
      );
      Test.stopTest();
      Assert.areEqual(400, asked[0], String.valueOf(asked[1]));
      Assert.areEqual(
        'Say which elective set (elective_set): Chugim, Evening.',
        asked[1]
      );
      Assert.areEqual(ElectiveRunState.COMMITTED, status());
    }
  }

  // API-1.70: seats still being worked on can't be reopened as a new draft; nothing is made.
  @IsTest
  static void seatsStillADraftAreNotReopened() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.assigned();
      Map<String, Object> seen = new Map<String, Object>{
        'seen' => AgentElectivesTestData.seen(AgentElectivesTestData.revision())
      };
      Test.startTest();
      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'POST';
      RestContext.request.requestBody = Blob.valueOf(
        JSON.serialize(AgentElectivesTestData.asked(seen))
      );
      RestContext.response = new RestResponse();
      AgentStartNewElectiveVersion.post();
      Test.stopTest();
      Assert.areEqual(409, RestContext.response.statusCode);
      Assert.areEqual(
        'Chugim in Week 1 already has a draft being changed, so nothing was reopened. Read it with read_elective_seats_now.',
        ((Map<String, Object>) JSON.deserializeUntyped(
            RestContext.response.responseBody.toString()
          ))
          .get('message')
      );
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM ElectiveRun__c
          WHERE NewVersionOf__c = :AgentElectivesTestData.runId
          WITH SYSTEM_MODE
        ]
      );
    }
  }

  /** A job that only waits to be run: a save going on has one (ElectiveBigSave.progressOf). */
  private class Idle implements Queueable {
    public void execute(QueueableContext context) {
      // Nothing to do: its status is all a save reads.
      Assert.isNotNull(context.getJobId());
    }
  }

  /** The run's big save as Salesforce has it part way: done of total, and why it stopped. */
  private static void bigSave(Integer done, Integer total, String problem) {
    Database.update(
      new ElectiveRun__c(
        Id = AgentElectivesTestData.runId,
        SaveDone__c = done,
        SaveTotal__c = total,
        SaveProblem__c = problem,
        SaveJob__c = problem == null ? System.enqueueJob(new Idle()) : null
      ),
      AccessLevel.SYSTEM_MODE
    );
  }

  private static String seatsNow() {
    return (String) AgentElectivesTestData.send(
      'elective_seats_now',
      'GET',
      AgentElectivesTestData.asked(NONE)
    )[1];
  }

  // API-1.66: a big save of seats still being written is read with how far it has got.
  @IsTest
  static void aBigSaveStillGoingIsReadWithHowFar() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      bigSave(9000, 12000, null);
      Test.startTest();
      String read = seatsNow();
      Test.stopTest();
      Assert.isTrue(
        read.contains('Still saving: 9,000 of 12,000 written.'),
        read
      );
    }
  }

  // API-1.66: a big save that stopped is read with how far it got and why.
  @IsTest
  static void aBigSaveThatStoppedIsReadWithWhy() {
    System.runAs(TestData.scheduler()) {
      AgentElectivesTestData.camp();
      bigSave(9000, 12000, 'Salesforce stopped it before the end.');
      Test.startTest();
      String read = seatsNow();
      Test.stopTest();
      Assert.isTrue(
        read.contains(
          'The last save stopped after 9,000 of 12,000: Salesforce stopped it before the end.'
        ),
        read
      );
    }
  }

  /** The end-of-season Clear's read, of a finalized week whose clear is part way. */
  private static String clearNow(String problem) {
    AgentElectivesTestData.camp();
    AgentElectivesTestData.finalized();
    bigSave(9000, 12000, problem);
    Map<String, Object> season = new Map<String, Object>{
      'season' => AgentElectivesTestData.asked(NONE).get('season')
    };
    Test.startTest();
    String read = (String) AgentElectivesTestData.send(
      'electives_to_clear',
      'GET',
      season
    )[1];
    Test.stopTest();
    return read;
  }

  // API-1.71: a big clear still going is read with how far it has got.
  @IsTest
  static void aBigClearStillGoingIsReadWithHowFar() {
    System.runAs(TestData.scheduler()) {
      String read = clearNow(null);
      Assert.isTrue(
        read.contains('Week 1: Still clearing: 9,000 of 12,000 gone.'),
        read
      );
    }
  }

  // API-1.71: a big clear that stopped is read with how far it got and why.
  @IsTest
  static void aBigClearThatStoppedIsReadWithWhy() {
    System.runAs(TestData.scheduler()) {
      String read = clearNow('Salesforce stopped it before the end.');
      Assert.isTrue(
        read.contains(
          'Week 1: The last clear stopped after 9,000 of 12,000: Salesforce stopped it before the end.'
        ),
        read
      );
    }
  }
}
