/**
 * An AI's clear_week of a large Manual Build week and that clear's Undo stay under half of
 * Salesforce's limits for one request (CORE-6.22): on LargeCampTestData's camp (40 groups x 10
 * time blocks x 5 days), every cell after Flagpole's filled, the confirmed clear (1,800 runs) and
 * its confirmed Undo (the runs back), each through its web address as the connector sends it,
 * stay under half the CPU time, the queries, and the heap, held after and at their peaks
 * (HeapPeak). Synthetic camp.
 */
@IsTest
private class LargeCampClearTest {
  // Half of Salesforce's limits for one request: CPU under 5 of 10 s, heap under 3 of 6 MB, 50
  // of 100 queries.
  private static final Integer HALF_CPU_MS = 5000;
  private static final Integer HALF_HEAP = 3 * 1024 * 1024;
  private static final Integer HALF_QUERIES = 50;
  private static final String CLEARED = 'Cleared Week 1';

  @TestSetup
  static void makeCamp() {
    User scheduler = TestData.scheduler();
    Map<String, Id> ids;
    System.runAs(scheduler) {
      ids = LargeCampTestData.camp();
    }
    ids.put('Scheduler', scheduler.Id);
    KeptCamp.keepIds(ids);
  }

  /** Setup's camp, kept where GeneratedTestData's helpers read it; call before System.runAs. */
  private static Map<String, Id> sharedCamp() {
    Map<String, Id> ids = KeptCamp.keptIds();
    GeneratedTestData.ids = ids;
    return ids;
  }

  private static Map<String, Object> mainWeek() {
    return new Map<String, Object>{
      'season' => 'Summer 2026',
      'week' => 'Week 1',
      'program' => 'Main'
    };
  }

  /**
   * Week 1 started on Manual Build; when filled, every time block after Flagpole's holds its
   * activity (activityAt), written as Manual Build's save writes its days. Answers the draft.
   */
  private static Id manualWeek(Boolean filled) {
    Map<String, Id> ids = GeneratedTestData.ids;
    Id draftId = ManualDrafts.start(ids.get('Main'), ids.get('Week 1')).draftId;
    if (!filled) {
      return draftId;
    }
    List<ScheduleDaySaves.DaySave> saves = new List<ScheduleDaySaves.DaySave>();
    List<ScheduleDays.DayGrid> days = ScheduleDays.read(draftId);
    for (Integer d = 0; d < days.size(); d++) {
      ScheduleGrid grid = days[d].grid;
      Integer first = grid.items.size();
      for (Integer a = 1; a <= LargeCampTestData.LARGE_ACTIVITIES; a++) {
        grid.items.add(
          new ScheduleGrid.Item(
            'A',
            String.valueOf(ids.get('Activity ' + a)),
            'Activity ' + a
          )
        );
      }
      for (Integer g = 0; g < grid.rows.size(); g++) {
        for (Integer b = 1; b < grid.rows[g].size(); b++) {
          grid.rows[g][b] = String.valueOf(
            first +
            Integer.valueOf(
              LargeCampTestData.activityAt(g, b, d).substringAfter(' ')
            )
          );
        }
      }
      saves.add(
        new ScheduleDaySaves.DaySave(days[d].day, grid, days[d].revision)
      );
    }
    ScheduleDaySaves.write(draftId, saves);
    return draftId;
  }

