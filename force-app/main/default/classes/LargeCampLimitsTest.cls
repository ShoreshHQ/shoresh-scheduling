/**
 * A large camp's week stays under half of Salesforce's limits for one request (CORE-6.22): on
 * LargeCampTestData's camp (40 groups x 10 time blocks x 5 days, 2,000 cells a week, built
 * once by a scheduler), the heaviest requests through the screens (opening the week, the Generate
 * save, Publish, Apply to other weeks) and through an AI (week_view, read_week_draft,
 * week_checks) each stay under half the CPU time and the heap held. Their queries don't grow
 * with the week's size (GeneratedLimitsTest, AgentLimitsTest). Synthetic camp.
 */
@IsTest
private class LargeCampLimitsTest {
  // Half of Salesforce's limits for one request: CPU under 5 of 10 s, heap held under 3 of 6 MB.
  // Apex gives only the heap held at a moment, not the most a request reached; the most is
  // bounded by the request finishing inside Salesforce's 6 MB.
  private static final Integer HALF_CPU_MS = 5000;
  private static final Integer HALF_HEAP = 3 * 1024 * 1024;

  @TestSetup
  static void makeCamp() {
    User scheduler = ShoreshTestData.scheduler();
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

  /** What one request used, measured from Test.startTest(): CPU and heap under half. */
  private static void assertUnderHalf(String what) {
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
  }

  /** Week 1 as read, every Open cell filled as a generated week would be. */
  private static GeneratedWeek.Save filledWeek() {
    GeneratedWeek.Save save = GeneratedTestData.request(
      GeneratedTestData.inputs(),
      GeneratedSaves.GENERATE,
      1
    );
    for (Integer d = 0; d < save.days.size(); d++) {
      GeneratedWeek.Day day = save.days[d];
      for (Integer g = 0; g < day.groupIds.size(); g++) {
        List<String> cells = day.rows[g].split(',', -1);
        for (Integer b = 0; b < cells.size(); b++) {
          if (String.isBlank(cells[b])) {
            GeneratedTestData.put(
              day,
              GeneratedTestData.at(g, b),
              LargeCampTestData.activityAt(g, b, d)
            );
          }
        }
      }
    }
    return save;
  }

  /** Week 1 generated (its first Generate), as the screen saves it; answers the draft. */
  private static Id generatedWeek() {
    return GeneratedTestData.save(filledWeek()).scheduleId;
  }

  /** One AI read (a GET with these fields); answers [status, text]. */
  private static List<Object> askedByAnAi(
    AgentRequest.Read door,
    Map<String, Object> asked
  ) {
    RestContext.request = new RestRequest();
    RestContext.response = new RestResponse();
    RestContext.request.httpMethod = 'GET';
    for (String key : asked.keySet()) {
      RestContext.request.addParameter(key, String.valueOf(asked.get(key)));
    }
    AgentRequest.answer(door);
    return new List<Object>{
      RestContext.response.statusCode,
      RestContext.response.responseBody.toString()
    };
  }

  private static Map<String, Object> mainWeek() {
    return new Map<String, Object>{
      'season' => 'Summer 2026',
      'week' => 'Week 1',
      'program' => 'Main'
    };
  }

  // ---------------------------------------------------------------- the screens

  // CORE-6.22: opening a large week on Generated Schedule, generated (every cell of its draft
  // filled, its days and stamps) and published, so the opening compares the two.
  @IsTest
  static void openingALargeWeekIsUnderHalfTheLimits() {
    Map<String, Id> ids = sharedCamp();
    System.runAs(KeptCamp.scheduler(ids)) {
      Id draftId = generatedWeek();
      publishedDirectly(ids);
      Test.startTest();
      GeneratedInputs.Inputs read = GeneratedTestData.inputs();
      assertUnderHalf('Opening a large week');
      Test.stopTest();
      Assert.areEqual(draftId, read.scheduleId, 'The draft read');
      Assert.isNotNull(read.published, 'With its published week');
      Assert.areEqual(5, read.days.size());
      Assert.areEqual(
        LargeCampTestData.LARGE_GROUPS,
        read.days[0].groups.size()
      );
      Assert.areEqual(
        LargeCampTestData.LARGE_BLOCKS,
        read.days[0].blocks.size()
      );
    }
  }

  // CORE-6.22, CORE-6.29: the setup a list or worksheet review starts from, with its stamp, on a
  // large camp with 600 campers: one request under half the limits, in bounded queries.
  @IsTest
  static void aLargeCampsSetupToReviewIsUnderHalfTheLimits() {
    Map<String, Id> ids = sharedCamp();
    System.runAs(KeptCamp.scheduler(ids)) {
      List<Camper__c> campers = new List<Camper__c>();
      for (Integer i = 0; i < 600; i++) {
        campers.add(
          new Camper__c(
            Season__c = ids.get('Season'),
            Name = 'Synthetic Camper ' + i,
            CamperNumber__c = 'SYN-' + String.valueOf(i).leftPad(4, '0')
          )
        );
      }
      Database.insert(campers, AccessLevel.USER_MODE);
      Test.startTest();
      SeasonSetupReader.SeasonSetup setup = ImportController.getSetupToReview(
        ids.get('Season'),
        ids.get('Camp')
      );
      Integer queries = Limits.getQueries();
      assertUnderHalf('The setup to review, with its stamp');
      Test.stopTest();
      Assert.isNotNull(setup.seen);
      Assert.areEqual(ids.get('Season'), setup.season.Id);
      // Bound: half of a request's 100 queries, until it is measured in shoresh-test.
      Assert.isTrue(queries < 50, 'Queries: ' + queries);
    }
  }

  // CORE-6.22: the Generate save of a large week, every cell filled.
  @IsTest
  static void aLargeGenerateSaveIsUnderHalfTheLimits() {
    System.runAs(KeptCamp.scheduler(sharedCamp())) {
      GeneratedWeek.Save save = filledWeek();
      Test.startTest();
      GeneratedWeek.Result result = GeneratedTestData.save(save);
      save = null;
      assertUnderHalf('The Generate save of a large week');
      Test.stopTest();
      Assert.isFalse(result.conflict);
      Assert.isNotNull(result.scheduleId);
    }
  }

  // CORE-6.22: publishing a large week.
  @IsTest
  static void aLargePublishIsUnderHalfTheLimits() {
    System.runAs(KeptCamp.scheduler(sharedCamp())) {
      Id draftId = generatedWeek();
      String revisions = GeneratedScheduleController.previewPublish(draftId)
        .revisions;
      Test.startTest();
      SchedulePublish.Result result = GeneratedScheduleController.publish(
        draftId,
        revisions,
        null
      );
      assertUnderHalf('Publishing a large week');
      Test.stopTest();
      Assert.isFalse(result.draftChanged);
      Assert.areEqual(
        1,
        [
          SELECT COUNT()
          FROM Schedule__c
          WHERE Status__c = :SchedulePublish.PUBLISHED
          WITH SYSTEM_MODE
        ]
      );
    }
  }

  // CORE-6.22, WEEK-6.2: applying a large week to another week, which gets its first draft.
  @IsTest
  static void aLargeApplyToOtherWeeksIsUnderHalfTheLimits() {
    Map<String, Id> ids = sharedCamp();
    System.runAs(KeptCamp.scheduler(ids)) {
      Id draftId = generatedWeek();
      String seen = WeekApplyController.previewApply(
          draftId,
          ids.get('Week 2'),
          null
        )
        .seen;
      Test.startTest();
      WeekApply.Outcome done = WeekApplyController.applyToWeek(
        draftId,
        ids.get('Week 2'),
        seen
      );
      assertUnderHalf('Applying a large week to another');
      Test.stopTest();
      Assert.isTrue(done.applied, String.valueOf(done));
      Assert.isTrue(done.cellsChanging > 0, String.valueOf(done));
    }
  }

  // ---------------------------------------------------------------- an AI

  /**
   * Week 1 published, written directly as Publish writes it (PublishedGuard): every group in an
   * activity at every time, each day.
   */
  private static void publishedDirectly(Map<String, Id> ids) {
    List<TimeBlock__c> blocks = [
      SELECT Id, Name, StartTime__c, EndTime__c
      FROM TimeBlock__c
      WHERE Program__c = :ids.get('Main')
      WITH USER_MODE
      ORDER BY SortOrder__c
    ];
    List<Group__c> groups = [
      SELECT Id, Name
      FROM Group__c
      WHERE Division__r.Program__c = :ids.get('Main')
      WITH USER_MODE
      ORDER BY SortOrder__c
    ];
    Schedule__c published = new Schedule__c(
      Program__c = ids.get('Main'),
      Week__c = ids.get('Week 1'),
      Name = 'Published',
      Status__c = SchedulePublish.PUBLISHED,
      Origin__c = 'Manual'
    );
    PublishedGuard.allow();
    Database.insert(published, AccessLevel.SYSTEM_MODE);
    List<ScheduleDay__c> days = new List<ScheduleDay__c>();
    for (Integer d = 0; d < 5; d++) {
      days.add(
        new ScheduleDay__c(
          Schedule__c = published.Id,
          Date__c = GeneratedTestData.MONDAY.addDays(d),
          Part__c = 1,
          Revision__c = 1,
          GridFormatVersion__c = ScheduleGrid.FORMAT_VERSION,
          Grid__c = publishedDay(blocks, groups, d).toText()
        )
      );
    }
    Database.insert(days, AccessLevel.SYSTEM_MODE);
    PublishedGuard.done();
  }

  /** Day d of the published week; the activities are the camp's (GeneratedTestData.ids). */
  private static ScheduleGrid publishedDay(
    List<TimeBlock__c> blocks,
    List<Group__c> groups,
    Integer d
  ) {
    ScheduleGrid grid = new ScheduleGrid();
    for (TimeBlock__c block : blocks) {
      grid.blocks.add(
        new ScheduleGrid.Block(block.Id, block.Name)
          .at(
            BlankWeek.clock(block.StartTime__c),
            BlankWeek.clock(block.EndTime__c)
          )
      );
    }
    for (Integer a = 1; a <= LargeCampTestData.LARGE_ACTIVITIES; a++) {
      grid.items.add(
        new ScheduleGrid.Item(
          'A',
          GeneratedTestData.ids.get('Activity ' + a),
          'Activity ' + a
        )
      );
    }
    for (Integer g = 0; g < groups.size(); g++) {
      grid.groups.add(new ScheduleGrid.GroupRef(groups[g].Id, groups[g].Name));
      List<String> row = new List<String>();
      for (Integer b = 0; b < blocks.size(); b++) {
        row.add(LargeCampTestData.activityAt(g, b, d).substringAfter(' '));
      }
      grid.rows.add(row);
    }
    return grid;
  }

  // CORE-6.22, API-1.26: an AI's week_view of a large published week.
  @IsTest
  static void anAiViewOfALargeWeekIsUnderHalfTheLimits() {
    Map<String, Id> ids = sharedCamp();
    System.runAs(KeptCamp.scheduler(ids)) {
      publishedDirectly(ids);
      // Camp words read cold, as a request of its own reads them.
      CampLabels.forget();
      Test.startTest();
      List<Object> view = askedByAnAi(
        new AgentWeekView(),
        new Map<String, Object>{ 'season' => 'Summer 2026', 'week' => 'Week 1' }
      );
      assertUnderHalf('week_view of a large week');
      Test.stopTest();
      Assert.areEqual(200, view[0], (String) view[1]);
      Assert.isTrue(((String) view[1]).contains('Bunk 40'), 'Every group');
    }
  }

  // CORE-6.22: an AI's read of a large week's draft.
  @IsTest
  static void anAiReadOfALargeDraftIsUnderHalfTheLimits() {
    System.runAs(KeptCamp.scheduler(sharedCamp())) {
      generatedWeek();
      CampLabels.forget();
      Test.startTest();
      List<Object> draft = askedByAnAi(new AgentChecks('draft'), mainWeek());
      assertUnderHalf('read_week_draft of a large week');
      Test.stopTest();
      Assert.areEqual(200, draft[0], (String) draft[1]);
    }
  }

  // CORE-6.22: an AI's read of a large week's checks.
  @IsTest
  static void anAiReadOfALargeWeeksChecksIsUnderHalfTheLimits() {
    System.runAs(KeptCamp.scheduler(sharedCamp())) {
      generatedWeek();
      CampLabels.forget();
      Test.startTest();
      List<Object> checks = askedByAnAi(new AgentChecks('checks'), mainWeek());
      assertUnderHalf('week_checks of a large week');
      Test.stopTest();
      Assert.areEqual(200, checks[0], (String) checks[1]);
    }
  }
}
