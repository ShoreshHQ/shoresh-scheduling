/**
 * An AI's move and lock of one elective seat in a full-size run (CORE-6.22): 600 campers at 20
 * times, the run holding all 12,000 seats. Each finds its camper and time in the run it reads for
 * the change, and says what the change left over its seats from that same read (ElectiveRunSeats),
 * so the run is read once, not once to look up and twice more to change and count. The camp is
 * built once by a scheduler. Names are made up.
 *
 * As in ElectiveAssignAgainLargeTest, setup's rows count against the test's first transaction, so
 * setup writes the camp and 8,000 seats, and the last 4,000 are written after Test.startTest().
 */
@IsTest
private class ElectiveRunSeatsLargeTest {
  // Half of Salesforce's limits for one request: queries under 50 of 100, CPU under 5 of 10 s,
  // heap under 3 of 6 MB, read at the request's peaks (HeapPeak.most) and after it.
  private static final Integer HALF_QUERIES = 50;
  private static final Integer HALF_CPU_MS = 5000;
  private static final Integer HALF_HEAP = 3 * 1024 * 1024;
  private static final Integer IN_SETUP = 8000;
  private static final Integer WHOLE_WEEK = 12000;

  private static Integer queriesBefore;
  private static Integer cpuBefore;

  @TestSetup
  static void makeCamp() {
    User scheduler = TestData.scheduler();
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

  /** The run's last 4,000 seats: it then holds all 12,000. */
  private static void fillTheRun(ElectiveSeatsCamp camp) {
    Database.insert(
      ElectiveSeatsCampKept.weekSeatsInPottery(
        camp,
        IN_SETUP,
        WHOLE_WEEK - IN_SETUP
      ),
      AccessLevel.SYSTEM_MODE
    );
  }

  /** One AI request to the web address, its body the first camper's Monday, Period 1 and more. */
  private static Integer post(
    ElectiveSeatsCamp camp,
    Map<String, Object> more,
    AgentRequest.Change door
  ) {
    Map<String, Object> body = new Map<String, Object>{
      'season' => 'Summer 2026',
      'week' => 'Week 1',
      'elective_set' => 'Chugim',
      'camper' => 'Synthetic Camper 1',
      'day' => 'Monday',
      'time' => 'Period 1',
      'seen' => AgentElectives.seenText(camp.runId, 1)
    };
    body.putAll(more);
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();
    CampLabels.forget();
    HeapPeak.most = 0;
    queriesBefore = Limits.getQueries();
    cpuBefore = Limits.getCpuTime();
    AgentRequest.answer(door);
    return RestContext.response.statusCode;
  }

  /** What the request since post() used: queries, CPU and heap under half. */
  private static void assertUnderHalf(String what) {
    Integer queries = Limits.getQueries() - queriesBefore;
    Integer cpu = Limits.getCpuTime() - cpuBefore;
    Integer heap = Limits.getHeapSize();
    Assert.isTrue(
      queries < HALF_QUERIES,
      what + ' used ' + queries + ' queries'
    );
    Assert.isTrue(cpu < HALF_CPU_MS, what + ' used ' + cpu + ' ms of CPU');
    Assert.isTrue(heap < HALF_HEAP, what + ' held ' + heap + ' bytes of heap');
    Assert.isTrue(
      HeapPeak.most > 0 && HeapPeak.most < HALF_HEAP,
      what +
        ' held at most ' +
        HeapPeak.most +
        ' bytes of heap, at ' +
        HeapPeak.mostAt
    );
  }

  private static String answerOf() {
    return (String) ((Map<String, Object>) JSON.deserializeUntyped(
        RestContext.response.responseBody.toString()
      ))
      .get('message');
  }

  // CORE-6.22, API-1.68: move_elective_seat in a run holding 12,000 seats.
  @IsTest
  static void anAiMoveInAFullRunIsUnderHalfTheLimits() {
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(kept)) {
      ElectiveSeatsCamp camp = ElectiveSeatsCampKept.kept(kept);
      Test.startTest();
      fillTheRun(camp);
      Integer status = post(
        camp,
        new Map<String, Object>{ 'elective' => 'Archery' },
        new AgentMoveElectiveSeat()
      );
      assertUnderHalf('A move');
      Test.stopTest();
      Assert.areEqual(200, status, answerOf());
      Assert.areEqual(
        'Moved Synthetic Camper 1 to Archery, locked.',
        answerOf()
      );
    }
  }

  // CORE-6.22, API-1.69: lock_elective_seat in a run holding 12,000 seats.
  @IsTest
  static void anAiLockInAFullRunIsUnderHalfTheLimits() {
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(kept)) {
      ElectiveSeatsCamp camp = ElectiveSeatsCampKept.kept(kept);
      Test.startTest();
      fillTheRun(camp);
      Integer status = post(
        camp,
        new Map<String, Object>{ 'locked' => true },
        new AgentLockElectiveSeat()
      );
      assertUnderHalf('A lock');
      Test.stopTest();
      Assert.areEqual(200, status, answerOf());
      Assert.areEqual('Locked Synthetic Camper 1.', answerOf());
    }
  }
}
