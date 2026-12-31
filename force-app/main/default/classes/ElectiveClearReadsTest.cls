/**
 * How much of a season one Clear reads (CORE-6.22): once, by screen and by AI, so a large one
 * doesn't run out of query rows, and what a background Clear answers with without reading again.
 * Every test acts as a scheduler and makes its records inside the same runAs. Names are made up.
 */
@IsTest
private class ElectiveClearReadsTest {
  private enum ClearKind {
    SEASON,
    WEEK,
    BACKGROUND,
    // Campers with no run, too many for one request: as many as fit go.
    PARTLY
  }

  /** The query rows of one picture, of the AI's question and of the Clear itself. */
  private class Reads {
    Integer one;
    Integer asking = 0;
    Integer used;
    Integer left = 0;

    /** One reading and the few rows around it: never a second read of the season. */
    Integer most() {
      return one + one / 10;
    }

    String said() {
      return 'Read ' +
        asking +
        ' rows asking and ' +
        used +
        ' clearing; one reading is ' +
        one;
    }
  }

  /** The query rows one picture of the season costs, as it stands. */
  private static Integer rowsOfAPicture(ElectiveClearCamp camp) {
    Integer before = Limits.getQueryRows();
    ElectiveClear.picture(camp.ids.get('Season'));
    return Limits.getQueryRows() - before;
  }

  private static Reads byScreen(ClearKind kind) {
    ElectiveClearCamp camp = new ElectiveClearCamp();
    Id weekId = kind == ClearKind.WEEK ? camp.ids.get('Week 1') : null;
    Reads result = new Reads();
    if (kind == ClearKind.PARTLY) {
      Database.delete(
        new List<ElectiveRun__c>{
          new ElectiveRun__c(Id = camp.week1Run),
          new ElectiveRun__c(Id = camp.week2Run)
        },
        AccessLevel.USER_MODE
      );
      ElectiveSeatSaves.rowBound = 5;
    }
    result.one = rowsOfAPicture(camp);
    String stamp = camp.stamp();
    if (kind == ClearKind.BACKGROUND) {
      ElectiveClearCamp.holdBigClears();
    }

    Test.startTest();
    Integer before = Limits.getQueryRows();
    result.left = camp.clear(weekId, stamp).campersLeft;
    result.used = Limits.getQueryRows() - before;
    Test.stopTest();
    return result;
  }

  private static Reads byAi(ClearKind kind) {
    ElectiveClearCamp camp = new ElectiveClearCamp();
    Reads result = new Reads();
    result.one = rowsOfAPicture(camp);
    Map<String, Object> body = new Map<String, Object>{
      'season' => [
        SELECT Name
        FROM Season__c
        WHERE Id = :camp.ids.get('Season')
        WITH USER_MODE
      ]
      .Name,
      'seen' => camp.stamp()
    };
    if (kind == ClearKind.WEEK) {
      body.put('week', 'Week 1');
    }
    if (kind == ClearKind.BACKGROUND) {
      ElectiveClearCamp.holdBigClears();
    }
    Integer before = Limits.getQueryRows();
    String confirm = AgentAskFirstTestCalls.confirmFor(
      new AgentClearElectives(),
      body
    );
    result.asking = Limits.getQueryRows() - before;
    body.put(AgentAskFirst.FIELD, confirm);
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();

    Test.startTest();
    before = Limits.getQueryRows();
    AgentRequest.answer(new AgentClearElectives());
    result.used = Limits.getQueryRows() - before;
    Test.stopTest();

    Assert.areEqual(
      200,
      RestContext.response.statusCode,
      RestContext.response.responseBody.toString()
    );
    return result;
  }

  @IsTest
  static void aClearOfTheSeasonReadsItOnce() {
    System.runAs(TestData.scheduler()) {
      Reads reads = byScreen(ClearKind.SEASON);
      Assert.isTrue(reads.one > 600, 'A season big enough to tell');
      Assert.isTrue(reads.used < reads.most(), reads.said());
    }
  }

  @IsTest
  static void aClearOfOneWeekReadsTheSeasonOnce() {
    System.runAs(TestData.scheduler()) {
      Reads reads = byScreen(ClearKind.WEEK);
      Assert.isTrue(reads.used < reads.most(), reads.said());
    }
  }

  @IsTest
  static void aClearInTheBackgroundReadsTheSeasonOnce() {
    System.runAs(TestData.scheduler()) {
      Reads reads = byScreen(ClearKind.BACKGROUND);
      Assert.isTrue(reads.used < reads.most(), reads.said());
    }
  }

  @IsTest
  static void aClearThatTakesOnlyPartReadsTheSeasonOnce() {
    System.runAs(TestData.scheduler()) {
      Reads reads = byScreen(ClearKind.PARTLY);
      Assert.areEqual(268, reads.left, '2 of 270 campers fit');
      Assert.isTrue(reads.used < reads.most(), reads.said());
    }
  }

  @IsTest
  static void anAIsClearOfTheSeasonReadsItOnce() {
    System.runAs(TestData.scheduler()) {
      Reads reads = byAi(ClearKind.SEASON);
      Assert.isTrue(
        reads.asking < reads.most() && reads.used < reads.most(),
        reads.said()
      );
    }
  }

  @IsTest
  static void anAIsClearOfOneWeekReadsTheSeasonOnce() {
    System.runAs(TestData.scheduler()) {
      Reads reads = byAi(ClearKind.WEEK);
      Assert.isTrue(
        reads.asking < reads.most() && reads.used < reads.most(),
        reads.said()
      );
    }
  }

  @IsTest
  static void anAIsClearInTheBackgroundReadsTheSeasonOnce() {
    System.runAs(TestData.scheduler()) {
      Reads reads = byAi(ClearKind.BACKGROUND);
      Assert.isTrue(
        reads.asking < reads.most() && reads.used < reads.most(),
        reads.said()
      );
    }
  }

  /**
   * The fields where the picture a background Clear answers with differs from a fresh look, each
   * with both.
   */
  private static List<String> differences(Boolean oneWeek) {
    ElectiveClearCamp camp = new ElectiveClearCamp();
    camp.stopWeekOne();
    ElectiveClearCamp.holdBigClears();
    Id weekId = oneWeek ? camp.ids.get('Week 2') : null;
    String stamp = camp.stamp();

    Test.startTest();
    ElectiveClear.Result answer = camp.clear(weekId, stamp);
    ElectiveClear.Picture fresh = camp.look();
    Test.stopTest();

    Map<String, Object> answered = (Map<String, Object>) JSON.deserializeUntyped(
      JSON.serialize(answer.picture)
    );
    Map<String, Object> looked = (Map<String, Object>) JSON.deserializeUntyped(
      JSON.serialize(fresh)
    );
    Set<String> fields = looked.keySet().clone();
    fields.addAll(answered.keySet());
    List<String> result = new List<String>();
    for (String field : fields) {
      if (looked.get(field) != answered.get(field)) {
        result.add(
          field + ': ' + looked.get(field) + ' but ' + answered.get(field)
        );
      }
    }
    return result;
  }

  @IsTest
  static void aBigClearOfTheSeasonAnswersAsAFreshLookWould() {
    System.runAs(TestData.scheduler()) {
      Assert.areEqual(new List<String>(), differences(false));
    }
  }

  @IsTest
  static void aBigClearOfOneWeekAnswersAsAFreshLookWould() {
    System.runAs(TestData.scheduler()) {
      Assert.areEqual(new List<String>(), differences(true));
    }
  }
}
