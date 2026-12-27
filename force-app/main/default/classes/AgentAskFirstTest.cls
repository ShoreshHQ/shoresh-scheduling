/**
 * The ask-first ticket (docs/protocol/api.md API-1.106): the same person, address, request and
 * camp give the same confirm, whatever order the fields come in; a camp changed since (what the
 * preview read) gives another, so an old confirm is refused. The answer hands back the preview
 * and its confirm as parts of their own, never only inside its sentence.
 */
@IsTest
private class AgentAskFirstTest {
  // Half of Salesforce's CPU time for one request (CORE-6.22).
  private static final Integer HALF_CPU_MS = 5000;
  // A large week cleared (clear_week, CORE-6.22): every cell of 40 groups x 10 time blocks x 5 days.
  private static final Integer LARGE_RUNS = 2000;
  // Whether the stand-in's version is kept as history now (its yes would be refused).
  private static Boolean keptAsHistory = false;
  private static final String KEPT = '"First publish" was the published schedule, which is kept as history, so it can\'t be deleted.';

  private static String ticket(String body, String state) {
    RestContext.request = new RestRequest();
    RestContext.request.requestURI = '/services/apexrest/v1/delete_version';
    RestContext.request.httpMethod = 'POST';
    AgentAskFirst.stateIs(state);
    return AgentAskFirst.ticketFor(
      'This deletes "First draft".',
      AgentRequestInOrder.digestOf(
        (Map<String, Object>) JSON.deserializeUntyped(body)
      )
    );
  }

  // API-1.106
  @IsTest
  static void aConfirmIsTheSameOnlyForTheSameRequestAndCamp() {
    String first = ticket('{"week":"Week 1","version":"First draft"}', '7');
    String reordered = ticket('{"version":"First draft","week":"Week 1"}', '7');
    String changedSince = ticket(
      '{"week":"Week 1","version":"First draft"}',
      '8'
    );
    String otherWeek = ticket('{"week":"Week 2","version":"First draft"}', '7');
    String seats = ticket(
      '{"seats":[{"camperId":"a","day":"2026-06-29"}],"week":"Week 1"}',
      '7'
    );
    String seatsReordered = ticket(
      '{"week":"Week 1","seats":[{"day":"2026-06-29","camperId":"a"}]}',
      '7'
    );
    Assert.areEqual(first, reordered);
    Assert.areEqual(seats, seatsReordered, 'a seat\'s fields in any order');
    Assert.areNotEqual(first, changedSince);
    Assert.areNotEqual(first, otherWeek);
  }

  /**
   * count items as an untyped request sends them; with reordered, every item past the first part
   * written into the digest (500) has its fields in another order. The last item's day is day.
   */
  private static String manyItems(
    Integer count,
    Boolean reordered,
    String day
  ) {
    List<String> items = new List<String>();
    for (Integer i = 0; i < count; i++) {
      String itemDay = i == count - 1 ? day : '2026-06-29';
      items.add(
        reordered && i >= 500
          ? '{"day":"' +
            itemDay +
            '","blockId":"b' +
            i +
            '","camperId":"a' +
            i +
            '"}'
          : '{"camperId":"a' +
            i +
            '","blockId":"b' +
            i +
            '","day":"' +
            itemDay +
            '"}'
      );
    }
    return '{"week":"Week 1","seats":[' + String.join(items, ',') + ']}';
  }

  // API-1.106, CORE-6.22: a long request read the usual way (untyped) is written into the digest a
  // part at a time (500 items) and still binds every item across the parts: fields reordered
  // inside the items past the first part give the same confirm, the last item changed another.
  @IsTest
  static void aLongUntypedRequestBindsItemsAcrossItsParts() {
    String first = ticket(manyItems(600, false, '2026-06-29'), '7');
    String reordered = ticket(manyItems(600, true, '2026-06-29'), '7');
    String lastChanged = ticket(manyItems(600, false, '2026-06-30'), '7');
    String oneLess = ticket(manyItems(599, false, '2026-06-29'), '7');
    Assert.areEqual(
      first,
      reordered,
      'fields in any order, past the first part'
    );
    Assert.areNotEqual(first, lastChanged, 'the last item changed');
    Assert.areNotEqual(first, oneLess, 'an item fewer');
  }