  /**
   * Week 1 cleared, as the connector sends clear_week (the week editor's clearAllStep): one run per
   * cell after Flagpole's, 40 groups x 9 time blocks x 5 days (1,800 runs), each from its activity
   * to Open (back: from Open to its activity, last first, as Undo sends them).
   */
  private static List<Object> clearRuns(Boolean back) {
    Map<String, Id> ids = GeneratedTestData.ids;
    List<TimeBlock__c> blocks = [
      SELECT Id
      FROM TimeBlock__c
      WHERE Program__c = :ids.get('Main')
      WITH USER_MODE
      ORDER BY SortOrder__c
    ];
    List<Group__c> groups = [
      SELECT Id
      FROM Group__c
      WHERE Division__r.Program__c = :ids.get('Main')
      WITH USER_MODE
      ORDER BY SortOrder__c
    ];
    List<Object> runs = new List<Object>();
    for (Integer d = 0; d < 5; d++) {
      String day = String.valueOf(GeneratedTestData.MONDAY.addDays(d));
      for (Integer g = 0; g < groups.size(); g++) {
        for (Integer b = 1; b < blocks.size(); b++) {
          String held = 'A:' + ids.get(LargeCampTestData.activityAt(g, b, d));
          // One cell's run from its activity to Open, as sent on Manual Build (no locks).
          runs.add(
            new Map<String, Object>{
              'day' => day,
              'groupId' => groups[g].Id,
              'firstBlockId' => blocks[b].Id,
              'blockIds' => new List<Object>{ blocks[b].Id },
              'before' => new List<Object>{ held },
              'after' => new List<Object>{ '' }
            }
          );
        }
      }
    }
    // Undo sends them last first, as the editor's history does.
    return back ? reversed(runs) : runs;
  }

  /** The runs back, last first, each from what it left to what it held (moves.js inverse). */
  private static List<Object> reversed(List<Object> runs) {
    List<Object> back = new List<Object>();
    for (Integer i = runs.size() - 1; i >= 0; i--) {
      Map<String, Object> run = new Map<String, Object>(
        (Map<String, Object>) runs[i]
      );
      run.put('before', ((Map<String, Object>) runs[i]).get('after'));
      run.put('after', ((Map<String, Object>) runs[i]).get('before'));
      back.add(run);
    }
    return back;
  }

  /** clear_week as the connector sends it, as text. */
  private static String clearWeekBody() {
    List<Object> preview = new List<Object>();
    for (Integer g = 1; g <= LargeCampTestData.LARGE_GROUPS; g++) {
      preview.add('Bunk ' + g + ' · Monday to Friday: 45 activities');
    }
    preview.add(
      'The week as it is now is kept in Versions as "Before Clear Week 1".'
    );
    Map<String, Object> body = mainWeek();
    body.put('change', CLEARED);
    body.put('said', '');
    body.put('runs', clearRuns(false));
    body.put('preview', preview);
    return JSON.serialize(body);
  }

  /** undo_last_change of the clear as the connector sends it: held, with the runs back. */
  private static String clearUndoBody(Id draftId) {
    // Made as the clear makes it (Manual Build: no revision), with the runs the connector adds.
    Map<String, Object> held = (Map<String, Object>) JSON.deserializeUntyped(
      JSON.serialize(
        AgentUndoRecord.edit(draftId, CLEARED)
          .after(null)
          .keeping(null, 'Before Clear Week 1')
          .record()
      )
    );
    held.put('runs', clearRuns(true));
    Map<String, Object> body = mainWeek();
    body.put(
      'held',
      new Map<String, Object>{ String.valueOf(draftId) => held }
    );
    return JSON.serialize(body);
  }

  /** The next AI request, sent to its web address as text (body), as the connector sends it. */
  private static void sentByAnAi(String address, String body) {
    RestContext.request = new RestRequest();
    RestContext.request.requestURI = '/services/apexrest/v1/' + address;
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(body);
    RestContext.response = new RestResponse();
  }

  /** The request sent (sentByAnAi) answered at its web address; answers its answer and status. */
  private static Map<String, Object> answeredAt(String address) {
    if (address == 'clear_cells') {
      AgentClearCells.post();
    } else {
      AgentUndo.post();
    }
    Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    answer.put('status', RestContext.response.statusCode);
    return answer;
  }

  /**
   * The request asked first; answers it with the confirm it gave, as the AI sends it again after
   * the person's yes.
   */
  private static String askedThenYes(String address, String body) {
    sentByAnAi(address, body);
    Map<String, Object> asked = answeredAt(address);
    Assert.areEqual(200, asked.get('status'), String.valueOf(asked));
    Assert.isNotNull(asked.get('confirm'), String.valueOf(asked));
    return '{"confirm":"' + asked.get('confirm') + '",' + body.substring(1);
  }

