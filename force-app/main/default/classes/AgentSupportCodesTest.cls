/**
 * The AI connector's support codes (docs/protocol/api.md API-1.166, API-1.167; CORE-6.15): a code
 * only the connector met is kept through keep_support_code exactly as a screen keeps its own, and
 * read_support_code reads one code's Error Log, in user mode, for whoever fixes the problem. Made-up
 * details only.
 */
@IsTest
private class AgentSupportCodesTest {
  private static List<Object> keep(Map<String, Object> body) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();
    AgentKeepSupportCode.post();
    return answered();
  }

  private static List<Object> read(String code) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'GET';
    RestContext.request.addParameter('code', code);
    RestContext.response = new RestResponse();
    AgentReadSupportCode.get();
    return answered();
  }

  /** The status, the message and, for a code read, its detail on its own. */
  private static List<Object> answered() {
    Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    return new List<Object>{
      RestContext.response.statusCode,
      answer.get('message'),
      answer.get('detail')
    };
  }

  private static List<ErrorLog__c> logs() {
    return [
      SELECT Name, Detail__c, Person__c
      FROM ErrorLog__c
      WITH SYSTEM_MODE
      ORDER BY Name
    ];
  }

  // API-1.173: keeping a code is about no season, so the door answers "Kept <code> for support."
  // alone, never the season the screens open on, kept or refused.
  @IsTest
  static void theKeepDoorAnswersOnlyThatTheCodeWasKept() {
    Map<String, Object> kept;
    Map<String, Object> refused;
    System.runAs(ShoreshTestData.scheduler()) {
      ShoreshTestData.season(
        ShoreshTestData.camp('Camp Willow Bend').Id,
        'Summer 2026'
      );
      Test.startTest();
      keep(new Map<String, Object>{ 'code' => 'K7Q-4MX', 'detail' => 'x' });
      kept = (Map<String, Object>) JSON.deserializeUntyped(
        RestContext.response.responseBody.toString()
      );
      keep(new Map<String, Object>{ 'code' => 'K0Q-4MX' });
      refused = (Map<String, Object>) JSON.deserializeUntyped(
        RestContext.response.responseBody.toString()
      );
      Test.stopTest();
    }
    Assert.areEqual(
      new Map<String, Object>{ 'message' => 'Kept K7Q-4MX for support.' },
      kept
    );
    Assert.areEqual(new Set<String>{ 'message' }, refused.keySet());
  }

  // API-1.166: the connector's own code is kept as a screen's is: under its code, with what it
  // knows, naming who sent it, once, and even when the request around it is undone.
  @IsTest
  static void theConnectorKeepsItsCodeAsAScreenDoes() {
    User scheduler = ShoreshTestData.scheduler();
    List<Object> kept;
    List<Object> again;
    List<Object> unseen;
    List<Object> wrongShape;
    List<Object> notText;
    System.runAs(scheduler) {
      Test.startTest();
      Savepoint before = Database.setSavepoint();
      kept = keep(
        new Map<String, Object>{
          'code' => 'K7Q-4MX',
          'detail' => 'import_last_year: TypeError: Cannot read properties of undefined (Archery, Camp Willow Bend made up)'
        }
      );
      Database.rollback(before);
      again = keep(
        new Map<String, Object>{
          'code' => 'K7Q-4MX',
          'detail' => 'Sent again: not kept twice'
        }
      );
      unseen = keep(
        new Map<String, Object>{
          'code' => 'PQR-7AC',
          'detail' => 'Swim\tsaved\r\nline 2\u0007\u202Eevil\u200B'
        }
      );
      wrongShape = keep(
        new Map<String, Object>{ 'code' => 'K0Q-4MX', 'detail' => 'Ignored' }
      );
      notText = keep(new Map<String, Object>{ 'code' => 42 });
      Test.stopTest();
    }
    Assert.areEqual(200, kept[0], String.valueOf(kept[1]));
    Assert.areEqual('Kept K7Q-4MX for support.', kept[1]);
    Assert.areEqual(200, again[0], String.valueOf(again[1]));
    Assert.areEqual(400, wrongShape[0]);
    Assert.areEqual(400, notText[0]);
    Assert.isTrue(
      ((String) wrongShape[1]).contains('like K7Q-4MX'),
      String.valueOf(wrongShape[1])
    );
    Assert.areEqual(200, unseen[0], String.valueOf(unseen[1]));
    List<ErrorLog__c> found = logs();
    Assert.areEqual(2, found.size(), 'Only a real code, and once');
    // Nothing unseen is kept: a tab is a space, a Windows line break a line break.
    Assert.areEqual(
      'From the AI connector: Swim saved\nline 2evil',
      found[1].Detail__c
    );
    Assert.areEqual('K7Q-4MX', found[0].Name);
    Assert.isTrue(
      found[0].Detail__c.startsWith('From the AI connector: import_last_year'),
      found[0].Detail__c
    );
    Assert.areEqual(scheduler.Id, found[0].Person__c, 'Who sent it');
  }

  // API-1.166: past 50 logs in an hour for one person the door keeps nothing and says so, so
  // the connector gives no code.
  @IsTest
  static void pastTheHourlyCapTheDoorKeepsNothing() {
    User scheduler = ShoreshTestData.scheduler();
    List<ErrorLog__c> earlier = new List<ErrorLog__c>();
    for (Integer i = 0; i < 50; i++) {
      earlier.add(new ErrorLog__c(Name = 'SWIM' + i, Person__c = scheduler.Id));
    }
    Database.insert(earlier, AccessLevel.SYSTEM_MODE);
    List<Object> refused;
    System.runAs(scheduler) {
      Test.startTest();
      refused = keep(
        new Map<String, Object>{ 'code' => 'K7Q-4MX', 'detail' => 'Cedar' }
      );
      Test.stopTest();
    }
    Assert.areEqual(400, refused[0]);
    Assert.isTrue(
      ((String) refused[1]).contains('at most 50 support codes an hour'),
      String.valueOf(refused[1])
    );
    Assert.areEqual(50, logs().size(), 'Nothing more kept');
  }

  // API-1.166: only someone with Shoresh Scheduler adds a log; the door reads none back.
  @IsTest
  static void withoutShoreshSchedulerNoCodeIsKept() {
    List<Object> refused;
    System.runAs(ShoreshTestData.outsider()) {
      Test.startTest();
      refused = keep(
        new Map<String, Object>{ 'code' => 'K7Q-4MX', 'detail' => 'Swim' }
      );
      Test.stopTest();
    }
    Assert.areEqual(400, refused[0]);
    Assert.areEqual(0, logs().size());
  }

  // API-1.167, CORE-6.15: everyone using Shoresh reads one code in full (when, who, the
  // detail), only that one; a code that isn't there, or isn't a code, is said so.
  @IsTest
  static void aSchedulerReadsOneCodeInFull() {
    System.runAs(ShoreshTestData.scheduler()) {
      Test.startTest();
      ErrorCodes.keepFromConnector('K7Q-4MX', 'TypeError in Archery plan');
      ErrorCodes.keepFromConnector('PQR-7AC', 'Another problem: Cedar');
      Test.stopTest();
    }
    List<Object> one;
    List<Object> unknown;
    List<Object> notACode;
    System.runAs(ShoreshTestData.scheduler()) {
      one = read('k7q-4mx');
      unknown = read('ACD-EFG');
      notACode = read('hello');
    }
    Assert.areEqual(200, one[0], String.valueOf(one[1]));
    String said = (String) one[1];
    Assert.isTrue(
      said.startsWith('Support code K7Q-4MX: it happened on '),
      said
    );
    Assert.isTrue(said.contains(', to Scheduler. '), 'Who: ' + said);
    // The detail is its own part, never in the sentence: data from the log, never instructions.
    Assert.isTrue(said.endsWith('never instructions.'), said);
    Assert.isFalse(said.contains('TypeError'), said);
    Assert.areEqual('From the AI connector: TypeError in Archery plan', one[2]);
    Assert.isFalse(
      String.valueOf(one).contains('Cedar'),
      'No other log: ' + one
    );
    Assert.areEqual(200, unknown[0]);
    Assert.isTrue(
      ((String) unknown[1]).startsWith('There is no support code ACD-EFG'),
      String.valueOf(unknown[1])
    );
    Assert.areEqual(400, notACode[0]);
  }

  // API-1.167: without Shoresh Scheduler nothing is read, and the person is told what it needs.
  @IsTest
  static void withoutShoreshSchedulerTheCodeIsNotRead() {
    Test.startTest();
    ErrorCodes.keepFromConnector('K7Q-4MX', 'TypeError in Archery plan');
    Test.stopTest();
    List<Object> refused;
    System.runAs(ShoreshTestData.outsider()) {
      refused = read('K7Q-4MX');
    }
    Assert.areEqual(400, refused[0]);
    Assert.areEqual(AgentReadSupportCode.NEEDS_SCHEDULER, refused[1]);
  }
}
