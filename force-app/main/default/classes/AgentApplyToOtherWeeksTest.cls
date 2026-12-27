/**
 * apply_to_other_weeks through an agent or the command line (docs/protocol/api.md API-1.125), on
 * SetTimeTestData's synthetic camp with numbered days: it asks first, its confirm holds only for
 * the weeks as they were, and the answer lists what locks keep and what can't go. With its days
 * named, either screen's Apply, and Generated Schedule's Copy from another week (from, API-1.180).
 */
@IsTest
private class AgentApplyToOtherWeeksTest {
  private static final Date W1 = Date.newInstance(2026, 6, 29);

  private static Map<String, Id> ids;

  private static Id numberedCampWithSwim() {
    return manualCampWithSwim(true);
  }

  /** Week 1's Manual Build with Swim for Group A Monday Period 2, the days numbered or named. */
  private static Id manualCampWithSwim(Boolean numbered) {
    SetTimeGuard.defer();
    try {
      ids = SetTimeTestData.camp();
      SetTimeGuard.checkPending();
    } finally {
      SetTimeGuard.resume();
    }
    Database.update(
      new Season__c(Id = ids.get('Season'), NumberedDays__c = numbered),
      AccessLevel.SYSTEM_MODE
    );
    SlotRunsTestData.useBlocks(
      new List<Id>{ ids.get('Period 1'), ids.get('Period 2'), ids.get('Lunch') }
    );
    Id source = ManualDrafts.startWith(
        new GeneratedSetup(ids.get('Main'), ids.get('Week 1'))
      )
      .draftId;
    SlotEdits.Result saved = ManualBuildController.saveSlots(
      source,
      new List<SlotEdits.Edit>{
        SlotRunsTestData.edit(
          SlotRunsTestData.at(W1, ids.get('Group A'), ids.get('Period 2')),
          new List<String>{ '' },
          new List<String>{ 'A:' + ids.get('Swim') }
        )
      }
    );
    Assert.isTrue(saved.conflicts.isEmpty());
    return source;
  }

  private static Map<String, Object> ask(Map<String, Object> more) {
    Map<String, Object> body = new Map<String, Object>{
      'week' => 'Week 1',
      'to_week' => 'Week 2',
      'program' => 'Main'
    };
    body.putAll(more);
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestURI = '/v1/apply_to_other_weeks';
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();
    AgentApplyToOtherWeeks.post();
    Map<String, Object> answered = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    return new Map<String, Object>{
      'status' => RestContext.response.statusCode,
      'message' => answered.get('message'),
      'confirm' => answered.get('confirm')
    };
  }

  private static Integer manualDraftsOfWeek2() {
    Id week = ids.get('Week 2');
    return [
      SELECT COUNT()
      FROM Schedule__c
      WHERE Week__c = :week AND Status__c = 'Draft' AND Origin__c = 'Manual'
      WITH SYSTEM_MODE
    ];
  }

  // API-1.125, API-1.106: nothing without its confirm; with it, the screen's own apply.
  @IsTest
  static void itAsksFirstThenAppliesWithItsConfirm() {
    System.runAs(TestData.scheduler()) {
      numberedCampWithSwim();
      // The ask before the test's limits: it tries the apply as the yes would (API-1.181).
      Map<String, Object> first = ask(new Map<String, Object>());
      String words = (String) first.get('message');
      Assert.areEqual(200, first.get('status'), words);
      Assert.isTrue(words.startsWith(AgentAskFirst.NOT_YET), words);
      Assert.isTrue(words.contains('1 cell changes'), words);
      Assert.areEqual(0, manualDraftsOfWeek2(), 'Nothing done yet');
      Test.startTest();
      Map<String, Object> done = ask(
        new Map<String, Object>{ 'confirm' => first.get('confirm') }
      );
      Test.stopTest();
      Assert.areEqual(200, done.get('status'), (String) done.get('message'));
      Assert.isTrue(
        ((String) done.get('message'))
          .startsWith('Applied Week 1 (Main, Manual Build) to Week 2'),
        (String) done.get('message')
      );
      Assert.areEqual(1, manualDraftsOfWeek2());
    }
  }

  // API-1.106: run on its own, with no question before it, it refuses and applies nothing.
  @IsTest
  static void runWithNoQuestionBeforeItIsRefusedAndAppliesNothing() {
    System.runAs(TestData.scheduler()) {
      numberedCampWithSwim();
      String said;
      Test.startTest();
      try {
        new AgentApplyToOtherWeeks()
          .run(
            new Map<String, Object>{
              'week' => 'Week 1',
              'to_week' => 'Week 2',
              'program' => 'Main'
            }
          );
      } catch (SchedulingException e) {
        said = e.getMessage();
      }
      Test.stopTest();
      Assert.areEqual(
        'Shoresh has to ask before it does this. Nothing was done.',
        said
      );
      Assert.areEqual(0, manualDraftsOfWeek2());
    }
  }

