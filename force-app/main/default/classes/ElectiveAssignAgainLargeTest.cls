/**
 * An AI's Assign again over a full-size run (CORE-6.22): 600 campers at 20 times, the run already
 * holding all 12,000 seats (written directly, 8,000 in setup and 4,000 before the test's
 * request: one transaction writes at most 10,000 rows), every one moved by the Assign again, so
 * its preview reads 12,000 seats while 12,000 are sent and its save reads and changes them all;
 * and the read the connector makes before every Assign (GET), over that full run. The camp is
 * built once by a scheduler. Names are made up.
 */
@IsTest
private class ElectiveAssignAgainLargeTest {
  // Half of Salesforce's limits for one request: queries under 50 of 100, CPU under 5 of 10 s,
  // heap under 3 of 6 MB, read at the request's peaks (HeapPeak.most) and after it.
  private static final Integer HALF_QUERIES = 50;
  private static final Integer HALF_CPU_MS = 5000;
  private static final Integer HALF_HEAP = 3 * 1024 * 1024;
  // Seats written in setup: with the camp's own rows (600 campers, their 600 choices, the week)
  // about 9,250 of the 10,000 rows one transaction may write; the rest go in before the request.
  private static final Integer IN_SETUP = 8000;
  private static final Integer WHOLE_WEEK = 12000;

  @TestSetup
  static void makeCamp() {
    User scheduler = ShoreshTestData.scheduler();
    Map<String, Id> kept;
    System.runAs(scheduler) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(600).wholeWeek();
      Database.insert(
        ElectiveSeatsCampKept.weekSeatsInPottery(camp, 0, IN_SETUP),
        AccessLevel.SYSTEM_MODE
      );
      kept = ElectiveSeatsCampKept.toKeep(camp);
    }
    kept.put('Scheduler', scheduler.Id);
    KeptCamp.keepIds(kept);
  }

  /** The camp, its run holding all 12,000 seats, every one in Pottery (call inside runAs). */
  private static ElectiveSeatsCamp fullRun(Map<String, Id> kept) {
    ElectiveSeatsCamp camp = ElectiveSeatsCampKept.kept(kept);
    Database.insert(
      ElectiveSeatsCampKept.weekSeatsInPottery(
        camp,
        IN_SETUP,
        WHOLE_WEEK - IN_SETUP
      ),
      AccessLevel.SYSTEM_MODE
    );
    return camp;
  }

  /** What one request used, from Test.startTest(): queries, CPU and heap under half. */
  private static void assertUnderHalf(String what) {
    Integer queries = Limits.getQueries();
    Integer cpu = Limits.getCpuTime();
    Integer heap = Limits.getHeapSize();
    Assert.isTrue(
      queries < HALF_QUERIES,
      what + ' used ' + queries + ' queries'
    );
    Assert.isTrue(cpu < HALF_CPU_MS, what + ' used ' + cpu + ' ms of CPU');
    Assert.isTrue(heap < HALF_HEAP, what + ' held ' + heap + ' bytes of heap');
    Assert.isTrue(
      HeapPeak.most > 0 && HeapPeak.most < HALF_HEAP,
      what + ' held at most ' + HeapPeak.most + ' bytes of heap'
    );
  }

  // CORE-6.22, API-1.67: the connector's read before Assign (GET /v1/assign_elective_seats: the
  // run as the screen opens it, ElectiveSeatsController.openRun) over a run holding 12,000 seats.
  @IsTest
  static void anAiReadOfAFullRunIsUnderHalfTheLimits() {
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(kept)) {
      fullRun(kept);
      CampLabels.forget();
      HeapPeak.most = 0;
      Test.startTest();
      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'GET';
      RestContext.request.addParameter('season', 'Summer 2026');
      RestContext.request.addParameter('week', 'Week 1');
      RestContext.request.addParameter('elective_set', 'Chugim');
      RestContext.response = new RestResponse();
      AgentAssignElectiveSeats.get();
      Integer status = RestContext.response.statusCode;
      Integer size = RestContext.response.responseBody.size();
      assertUnderHalf('The read before Assign');
      Test.stopTest();
      Assert.areEqual(200, status);
      Assert.isTrue(size > 0, 'The run read');
    }
  }

  // CORE-6.22, API-1.67, API-1.106: Assign again over a run holding all 12,000 seats, every one
  // moved, through its web address: asked first, then confirmed under half the limits, its save
  // started in parts.
  @IsTest
  static void anAiAssignAgainOverAFullRunIsUnderHalfTheLimits() {
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(kept)) {
      ElectiveSeatsCamp camp = fullRun(kept);
      ElectiveBigSave.holdInTest = true;
      Map<String, Object> asked = ElectiveSeatsCampKept.assignThroughAnAi(
        ElectiveSeatsCampKept.everyoneInDramaFromAnAi(camp, null)
      );
      Assert.areEqual(200, asked.get('status'), String.valueOf(asked));
      String preview = (String) asked.get('preview');
      Assert.isTrue(
        preview.contains('12000 seats moved to another elective.'),
        preview
      );
      Blob yes = ElectiveSeatsCampKept.everyoneInDramaFromAnAi(
        camp,
        (String) asked.get('confirm')
      );
      asked = null;
      CampLabels.forget();
      HeapPeak.most = 0;

      Test.startTest();
      Map<String, Object> done = ElectiveSeatsCampKept.assignThroughAnAi(yes);
      yes = null;
      Integer queries = Limits.getQueries();
      Integer cpu = Limits.getCpuTime();
      Integer heap = Limits.getHeapSize();
      Test.stopTest();

      Assert.areEqual(200, done.get('status'), String.valueOf(done));
      Assert.isTrue(
        ((String) done.get('message')).contains('are being saved'),
        (String) done.get('message')
      );
      Assert.areEqual(
        WHOLE_WEEK,
        [
            SELECT SaveTotal__c
            FROM ElectiveRun__c
            WHERE Id = :camp.runId
            WITH SYSTEM_MODE
          ]
          .SaveTotal__c
          .intValue(),
        'Every seat moved, written in parts'
      );
      Assert.isTrue(
        queries < HALF_QUERIES,
        'Assign again used ' + queries + ' queries'
      );
      Assert.isTrue(
        cpu < HALF_CPU_MS,
        'Assign again used ' + cpu + ' ms of CPU'
      );
      Assert.isTrue(
        heap < HALF_HEAP,
        'Assign again held ' + heap + ' bytes of heap'
      );
      Assert.isTrue(
        HeapPeak.most > 0 && HeapPeak.most < HALF_HEAP,
        'Assign again held at most ' + HeapPeak.most + ' bytes of heap'
      );
    }
  }
}