  // API-1.106: a map inside the request (an Undo's held, by schedule) is written in name order
  // too, its entries' fields and their runs (read untyped) included: the same request in any order
  // gives the same confirm, a run changed inside it another.
  @IsTest
  static void aMapInsideTheRequestBindsInAnyOrder() {
    String first = ticket(
      '{"week":"Week 1","held":{"s1":{"kind":"edit","label":"Cleared","runs":[{"day":"2026-06-29","groupId":"g","after":[""]}]},"s2":{"kind":"build"}}}',
      '7'
    );
    String reordered = ticket(
      '{"held":{"s2":{"kind":"build"},"s1":{"runs":[{"after":[""],"groupId":"g","day":"2026-06-29"}],"label":"Cleared","kind":"edit"}},"week":"Week 1"}',
      '7'
    );
    String runChanged = ticket(
      '{"week":"Week 1","held":{"s1":{"kind":"edit","label":"Cleared","runs":[{"day":"2026-06-29","groupId":"h","after":[""]}]},"s2":{"kind":"build"}}}',
      '7'
    );
    Assert.areEqual(first, reordered, 'keys in any order, inside the map too');
    Assert.areNotEqual(first, runChanged, 'a run inside the map changed');
  }

  /**
   * A clear_week-sized request (count runs, each as the connector sends one: 7 fields, 4 lists),
   * the last run's fields in the order given, its day the one given.
   */
  private static String manyRuns(Integer count, Boolean dayFirst, String day) {
    List<String> runs = new List<String>();
    for (Integer i = 0; i < count - 1; i++) {
      String n = String.valueOf(100000 + i);
      runs.add(
        '{"day":"2026-06-29","groupId":"a0Gbm00000' +
          n +
          'AA","firstBlockId":"a0Tbm00000' +
          n +
          'AA","before":["A:a0Abm00000' +
          n +
          'AA"],"after":[""],"blockIds":["a0Tbm00000' +
          n +
          'AA"],"locksBefore":[""]}'
      );
    }
    String last = '"groupId":"g","firstBlockId":"b","before":["A:x"],"after":[""],"blockIds":["b"],"locksBefore":[""]';
    runs.add(
      dayFirst
        ? '{"day":"' + day + '",' + last + '}'
        : '{' + last + ',"day":"' + day + '"}'
    );
    return '{"week":"Week 1","change":"Cleared Week 1","runs":[' +
      String.join(runs, ',') +
      ']}';
  }

  /** The ticket for a request as a hand edit reads it: its runs typed (RunsBody). */
  private static String runsTicket(String body) {
    RestContext.request = new RestRequest();
    RestContext.request.requestURI = '/services/apexrest/v1/clear_cells';
    RestContext.request.httpMethod = 'POST';
    AgentAskFirst.stateIs('7');
    Map<String, Object> read = RunsBody.read(body);
    Assert.isNotNull(read, 'read typed');
    return AgentAskFirst.ticketFor(
      'This clears Week 1.',
      AgentRequestInOrder.digestOf(read)
    );
  }