  // API-1.125, API-1.106: a confirm from before someone saved either week is refused.
  @IsTest
  static void aConfirmFromBeforeAChangeIsRefused() {
    System.runAs(TestData.scheduler()) {
      Id source = numberedCampWithSwim();
      // The ask before the test's limits: it tries the apply as the yes would (API-1.181).
      Object confirm = ask(new Map<String, Object>()).get('confirm');
      Test.startTest();
      SlotEdits.Result saved = ManualBuildController.saveSlots(
        source,
        new List<SlotEdits.Edit>{
          SlotRunsTestData.edit(
            SlotRunsTestData.at(W1, ids.get('Group B'), ids.get('Period 1')),
            new List<String>{ '' },
            new List<String>{ 'A:' + ids.get('Soccer') }
          )
        }
      );
      Assert.isTrue(saved.conflicts.isEmpty());
      Map<String, Object> refused = ask(
        new Map<String, Object>{ 'confirm' => confirm }
      );
      Test.stopTest();
      Assert.areEqual(409, refused.get('status'));
      Assert.areEqual(0, manualDraftsOfWeek2());
    }
  }

  // API-1.125: a week that isn't the season's is refused, naming the weeks there are.
  @IsTest
  static void aWeekThatIsntThereIsRefused() {
    System.runAs(TestData.scheduler()) {
      numberedCampWithSwim();
      Test.startTest();
      Map<String, Object> refused = ask(
        new Map<String, Object>{ 'to_week' => 'Week 99' }
      );
      Test.stopTest();
      Assert.areEqual(400, refused.get('status'));
      Assert.areEqual(0, manualDraftsOfWeek2());
    }
  }

  /**
   * The camp with its days named: Week 1's Generated Schedule with Swim for Group A Monday
   * Period 2, kept as the version "Before the trip".
   */
  private static Id weeklyCampWithSwim() {
    SetTimeGuard.defer();
    try {
      ids = SetTimeTestData.camp();
      SetTimeGuard.checkPending();
    } finally {
      SetTimeGuard.resume();
    }
    SlotRunsTestData.useBlocks(
      new List<Id>{ ids.get('Period 1'), ids.get('Period 2'), ids.get('Lunch') }
    );
    GeneratedSetup setup = new GeneratedSetup(
      ids.get('Main'),
      ids.get('Week 1')
    );
    Id source = GeneratedDrafts.startBlank(setup, setup.blankWeek());
    for (ScheduleDays.DayGrid day : ScheduleDays.read(source)) {
      if (day.day == W1) {
        Integer g = SlotIds.indexOf(day.grid.groupIds(), ids.get('Group A'));
        Integer b = SlotIds.indexOf(day.grid.blockIds(), ids.get('Period 2'));
        day.grid.items.add(new ScheduleGrid.Item('A', ids.get('Swim'), 'Swim'));
        day.grid.rows[g][b] = String.valueOf(day.grid.items.size());
        ScheduleDaySaves.write(
          source,
          new List<ScheduleDaySaves.DaySave>{
            new ScheduleDaySaves.DaySave(day.day, day.grid, day.revision)
          }
        );
      }
    }
    GeneratedScheduleController.saveVersion(source, 'Before the trip');
    return source;
  }

  private static Integer generatedDraftsOfWeek2() {
    Id week = ids.get('Week 2');
    return [
      SELECT COUNT()
      FROM Schedule__c
      WHERE Week__c = :week AND Status__c = 'Draft' AND Origin__c = 'Generated'
      WITH SYSTEM_MODE
    ];
  }

  // API-1.125, WEEK-6.19 (Greg 2026-12-05): with days named, Generated Schedule's week is applied
  // by weekday, as the screen applies it.
  @IsTest
  static void aNamedDaysSeasonsGeneratedScheduleIsApplied() {
    System.runAs(TestData.scheduler()) {
      weeklyCampWithSwim();
      Test.startTest();
      Map<String, Object> first = ask(new Map<String, Object>());
      Map<String, Object> done = ask(
        new Map<String, Object>{ 'confirm' => first.get('confirm') }
      );
      Test.stopTest();
      Assert.areEqual(200, done.get('status'), (String) done.get('message'));
      Assert.isTrue(
        ((String) done.get('message'))
          .startsWith('Applied Week 1 (Main, Generated Schedule) to Week 2'),
        (String) done.get('message')
      );
      Assert.areEqual(1, generatedDraftsOfWeek2());
    }
  }

