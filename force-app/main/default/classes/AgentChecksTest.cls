/**
 * A week's checks through an agent or the command line (docs/protocol/api.md API-1.30, API-1.31):
 * /v1/week_checks answers what Generated Schedule's counter reads, and /v1/accept_line keeps an
 * Accept through the counter's own save (WeekAccepts), on GeneratedTestData's camp. The checks
 * themselves are worked out outside Salesforce by the screen's own modules (their tests: Jest
 * generatedSchedule).
 */
@IsTest
private class AgentChecksTest {
  private static final String NOT_BUILT = 'Week 1 hasn\'t been built for Main yet, so it has no checks.';

  private static String season() {
    return [
      SELECT Name
      FROM Season__c
      WHERE Id = :GeneratedTestData.ids.get('Season')
      WITH SYSTEM_MODE
    ]
    .Name;
  }

  /** GET /v1/week_checks for Week 1 of Main; answers [status, body]. */
  private static List<Object> read() {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'GET';
    RestContext.request.params.putAll(
      new Map<String, String>{
        'season' => season(),
        'week' => 'Week 1',
        'program' => 'Main'
      }
    );
    RestContext.response = new RestResponse();
    AgentChecks.get();
    return new List<Object>{
      RestContext.response.statusCode,
      JSON.deserializeUntyped(RestContext.response.responseBody.toString())
    };
  }

  /** POST /v1/accept_line with this line; answers [status, sentence]. */
  private static List<Object> accept(Object line) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(
      JSON.serialize(
        new Map<String, Object>{
          'season' => season(),
          'week' => 'Week 1',
          'program' => 'Main',
          'line' => line
        }
      )
    );
    RestContext.response = new RestResponse();
    AgentAccept.post();
    Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    return new List<Object>{
      RestContext.response.statusCode,
      answer.get('message')
    };
  }

  // API-1.30
  @IsTest
  static void aWeeksChecksReadWhatTheCounterReads() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      WeekAccepts.accept(draftId, '{"k":"under|a1|2|4","s":"under|a1","n":2}');
      Test.startTest();
      List<Object> after = read();
      Integer queries = Limits.getQueries();
      Test.stopTest();
      Assert.areEqual(200, after[0], String.valueOf(after[1]));
      // Bound: the screen's own reads of the season's setup, the week and its setup changes, each
      // on one read of the week's setup: measured 44 (2026-11-25).
      Assert.isTrue(queries < 49, queries + ' queries');
      Map<String, Object> body = (Map<String, Object>) after[1];
      Assert.areEqual(
        new Set<String>{
          'inputs',
          'setup',
          'labels',
          'setup_changes',
          'accepted',
          'season',
          'week_name'
        },
        body.keySet()
      );
      Assert.areEqual(WeekAccepts.accepted(draftId), body.get('accepted'));
      // API-1.143: the week as it is called, for an edit's labels.
      Assert.areEqual(
        [SELECT Week__r.Name FROM Schedule__c WHERE Id = :draftId].Week__r.Name,
        body.get('week_name')
      );
    }
  }

  // API-1.44: a week on Manual Build only reads that screen's draft in place of what Generate
  // reads, with its setup changes and accepted lines, as the counter there reads them.
  @IsTest
  static void aManualBuildWeeksChecksReadItsDraft() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = ManualDrafts.start(
          GeneratedTestData.ids.get('Main'),
          GeneratedTestData.ids.get('Week 1')
        )
        .draftId;
      Test.startTest();
      List<Object> checks = read();
      Test.stopTest();
      Assert.areEqual(200, checks[0], String.valueOf(checks[1]));
      Map<String, Object> body = (Map<String, Object>) checks[1];
      Assert.isFalse(
        body.containsKey('inputs'),
        'Generate\'s read is not this week\'s'
      );
      Map<String, Object> schedule = (Map<String, Object>) ((Map<String, Object>) body.get(
          'draft'
        ))
        .get('schedule');
      Assert.areEqual(
        String.valueOf(draftId),
        ((Map<String, Object>) schedule.get('schedule')).get('id')
      );
      Assert.isNotNull(body.get('setup_changes'));
      Assert.areEqual('[]', body.get('accepted'));
    }
  }

  // API-1.30
  @IsTest
  static void aWeekNeverBuiltHasNoChecks() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Test.startTest();
      List<Object> before = read();
      Test.stopTest();
      Assert.areEqual(400, before[0]);
      Assert.areEqual(
        NOT_BUILT,
        ((Map<String, Object>) before[1]).get('message')
      );
    }
  }

  // API-1.31
  @IsTest
  static void anAcceptIsTheCountersOwnSave() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Test.startTest();
      Map<String, Object> line = new Map<String, Object>{
        'k' => 'under|a1|2|4',
        's' => 'under|a1',
        'n' => 2
      };
      List<Object> notBuilt = accept(line);
      Id draftId = GeneratedTestData.generated();
      List<Object> kept = accept(line);
      List<Object> refused = accept(new Map<String, Object>{ 'n' => 1 });
      Test.stopTest();
      Assert.areEqual(400, notBuilt[0]);
      for (
        String fact : new List<String>{ 'Week 1', 'hasn\'t been built', 'Main' }
      ) {
        Assert.isTrue(
          String.valueOf(notBuilt[1]).contains(fact),
          fact + ': ' + notBuilt[1]
        );
      }
      Assert.areEqual(200, kept[0], String.valueOf(kept[1]));
      Assert.areEqual('Accepted.', kept[1]);
      Assert.areEqual(400, refused[0]);
      Assert.areEqual('That line could not be accepted.', refused[1]);
      List<Object> lines = (List<Object>) JSON.deserializeUntyped(
        WeekAccepts.accepted(draftId)
      );
      Assert.areEqual(1, lines.size());
      Assert.areEqual(
        'under|a1|2|4',
        ((Map<String, Object>) lines[0]).get('k')
      );
    }
  }
}