  // API-1.106, CORE-6.22: a large week's clear (2,000 runs) is read typed and written into the
  // digest a part at a time, each under half the CPU time, and still binds every run: its fields
  // in any order give the same confirm, one run changed at its very end or one fewer another.
  @IsTest
  static void aLargeRequestsConfirmStillBindsEveryRun() {
    String request = manyRuns(LARGE_RUNS, false, '2026-06-29');
    String reorderedRequest = manyRuns(LARGE_RUNS, true, '2026-06-29');
    String changedRequest = manyRuns(LARGE_RUNS, false, '2026-06-30');
    String fewerRequest = manyRuns(LARGE_RUNS - 1, false, '2026-06-29');
    Test.startTest();
    Integer before = Limits.getCpuTime();
    String first = runsTicket(request);
    Integer used = Limits.getCpuTime() - before;
    String reordered = runsTicket(reorderedRequest);
    String lastChanged = runsTicket(changedRequest);
    String oneLess = runsTicket(fewerRequest);
    Test.stopTest();
    Assert.areEqual(first, reordered, 'a run\'s fields in any order');
    Assert.areNotEqual(first, lastChanged, 'the last run changed');
    Assert.areNotEqual(first, oneLess, 'a run fewer');
    Assert.isTrue(
      used < HALF_CPU_MS,
      'Reading and binding 2,000 runs used ' + used + ' ms of CPU'
    );
  }

  /** A hand edit that asks first, as a stand-in: its body read as AgentCells reads it. */
  private class Clears implements AgentRequest.ReadsItsOwnBody, AgentAskFirst.Preview {
    public Set<String> fields() {
      return new Set<String>{ 'week', 'change', 'runs' };
    }
    public Map<String, Object> sent() {
      return RunsBody.ofRequest();
    }
    public String preview(Map<String, Object> body) {
      return 'This clears ' + body.get('week') + '.';
    }
    public String run(Map<String, Object> body) {
      return 'Cleared ' +
        body.get('week') +
        ': ' +
        AgentCells.runsOf(body.get('runs')).size() +
        ' runs.';
    }
  }

  /** One request to the stand-in (Clears); answers its answer, its status and CPU time used. */
  private static Map<String, Object> sendRuns(String body, Object confirm) {
    RestContext.request = new RestRequest();
    RestContext.request.requestURI = '/services/apexrest/v1/clear_cells';
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(
      confirm == null
        ? body
        : '{"confirm":"' + confirm + '",' + body.substring(1)
    );
    RestContext.response = new RestResponse();
    Integer before = Limits.getCpuTime();
    AgentRequest.answer(new Clears());
    Integer used = Limits.getCpuTime() - before;
    Map<String, Object> answered = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    answered.put('status', RestContext.response.statusCode);
    answered.put('cpu', used);
    return answered;
  }

  /** A change that asks first, as a stand-in: what it would do, and done when confirmed. */
  private class Deletes implements AgentRequest.Change, AgentAskFirst.Preview {
    public Set<String> fields() {
      return new Set<String>{ 'version', 'seats', 'week' };
    }
    public String preview(Map<String, Object> body) {
      return 'This deletes "' + body.get('version') + '".';
    }
    public String run(Map<String, Object> body) {
      return 'Deleted "' + body.get('version') + '".';
    }
  }

  private static Map<String, Object> send(Map<String, Object> body) {
    return sendTo(new Deletes(), body);
  }

  private static Map<String, Object> sendTo(
    AgentRequest.Change change,
    Map<String, Object> body
  ) {
    RestContext.request = new RestRequest();
    RestContext.request.requestURI = '/services/apexrest/v1/delete_version';
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();
    AgentRequest.answer(change);
    Map<String, Object> answered = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    answered.put('status', RestContext.response.statusCode);
    return answered;
  }