  /** The one request since Test.startTest(): queries, CPU and heap under half, at its peaks too. */
  private static void assertRequestUnderHalf(String what, Integer queries) {
    Integer cpu = Limits.getCpuTime();
    Integer heap = Limits.getHeapSize();
    Assert.isTrue(
      cpu < HALF_CPU_MS,
      what + ' used ' + cpu + ' ms of CPU (under ' + HALF_CPU_MS + ')'
    );
    Assert.isTrue(
      heap < HALF_HEAP,
      what + ' held ' + heap + ' bytes of heap (under ' + HALF_HEAP + ')'
    );
    Assert.isTrue(
      queries < HALF_QUERIES,
      what + ' used ' + queries + ' queries'
    );
    Assert.isTrue(
      HeapPeak.most > 0 && HeapPeak.most < HALF_HEAP,
      what +
        ' held at most ' +
        HeapPeak.most +
        ' bytes of heap, at ' +
        HeapPeak.mostAt
    );
  }

  /** How many cells after Flagpole's hold their activity (activityAt), across the week. */
  private static Integer cellsFilled(Id draftId) {
    Integer filled = 0;
    List<ScheduleDays.DayGrid> days = ScheduleDays.read(draftId);
    for (Integer d = 0; d < days.size(); d++) {
      for (Integer g = 0; g < days[d].grid.groups.size(); g++) {
        List<String> slots = SlotIds.ofRow(days[d].grid, g);
        for (Integer b = 1; b < slots.size(); b++) {
          if (
            slots[b] ==
            'A:' +
            GeneratedTestData.ids.get(LargeCampTestData.activityAt(g, b, d))
          ) {
            filled++;
          }
        }
      }
    }
    return filled;
  }

  // CORE-6.22, API-1.143, WEEK-6.15: an AI's clear_week of a large Manual Build week, every cell
  // after Flagpole's filled (1,800 runs), confirmed, through POST /v1/clear_cells.
  @IsTest
  static void anAiClearOfALargeWeekIsUnderHalfTheLimits() {
    System.runAs(KeptCamp.scheduler(sharedCamp())) {
      Id draftId = manualWeek(true);
      String yes = askedThenYes('clear_cells', clearWeekBody());
      CampLabels.forget();
      Test.startTest();
      // The body sent, held by the request as a real one holds it.
      sentByAnAi('clear_cells', yes);
      HeapPeak.most = 0;
      Integer queriesBefore = Limits.getQueries();
      Map<String, Object> done = answeredAt('clear_cells');
      assertRequestUnderHalf(
        'clear_week of a large week',
        Limits.getQueries() - queriesBefore
      );
      Test.stopTest();
      Assert.areEqual(200, done.get('status'), String.valueOf(done));
      Assert.areEqual(
        'Cleared Week 1. The week as it was is kept in Versions as "Before Clear Week 1".',
        done.get('message')
      );
      Assert.areEqual(0, cellsFilled(draftId), 'Every cell cleared');
    }
  }

  // CORE-6.22, API-1.14: an AI's Undo of that clear (its 1,800 runs back, as the connector holds
  // them), confirmed, through POST /v1/undo_last_change.
  @IsTest
  static void anAiUndoOfALargeClearIsUnderHalfTheLimits() {
    System.runAs(KeptCamp.scheduler(sharedCamp())) {
      // The week as the clear left it: Flagpole, and every other cell Open.
      Id draftId = manualWeek(false);
      String yes = askedThenYes('undo_last_change', clearUndoBody(draftId));
      CampLabels.forget();
      Test.startTest();
      // The body sent, held by the request as a real one holds it.
      sentByAnAi('undo_last_change', yes);
      HeapPeak.most = 0;
      Integer queriesBefore = Limits.getQueries();
      Map<String, Object> done = answeredAt('undo_last_change');
      assertRequestUnderHalf(
        'Undo of a large week\'s clear',
        Limits.getQueries() - queriesBefore
      );
      Test.stopTest();
      Assert.areEqual(200, done.get('status'), String.valueOf(done));
      Assert.areEqual('Undone: Cleared Week 1.', done.get('message'));
      Assert.areEqual(
        LargeCampTestData.LARGE_GROUPS *
          (LargeCampTestData.LARGE_BLOCKS - 1) *
          5,
        cellsFilled(draftId),
        'Every cell back'
      );
    }
  }
}