  // API-1.125, WEEK-6.19 (Greg 2026-12-10): with days named, a Manual Build week is applied by
  // weekday too, once asked.
  @IsTest
  static void aNamedDaysSeasonsManualBuildIsApplied() {
    System.runAs(TestData.scheduler()) {
      manualCampWithSwim(false);
      Map<String, Object> manual = new Map<String, Object>{
        'schedule' => 'Manual Build'
      };
      // The ask before the test's limits: it tries the apply as the yes would (API-1.181).
      Map<String, Object> first = ask(manual);
      Assert.areEqual(0, manualDraftsOfWeek2(), 'Nothing done yet');
      manual.put('confirm', first.get('confirm'));
      Test.startTest();
      Map<String, Object> done = ask(manual);
      Test.stopTest();
      Assert.areEqual(200, done.get('status'), (String) done.get('message'));
      Assert.isTrue(
        ((String) done.get('message'))
          .startsWith('Applied Week 1 (Main, Manual Build) to Week 2'),
        (String) done.get('message')
      );
      Assert.areEqual(1, manualDraftsOfWeek2());
    }
  }

  // API-1.180, WEEK-6.20 (Greg 2026-12-05): from names one of the week's schedules as the
  // screen's list does; it asks first with the screen's preview, then copies it onto to_week's
  // Generated Schedule.
  @IsTest
  static void fromCopiesAVersionAfterAskingFirst() {
    System.runAs(TestData.scheduler()) {
      weeklyCampWithSwim();
      Test.startTest();
      Integer before = Limits.getQueries();
      Map<String, Object> first = ask(
        new Map<String, Object>{ 'from' => 'Before the trip' }
      );
      Integer asking = Limits.getQueries() - before;
      String words = (String) first.get('message');
      Assert.areEqual(200, first.get('status'), words);
      Assert.isTrue(words.startsWith(AgentAskFirst.NOT_YET), words);
      Assert.isTrue(
        words.contains(
          'This applies Week 1 · Before the trip (version) (Main) to Week 2: 1 cell changes.'
        ),
        words
      );
      Assert.isTrue(words.contains('gets its first Generated Schedule'), words);
      Assert.areEqual(0, generatedDraftsOfWeek2(), 'Nothing done yet');
      before = Limits.getQueries();
      Map<String, Object> done = ask(
        new Map<String, Object>{
          'from' => 'Before the trip',
          'confirm' => first.get('confirm')
        }
      );
      Integer copying = Limits.getQueries() - before;
      Test.stopTest();
      // A whole request well under the limit of 100 (repo CLAUDE.md).
      Assert.isTrue(asking <= 60, 'Asking took ' + asking + ' queries');
      Assert.isTrue(copying <= 75, 'Copying took ' + copying + ' queries');
      Assert.areEqual(200, done.get('status'), (String) done.get('message'));
      Assert.isTrue(
        ((String) done.get('message'))
          .startsWith(
            'Applied Week 1 · Before the trip (version) (Main) to Week 2'
          ),
        (String) done.get('message')
      );
      Assert.areEqual(1, generatedDraftsOfWeek2());
    }
  }

  // API-1.180: a from that isn't one of the week's is refused naming what there is, never
  // guessed; and Copy from another week goes onto Generated Schedule only.
  @IsTest
  static void aFromThatIsntThereOrOntoManualBuildIsRefused() {
    System.runAs(TestData.scheduler()) {
      weeklyCampWithSwim();
      Test.startTest();
      Map<String, Object> missing = ask(
        new Map<String, Object>{ 'from' => 'After the trip' }
      );
      Map<String, Object> manual = ask(
        new Map<String, Object>{
          'from' => 'Before the trip',
          'schedule' => 'Manual Build'
        }
      );
      Test.stopTest();
      Assert.areEqual(400, missing.get('status'));
      Assert.areEqual(
        'There is nothing called "Week 1 · After the trip" to copy. What it can copy: Week 1 · Generated Schedule; Week 1 · Before the trip (version).',
        missing.get('message')
      );
      Assert.areEqual(400, manual.get('status'));
      Assert.isTrue(
        ((String) manual.get('message')).contains('start_manual_week'),
        (String) manual.get('message')
      );
      Assert.areEqual(0, generatedDraftsOfWeek2());
    }
  }
}