  // API-1.106, API-1.153
  @IsTest
  static void theAnswerHandsBackThePreviewAndConfirmAsParts() {
    System.runAs(TestData.scheduler()) {
      Test.startTest();
      AgentAskFirst.stateIs('7');
      Map<String, Object> asked = send(
        new Map<String, Object>{ 'version' => 'First draft' }
      );
      Map<String, Object> stale = send(
        new Map<String, Object>{
          'version' => 'First draft',
          'confirm' => 'not-this-one'
        }
      );
      Map<String, Object> done = send(
        new Map<String, Object>{
          'version' => 'First draft',
          'confirm' => asked.get('confirm')
        }
      );
      Test.stopTest();

      String words = 'This deletes "First draft".';
      Assert.areEqual(200, asked.get('status'));
      Assert.areEqual(
        AgentAskFirst.NOT_YET + ' ' + words,
        asked.get('message')
      );
      Assert.areEqual(words, asked.get('preview'));
      Assert.isTrue(
        String.valueOf(asked.get('confirm')).length() == 12,
        String.valueOf(asked)
      );
      Assert.areEqual(409, stale.get('status'));
      Assert.areEqual(words, stale.get('preview'));
      Assert.areEqual(asked.get('confirm'), stale.get('confirm'));
      Assert.isFalse(
        String.valueOf(stale.get('message')).contains('confirm: "'),
        'the confirm is its own part'
      );
      Assert.areEqual(200, done.get('status'), String.valueOf(done));
      Assert.areEqual('Deleted "First draft".', done.get('message'));
      Assert.isFalse(done.containsKey('confirm'), String.valueOf(done));
      Assert.isFalse(done.containsKey('preview'), String.valueOf(done));
    }
  }

  // API-1.106, CORE-6.22: through the runner, a large week's clear (2,000 runs) is done with its
  // own confirm, its runs' fields in any order; the same confirm on the request with its last run
  // changed is refused. Each request stays under half the CPU time.
  @IsTest
  static void aLargeRequestIsDoneOnlyWithItsOwnConfirm() {
    String request = manyRuns(LARGE_RUNS, false, '2026-06-29');
    String changedRequest = manyRuns(LARGE_RUNS, false, '2026-06-30');
    String reorderedRequest = manyRuns(LARGE_RUNS, true, '2026-06-29');
    System.runAs(TestData.scheduler()) {
      Test.startTest();
      Map<String, Object> asked = sendRuns(request, null);
      Map<String, Object> stale = sendRuns(
        changedRequest,
        asked.get('confirm')
      );
      Map<String, Object> done = sendRuns(
        reorderedRequest,
        asked.get('confirm')
      );
      Test.stopTest();

      Assert.areEqual(200, asked.get('status'), String.valueOf(asked));
      Assert.isNotNull(asked.get('confirm'));
      Assert.areEqual(409, stale.get('status'), String.valueOf(stale));
      Assert.areEqual(200, done.get('status'), String.valueOf(done));
      Assert.areEqual('Cleared Week 1: 2000 runs.', done.get('message'));
      for (
        Map<String, Object> each : new List<Map<String, Object>>{
          asked,
          stale,
          done
        }
      ) {
        Assert.isTrue(
          (Integer) each.get('cpu') < HALF_CPU_MS,
          'A 2,000-run request used ' + each.get('cpu') + ' ms of CPU'
        );
      }
    }
  }

  /**
   * A change that asks first, as a stand-in: refused at its yes while its version is kept as
   * history; done, it makes a camp and leaves an Undo.
   */
  private class Checked implements AgentRequest.Change, AgentAskFirst.Preview {
    public Set<String> fields() {
      return new Set<String>{ 'version' };
    }
    public String preview(Map<String, Object> body) {
      return 'This deletes "' + body.get('version') + '".';
    }
    public String run(Map<String, Object> body) {
      if (keptAsHistory) {
        throw new SchedulingException(KEPT);
      }
      TestData.camp('Synthetic Camp Tried');
      AgentUndoHeld.hold(AgentUndoRecord.none(UserInfo.getUserId(), 'Deleted'));
      return 'Deleted "' + body.get('version') + '".';
    }
  }

  private static Integer camps() {
    return [
      SELECT COUNT()
      FROM Camp__c
      WHERE Name = 'Synthetic Camp Tried'
      WITH SYSTEM_MODE
    ];
  }

