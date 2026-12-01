/**
 * A large camp's program-days save, with the weeks following in the same save (SetupWrite rule
 * 5, WEEK-2.7), stays under half of Salesforce's limits for one request (CORE-6.22). The camp is
 * LargeCampTestData's (40 bunks in four divisions, 10 time blocks, 20 activities, Flagpole every
 * morning) over a whole season of six weeks, Monday 29 June to Friday 7 August 2026. Adding
 * Saturday moves Week 1 to Week 5. Synthetic camp, made by a scheduler.
 */
@IsTest
private class LargeCampWeeksFollowTest {
  // Half of Salesforce's limits for one request: CPU under 5 of 10 s, heap held under 3 of 6 MB,
  // queries under 50 of 100. Not yet measured in an org (2026-12-01): the batch's run measures it.
  private static final Integer HALF_CPU_MS = 5000;
  private static final Integer HALF_HEAP = 3 * 1024 * 1024;
  private static final Integer HALF_QUERIES = 50;

  @TestSetup
  static void makeCamp() {
    User scheduler = ShoreshTestData.scheduler();
    Map<String, Id> ids;
    System.runAs(scheduler) {
      ids = LargeCampTestData.camp();
      // The season's other four weeks, Monday to Friday, as Fill in weeks lays them.
      List<Week__c> more = new List<Week__c>();
      Date monday = Date.newInstance(2026, 7, 13);
      for (Integer i = 0; i < 4; i++) {
        more.add(
          new Week__c(
            Season__c = ids.get('Season'),
            Name = 'Week ' + (i + 3),
            StartDate__c = monday.addDays(7 * i),
            EndDate__c = monday.addDays(7 * i + 4),
            SortOrder__c = i + 3
          )
        );
      }
      Database.insert(more, AccessLevel.SYSTEM_MODE);
    }
    ids.put('Scheduler', scheduler.Id);
    KeptCamp.keepIds(ids);
  }

  /** What one request used, measured from Test.startTest(): under half of each limit. */
  private static void assertUnderHalf(String what, Integer queries) {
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
      what + ' ran ' + queries + ' queries (under ' + HALF_QUERIES + ')'
    );
  }

  /** Week 1 to Week 5 now end on Saturday; Week 6 still ends on the season's last day. */
  private static void assertWeeksFollowed(Id seasonId) {
    List<Week__c> weeks = [
      SELECT EndDate__c
      FROM Week__c
      WHERE Season__c = :seasonId
      ORDER BY StartDate__c
    ];
    Assert.areEqual(6, weeks.size());
    Assert.areEqual(Date.newInstance(2026, 7, 4), weeks[0].EndDate__c);
    Assert.areEqual(Date.newInstance(2026, 8, 1), weeks[4].EndDate__c);
    Assert.areEqual(Date.newInstance(2026, 8, 7), weeks[5].EndDate__c);
  }

  // CORE-6.22, WEEK-2.7: Programs' row save on a large camp, the weeks following in it.
  @IsTest
  static void aLargeCampsProgramDaysRowSaveIsUnderHalfTheLimits() {
    Map<String, Id> ids = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(ids)) {
      Test.startTest();
      RowSaves.Result result = SetupTablesController.saveRow(
        new Program__c(Id = ids.get('Main'), Saturday__c = true),
        new Program__c(Id = ids.get('Main'), Saturday__c = false),
        new ScreenSaves.Extras()
      );
      Integer queries = Limits.getQueries();
      assertUnderHalf('A program\'s new day, saved on Programs', queries);
      Test.stopTest();
      Assert.areEqual(5, result.weeksFollowed.moved.size());
      assertWeeksFollowed(ids.get('Season'));
    }
  }

  // CORE-6.22, WEEK-2.7: Import a list's programs list on a large camp, the weeks following and
  // kept for its Undo.
  @IsTest
  static void aLargeCampsProgramDaysListImportIsUnderHalfTheLimits() {
    Map<String, Id> ids = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(ids)) {
      Map<String, Object> plan = new Map<String, Object>{
        'seasonId' => ids.get('Season'),
        'files' => 'programs.csv',
        'records' => new List<Object>{
          new Map<String, Object>{
            'kind' => 'Program',
            'id' => ids.get('Main'),
            'fields' => new Map<String, Object>{
              'Monday__c' => true,
              'Tuesday__c' => true,
              'Wednesday__c' => true,
              'Thursday__c' => true,
              'Friday__c' => true,
              'Saturday__c' => true
            }
          }
        },
        'remember' => new List<Object>(),
        'forget' => new List<Object>()
      };
      String sent = ImportTestPlans.asSeen(JSON.serialize(plan));
      Test.startTest();
      ImportSetupSaves.Result result = ImportController.saveList(sent);
      Integer queries = Limits.getQueries();
      assertUnderHalf('A program\'s new day, from a list', queries);
      Test.stopTest();
      Assert.areEqual(5, result.changed.get('Week'));
      assertWeeksFollowed(ids.get('Season'));
    }
  }
}
