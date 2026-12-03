/**
 * INGEST-1.12: the server reads an import's plan only when every value it would write is one a
 * setup screen would accept; anything else writes nothing and says the import could not be read.
 * Made-up camp only.
 */
@IsTest
private class ImportPlanCheckTest {
  private static final String UNREADABLE = 'The import could not be read. Start it again.';

  /** Camp Willow Bend's new week, as the import screen sends it. */
  private static Map<String, Object> willowBend() {
    return ImportTestPlans.newCamp(null);
  }

  /** The first entry of a list in the plan. */
  private static Map<String, Object> firstOf(
    Map<String, Object> plan,
    String listName
  ) {
    return (Map<String, Object>) ((List<Object>) plan.get(listName))[0];
  }

  /** The plan's refusal, or null when it reads. */
  private static String refusalOf(Map<String, Object> plan) {
    try {
      new ImportPlan(JSON.serialize(plan));
    } catch (ShoreshException e) {
      return e.getMessage();
    }
    return null;
  }

  /** The refusal after one value of the first entry of a list is set. */
  private static String refusalWith(
    String listName,
    String field,
    Object value
  ) {
    Map<String, Object> plan = willowBend();
    firstOf(plan, listName).put(field, value);
    return refusalOf(plan);
  }

  // INGEST-1.12
  @IsTest
  static void aPlanAsTheScreenSendsItReads() {
    Map<String, Object> plan = willowBend();
    ImportTestPlans.add(
      plan,
      'remember',
      new Map<String, Object>{ 'key' => 'kind|Lunch', 'answer' => 'fixed' }
    );
    Test.startTest();
    String refusal = refusalOf(plan);
    Test.stopTest();
    Assert.isNull(refusal, 'Camp Willow Bend reads as sent');
  }

  // INGEST-1.12
  @IsTest
  static void aBlockEndingAtMidnightIsRefusedPlainlyAndNothingIsSaved() {
    User scheduler = ShoreshTestData.scheduler();
    System.runAs(scheduler) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow Bend (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      Map<String, Object> plan = ImportTestPlans.newCamp(season.Id);
      Map<String, Object> last = (Map<String, Object>) ((List<Object>) plan.get(
        'timeBlocks'
      ))[2];
      last.put('start', '23:00');
      last.put('end', '24:00');
      String refusal;
      Test.startTest();
      try {
        ImportController.saveSetup(
          ImportTestStamps.lastYearSeen(JSON.serialize(plan))
        );
      } catch (AuraHandledException e) {
        refusal = e.getMessage();
      }
      Test.stopTest();
      Assert.areEqual(
        '“' +
          (String) last.get('name') +
          '” ends at midnight, and a time block ends by 11:59 PM. Nothing was imported.',
        refusal,
        'Said plainly, never saved as ending before it starts'
      );
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM TimeBlock__c
          WHERE Program__r.Season__c = :season.Id
        ],
        'Nothing of it is written'
      );
    }
  }

  // INGEST-1.12
  @IsTest
  static void aTimeAfterMidnightIsUnreadable() {
    Test.startTest();
    String past = refusalWith('timeBlocks', 'end', '24:30');
    Test.stopTest();
    Assert.areEqual(UNREADABLE, past, 'No time is past midnight');
  }

  // INGEST-1.12
  @IsTest
  static void aNumberOutOfItsRangeOrNotWholeIsRefused() {
    Test.startTest();
    List<String> refusals = new List<String>{
      refusalWith('activities', 'length', 0),
      refusalWith('activities', 'length', 1.5),
      refusalWith('activities', 'length', 100),
      refusalWith('activities', 'min', -1),
      refusalWith('activities', 'groupsAtOnce', 0),
      refusalWith('programs', 'sortOrder', -2),
      refusalWith('programs', 'sortOrder', 10000)
    };
    Test.stopTest();
    for (String refusal : refusals) {
      Assert.areEqual(UNREADABLE, refusal, 'Each odd number is refused');
    }
  }

  // INGEST-1.12
  @IsTest
  static void aNewRecordWithNoNameOrAKeyTwiceIsRefused() {
    Map<String, Object> twice = willowBend();
    List<Object> divisions = (List<Object>) twice.get('divisions');
    divisions.add(((Map<String, Object>) divisions[0]).clone());
    Test.startTest();
    String blank = refusalWith('activities', 'name', ' ');
    String missing = refusalWith('programs', 'name', null);
    String duplicate = refusalOf(twice);
    Test.stopTest();
    Assert.areEqual(UNREADABLE, blank, 'A blank name is refused');
    Assert.areEqual(UNREADABLE, missing, 'A missing name is refused');
    Assert.areEqual(UNREADABLE, duplicate, 'A key twice in a list is refused');
  }

  // INGEST-1.12
  @IsTest
  static void aDayOrTimeNoScreenWouldSaveIsRefused() {
    Test.startTest();
    String funday = refusalWith(
      'programs',
      'days',
      new List<Object>{ 'Monday', 'Funday' }
    );
    String backwards = refusalWith('timeBlocks', 'end', '08:00');
    String notAClock = refusalWith('timeBlocks', 'start', '9am');
    Test.stopTest();
    Assert.areEqual(UNREADABLE, funday, 'A day that is no day is refused');
    Assert.areEqual(UNREADABLE, backwards, 'An end before the start');
    Assert.areEqual(UNREADABLE, notAClock, 'A time that is no clock time');
  }

  // INGEST-1.12
  @IsTest
  static void aRememberedAnswerWithoutAnAnswerOrAnOddEntryIsRefusedNotACrash() {
    Map<String, Object> noAnswer = willowBend();
    ImportTestPlans.add(
      noAnswer,
      'remember',
      new Map<String, Object>{ 'key' => 'kind|Lunch' }
    );
    Map<String, Object> notARecord = willowBend();
    ImportTestPlans.add(notARecord, 'groups', 'Cedar');
    Test.startTest();
    String unanswered = refusalOf(noAnswer);
    String odd = refusalOf(notARecord);
    Test.stopTest();
    Assert.areEqual(UNREADABLE, unanswered, 'A null answer is refused');
    Assert.areEqual(UNREADABLE, odd, 'An entry that is no record');
  }

  // INGEST-1.12
  @IsTest
  static void aRefusedPlanWritesNothing() {
    User scheduler = ShoreshTestData.scheduler();
    System.runAs(scheduler) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow Bend (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      Map<String, Object> plan = ImportTestPlans.newCamp(season.Id);
      firstOf(plan, 'activities').put('length', 0);
      String refusal;
      Test.startTest();
      try {
        ImportController.saveSetup(
          ImportTestStamps.lastYearSeen(JSON.serialize(plan))
        );
      } catch (AuraHandledException e) {
        refusal = e.getMessage();
      }
      Test.stopTest();
      Assert.areEqual(UNREADABLE, refusal, 'The save says so');
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Program__c WHERE Season__c = :season.Id],
        'Nothing of it is written'
      );
    }
  }
}