  // API-1.181: what the yes would be refused for is refused before asking, in the yes's own words,
  // with no question and no confirm, and nothing done.
  @IsTest
  static void whatTheYesWouldRefuseIsRefusedBeforeAsking() {
    System.runAs(TestData.scheduler()) {
      keptAsHistory = true;
      Test.startTest();
      Map<String, Object> asked = sendTo(
        new Checked(),
        new Map<String, Object>{ 'version' => 'First publish' }
      );
      Test.stopTest();
      Assert.areEqual(400, asked.get('status'), String.valueOf(asked));
      Assert.isTrue(
        String.valueOf(asked.get('message')).startsWith(KEPT),
        String.valueOf(asked)
      );
      Assert.isFalse(asked.containsKey('confirm'), String.valueOf(asked));
      Assert.isFalse(asked.containsKey('preview'), String.valueOf(asked));
      Assert.areEqual(0, camps());
    }
  }

  // API-1.181, API-1.106: trying the change before asking keeps nothing (no row, no Undo
  // answered); the yes then does it, once.
  @IsTest
  static void whatIsTriedBeforeAskingIsTakenBack() {
    System.runAs(TestData.scheduler()) {
      keptAsHistory = false;
      Test.startTest();
      Map<String, Object> asked = sendTo(
        new Checked(),
        new Map<String, Object>{ 'version' => 'First draft' }
      );
      Integer afterAsking = camps();
      Map<String, Object> done = sendTo(
        new Checked(),
        new Map<String, Object>{
          'version' => 'First draft',
          'confirm' => asked.get('confirm')
        }
      );
      Test.stopTest();
      Assert.areEqual(200, asked.get('status'), String.valueOf(asked));
      Assert.isNotNull(asked.get('confirm'), String.valueOf(asked));
      Assert.isFalse(asked.containsKey('undo'), String.valueOf(asked));
      Assert.areEqual(0, afterAsking, 'nothing kept from the try');
      Assert.areEqual(200, done.get('status'), String.valueOf(done));
      Assert.areEqual('Deleted "First draft".', done.get('message'));
      Assert.isTrue(done.containsKey('undo'), String.valueOf(done));
      Assert.areEqual(1, camps());
    }
  }

  // API-1.181, API-1.106: the yes is checked again, since the camp can change after the question:
  // kept as history since, the yes is refused with nothing done.
  @IsTest
  static void theYesIsCheckedAgain() {
    System.runAs(TestData.scheduler()) {
      keptAsHistory = false;
      Test.startTest();
      Map<String, Object> asked = sendTo(
        new Checked(),
        new Map<String, Object>{ 'version' => 'First publish' }
      );
      keptAsHistory = true;
      Map<String, Object> yes = sendTo(
        new Checked(),
        new Map<String, Object>{
          'version' => 'First publish',
          'confirm' => asked.get('confirm')
        }
      );
      Test.stopTest();
      Assert.isNotNull(asked.get('confirm'), String.valueOf(asked));
      Assert.areEqual(400, yes.get('status'), String.valueOf(yes));
      Assert.isTrue(
        String.valueOf(yes.get('message')).startsWith(KEPT),
        String.valueOf(yes)
      );
      Assert.isFalse(yes.containsKey('confirm'), String.valueOf(yes));
      Assert.areEqual(0, camps());
    }
  }

  /** A background save with nothing to write, as a stand-in. */
  private class NoRows extends ElectiveBigSave.Work {
    public override Integer write(Integer most) {
      return 0;
    }
    public override void finish() {
      return;
    }
  }

  private static Boolean inRecycleBin(Id campId) {
    return [
        SELECT Id
        FROM Camp__c
        WHERE Id = :campId AND IsDeleted = TRUE
        ALL ROWS
      ]
      .size() == 1;
  }

  // API-1.181: while a change is tried before asking, what a rollback can't take back is never
  // done: no background job starts, nothing is sent, and nothing is emptied from the Recycle Bin.
  // Not trying, rows are emptied.
  @IsTest
  static void whatATryCantTakeBackIsNeverDone() {
    Camp__c tried = TestData.camp('Synthetic Camp Tried');
    Camp__c done = TestData.camp('Synthetic Camp Done');
    // A background save, held by the test rather than started.
    ElectiveBigSave.holdInTest = true;
    ElectiveBigSave.begin(new NoRows());
    Test.startTest();
    AgentAskFirst.trying = true;
    Id startedTrying = AgentAskFirst.executeBatch(ElectiveBigSave.held, 1);
    SendLog.deliver(
      new List<Delivery__c>{ new Delivery__c() },
      new List<SendLog.Post>()
    );
    Integer sentTrying = Limits.getQueueableJobs();
    // Emptying the Recycle Bin is a write of its own, after the delete.
    Integer before = Limits.getDmlStatements();
    ElectiveSeatSaves.deleteForGood(new List<Camp__c>{ tried });
    Integer writesTrying = Limits.getDmlStatements() - before;
    AgentAskFirst.trying = false;
    before = Limits.getDmlStatements();
    ElectiveSeatSaves.deleteForGood(new List<Camp__c>{ done });
    Integer writesAfter = Limits.getDmlStatements() - before;
    Test.stopTest();
    Assert.isNotNull(ElectiveBigSave.held, 'a save to start');
    Assert.isNull(startedTrying, 'no background job while trying');
    Assert.areEqual(0, sentTrying, 'nothing sent while trying');
    Assert.areEqual(1, writesTrying, 'deleted, not emptied, while trying');
    Assert.isTrue(inRecycleBin(tried.Id), 'in the Recycle Bin');
    Assert.areEqual(2, writesAfter, 'deleted and emptied when not trying');
  }

  // API-1.181: the test helper that works out a confirm without the try gives the very confirm
  // and words the question gives, so tests using it hold the yes to the same ticket.
  @IsTest
  static void theUntriedConfirmIsTheQuestionsOwn() {
    System.runAs(TestData.scheduler()) {
      keptAsHistory = false;
      Map<String, Object> body = new Map<String, Object>{
        'version' => 'First draft'
      };
      Test.startTest();
      Map<String, Object> asked = sendTo(new Checked(), body);
      String untried = AgentAskFirstTestCalls.confirmUntried(
        new Checked(),
        body,
        '/services/apexrest/v1/delete_version'
      );
      Test.stopTest();
      Assert.isNotNull(untried);
      Assert.areEqual(asked.get('confirm'), untried);
      Assert.areEqual(
        asked.get('preview'),
        AgentAskFirstTestCalls.untriedPreview
      );
    }
  }

  // API-1.106: a change that asks first, run with no preview() read before it, refuses and does
  // nothing; every one of them says so alike (the runner always previews first).
  @IsTest
  static void everyAskFirstChangeRunWithNoQuestionBeforeItRefuses() {
    List<AgentRequest.Change> changes = new List<AgentRequest.Change>{
      new AgentAddSetup(),
      new AgentApplyToOtherWeeks(),
      new AgentAssignElectiveSeats(),
      new AgentChangeSetup(),
      new AgentClearCells.Clear(),
      new AgentClearElectives(),
      new AgentCopySeason(),
      new AgentDeleteLinkedChoice(),
      new AgentDeleteOffering(),
      new AgentDeleteSeason(),
      new AgentDeleteSetup(),
      new AgentDeleteVersion(),
      new AgentFinalize(),
      new AgentForgetLearned(),
      new AgentForgetPattern(),
      new AgentImportSpecialSchedule(),
      new AgentMergeLocations(),
      new AgentSpecialDay(),
      new AgentSpecialFrame(),
      new AgentUndo(),
      new AgentUndoImport(),
      new AgentUpdateToMatch()
    };
    for (AgentRequest.Change change : changes) {
      String said;
      try {
        // replace_edited: the one way the special schedule's import replaces what a person changed.
        change.run(new Map<String, Object>{ 'replace_edited' => true });
      } catch (SchedulingException e) {
        said = e.getMessage();
      }
      Assert.areEqual(
        'Shoresh has to ask before it does this. Nothing was done.',
        said,
        String.valueOf(change)
      );
    }
  }
}
