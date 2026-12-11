@IsTest
private class ErrorCodesTest {
  private static final Pattern CODE = Pattern.compile(
    '.* For support: ([ACDEFGHJKMNPQRTUVWXY34679]{3}-[ACDEFGHJKMNPQRTUVWXY34679]{3})\\.$'
  );

  private static String codeIn(String message) {
    Matcher found = CODE.matcher(message);
    Assert.isTrue(found.matches(), 'A support code ends: ' + message);
    return found.group(1);
  }

  private static List<ErrorLog__c> logsFor(String code) {
    return [
      SELECT Name, Detail__c, Person__c
      FROM ErrorLog__c
      WHERE Name = :code
      WITH SYSTEM_MODE
    ];
  }

  private static Exception unexpected() {
    try {
      List<Integer> none = new List<Integer>();
      Assert.fail('Not reached: ' + none[3]);
    } catch (Exception e) {
      return e;
    }
    return null;
  }

  // CORE-6.15: the code the person sees finds the detail, and who it happened to.
  @IsTest
  static void aProblemItCantExplainShowsACodeThatFindsItsDetail() {
    Exception e = unexpected();
    Test.startTest();
    String shown = ScreenErrors.of(e).getMessage();
    Test.stopTest();
    String code = codeIn(shown);
    Assert.isTrue(
      shown.startsWith('Shoresh couldn\'t tell why. Try again. For support: ')
    );
    List<ErrorLog__c> logs = logsFor(code);
    Assert.areEqual(1, logs.size());
    Assert.isTrue(
      logs[0].Detail__c.contains('ListException'),
      logs[0].Detail__c
    );
    Assert.areEqual(UserInfo.getUserId(), logs[0].Person__c);
  }

  // CORE-6.15: a problem the person is told about another way is kept all the same.
  @IsTest
  static void aDetailWithNothingToSayIsKeptUnderACode() {
    Test.startTest();
    String code = ErrorCodes.keep('Undoing the start failed');
    String shown = ErrorCodes.said('Try again.', 'A later problem');
    Test.stopTest();
    Assert.areEqual(code, codeIn(shown), 'One code per request');
    Assert.areEqual('Undoing the start failed', logsFor(code)[0].Detail__c);
  }

  // CORE-6.15: a screen's request that can't be read says what wasn't sent, with a code.
  @IsTest
  static void aRequestThatCantBeReadSaysWhatWasntSent() {
    Test.startTest();
    String shown;
    try {
      ScreenRequests.parsed(
        '{not json',
        Map<String, Object>.class,
        'The seats'
      );
      Assert.fail('A request that can\'t be read is refused');
    } catch (SchedulingException e) {
      shown = e.getMessage();
    }
    Test.stopTest();
    Assert.isTrue(
      shown.startsWith('The seats could not be sent. Try again. For support: '),
      shown
    );
    Assert.isTrue(
      logsFor(codeIn(shown))[0].Detail__c.contains('JSONException'),
      'The detail is kept'
    );
  }

  // CORE-6.15, API-1.166: a detail Shoresh made itself is cleaned as a sent one is: a tab is a
  // space, a Windows line break a line break, nothing unseen.
  @IsTest
  static void aDetailItMadeIsCleanedAsASentOneIs() {
    Test.startTest();
    String code = ErrorCodes.keep(
      'Cedar\twasn\'t saved\r\nat line 2\u0007\u202Eevil\uFEFF'
    );
    Test.stopTest();
    Assert.areEqual(
      'Cedar wasn\'t saved\nat line 2evil',
      logsFor(code)[0].Detail__c
    );
  }

  // CORE-6.15: the request that went wrong is undone; its detail is still kept.
  @IsTest
  static void theDetailIsKeptWhenTheRequestIsUndone() {
    Test.startTest();
    Savepoint before = Database.setSavepoint();
    String code = codeIn(ErrorCodes.said('Try again.', 'What went wrong'));
    Database.rollback(before);
    Test.stopTest();
    Assert.areEqual('What went wrong', logsFor(code)[0].Detail__c);
  }

  // CORE-6.15: a save failing on many rows is one problem, with one code.
  @IsTest
  static void oneRequestHasOneCode() {
    Test.startTest();
    String first = codeIn(ErrorCodes.said('Try again.', 'First'));
    String second = codeIn(ErrorCodes.said('Try again.', 'Second'));
    Test.stopTest();
    Assert.areEqual(first, second);
    Assert.areEqual(
      1,
      [SELECT COUNT() FROM ErrorLog__c WITH SYSTEM_MODE],
      'Kept once'
    );
  }

  // CORE-6.15: Shoresh's own words are a reason the person can act on; no code, nothing kept.
  @IsTest
  static void ourOwnWordsCarryNoCode() {
    Test.startTest();
    String shown = ScreenErrors.of(new SchedulingException('Plain words.'))
      .getMessage();
    Test.stopTest();
    Assert.areEqual('Plain words.', shown);
    Assert.areEqual(0, [SELECT COUNT() FROM ErrorLog__c WITH SYSTEM_MODE]);
  }

  // CORE-6.15: a problem a screen met on its own is kept under the code the screen showed.
  @IsTest
  static void aScreensOwnCodeIsKept() {
    Test.startTest();
    ErrorCodes.keepFromScreen('K7Q-4MX', 'Disconnected or Canceled');
    ErrorCodes.keepFromScreen('K7Q-4MX', 'Sent again: not kept twice');
    ErrorCodes.keepFromScreen('not a code', 'Ignored');
    ErrorCodes.keepFromScreen(null, 'Ignored');
    Test.stopTest();
    List<ErrorLog__c> logs = [
      SELECT Name, Detail__c
      FROM ErrorLog__c
      WITH SYSTEM_MODE
    ];
    Assert.areEqual(1, logs.size(), 'Only a real code is kept, and once');
    Assert.areEqual('K7Q-4MX', logs[0].Name);
    Assert.isTrue(logs[0].Detail__c.contains('Disconnected or Canceled'));
  }

  // CORE-6.15: a scheduler's own screen keeps its code, though no permission set grants the
  // event the log is written from: Shoresh sends it in system mode (from API 67.0 a plain publish
  // is user mode, and earlier tests all sent it as an admin, so missed this).
  @IsTest
  static void aSchedulersScreenCodeIsKept() {
    User scheduler = TestData.scheduler();
    System.runAs(scheduler) {
      Test.startTest();
      Assert.isTrue(
        ErrorCodes.keepFromScreen('K7Q-4MX', 'Disconnected or Canceled'),
        'Sent to be kept'
      );
      Test.stopTest();
    }
    List<ErrorLog__c> logs = logsFor('K7Q-4MX');
    Assert.areEqual(1, logs.size(), 'Kept for a scheduler');
    Assert.areEqual(scheduler.Id, logs[0].Person__c);
  }

  // API-1.166, CORE-6.15: one person keeps at most 50 logs an hour, so a loop of made-up codes
  // can't fill the camp's storage; past it nothing is kept, and no code is shown that leads
  // nowhere (the words alone).
  @IsTest
  static void aPersonKeepsAtMostFiftyAnHour() {
    User scheduler = TestData.scheduler();
    List<ErrorLog__c> earlier = new List<ErrorLog__c>();
    for (Integer i = 0; i < ErrorCodes.MOST_AN_HOUR; i++) {
      earlier.add(
        new ErrorLog__c(
          Name = 'CAMP' + i,
          Detail__c = 'Earlier: Archery',
          Person__c = scheduler.Id
        )
      );
    }
    Database.insert(earlier, AccessLevel.SYSTEM_MODE);
    Boolean screenKept;
    String shown;
    System.runAs(scheduler) {
      Test.startTest();
      screenKept = ErrorCodes.keepFromScreen('K7Q-4MX', 'One more');
      shown = ErrorCodes.said('Swim wasn\'t saved. Try again.', 'Cedar');
      Test.stopTest();
    }
    Assert.isFalse(screenKept, 'Past the cap a screen\'s code is not kept');
    Assert.areEqual('Swim wasn\'t saved. Try again.', shown, 'No code shown');
    Assert.areEqual(
      ErrorCodes.MOST_AN_HOUR,
      [SELECT COUNT() FROM ErrorLog__c WITH SYSTEM_MODE],
      'Nothing more kept'
    );
  }

  // API-1.166, CORE-6.15: as logs are written the cap holds again: events one person sent at once
  // keep at most 50 logs; a code of another shape is dropped, and every detail is cleaned.
  @IsTest
  static void theCapHoldsAsLogsAreWritten() {
    List<ErrorLogEvent__e> sent = new List<ErrorLogEvent__e>{
      new ErrorLogEvent__e(Code__c = 'BAD-000', Detail__c = 'Not a code')
    };
    String letters = 'ACDEFGHJKMNPQRTUVWXY34679';
    for (Integer i = 0; i < ErrorCodes.MOST_AN_HOUR + 10; i++) {
      sent.add(
        new ErrorLogEvent__e(
          Code__c = 'ACD-' +
            letters.substring(i / 25, i / 25 + 1) +
            letters.substring(Math.mod(i, 25), Math.mod(i, 25) + 1) +
            'A',
          Detail__c = 'Archery\u0007\u202E at Cedar'
        )
      );
    }
    Test.startTest();
    EventBus.publishWithAccessLevel(sent, AccessLevel.SYSTEM_MODE);
    Test.stopTest();
    List<ErrorLog__c> logs = [
      SELECT Name, Detail__c
      FROM ErrorLog__c
      WITH SYSTEM_MODE
    ];
    Assert.areEqual(ErrorCodes.MOST_AN_HOUR, logs.size(), 'At most 50 kept');
    for (ErrorLog__c log : logs) {
      Assert.areNotEqual('BAD-000', log.Name);
      Assert.areEqual('Archery at Cedar', log.Detail__c);
    }
  }

  // CORE-6.15: a request that can't send its problem to be kept shows no code for it, nor for
  // a later problem in the same request.
  @IsTest
  static void aCodeThatCantBeKeptIsNeverShown() {
    Test.startTest();
    while (
      Limits.getPublishImmediateDml() < Limits.getLimitPublishImmediateDml()
    ) {
      EventBus.publish(new ErrorLogEvent__e(Code__c = 'AAA-AAA'));
    }
    String first = ErrorCodes.said('Try again.', 'First');
    String later = ErrorCodes.said('Try again.', 'Later');
    Test.stopTest();
    Assert.areEqual('Try again.', first);
    Assert.areEqual('Try again.', later);
  }

  // CORE-6.15: codes use only letters that can't be read or heard as another.
  @IsTest
  static void codesUseOnlyClearLetters() {
    Set<String> seen = new Set<String>();
    for (Integer i = 0; i < 50; i++) {
      ErrorCodes.thisRequest = null;
      seen.add(codeIn(ErrorCodes.said('Try again.', 'Test')));
    }
    Assert.isTrue(seen.size() > 40, 'Codes differ: ' + seen.size());
  }

  // CORE-6.15: everyone using Shoresh reads every Error Log in full, its detail and who too,
  // through Shoresh Scheduler (Greg 2026-11-29: everyone using Shoresh); someone without it
  // reads none of it.
  @IsTest
  static void everyoneUsingTheAppReadsEveryLogInFull() {
    Test.startTest();
    String code = ErrorCodes.keep(
      'System.ListException: List index out of bounds: 3'
    );
    Test.stopTest();
    List<ErrorLog__c> read;
    System.runAs(TestData.scheduler()) {
      // Read only: nobody using Shoresh adds, changes or deletes a log by hand.
      Assert.isFalse(Schema.SObjectType.ErrorLog__c.isCreateable());
      Assert.isFalse(Schema.SObjectType.ErrorLog__c.isUpdateable());
      Assert.isFalse(Schema.SObjectType.ErrorLog__c.isDeletable());
      read = [
        SELECT Name, CreatedDate, Detail__c, Person__r.Name
        FROM ErrorLog__c
        WHERE Name = :code
        WITH USER_MODE
      ];
    }
    Assert.areEqual(1, read.size(), 'The log is there for a scheduler');
    Assert.areEqual(
      'System.ListException: List index out of bounds: 3',
      read[0].Detail__c
    );
    Assert.isNotNull(read[0].Person__r, 'Who it happened to');
    // Without Shoresh Scheduler the query is refused.
    Boolean refused = false;
    System.runAs(TestData.outsider()) {
      try {
        Assert.fail(
          'Read: ' + [SELECT Detail__c FROM ErrorLog__c WITH USER_MODE].size()
        );
      } catch (QueryException e) {
        // Salesforce names the object as the query wrote it, without the package's namespace.
        refused = e.getMessage()
          .contains(PackageSchema.localName(ErrorLog__c.SObjectType));
      }
    }
    Assert.isTrue(refused, 'Someone without Shoresh reads no Error Log');
  }

  // CORE-6.24: a sentence cut to fit keeps its support code whole at the end (an elective save
  // that stopped keeps why in 255 characters); one that fits is as it is.
  @IsTest
  static void aSentenceCutToFitKeepsItsSupportCode() {
    String code = ' For support: K7Q-4MX.';
    String sentence = 'Archery couldn\'t be saved: ' + 'x'.repeat(400) + code;
    String cut = SupportCodeSentence.shortened(sentence, 255);
    Assert.areEqual(255, cut.length());
    Assert.isTrue(cut.endsWith('…' + code), cut);
    Assert.isTrue(cut.startsWith('Archery couldn\'t be saved: '), cut);
    Assert.areEqual('K7Q-4MX', codeIn(cut));
    Assert.areEqual(
      'Fits.' + code,
      SupportCodeSentence.shortened('Fits.' + code, 255)
    );
    String noCode = SupportCodeSentence.shortened('y'.repeat(300), 255);
    Assert.areEqual(255, noCode.length());
    Assert.isTrue(noCode.endsWith('…'), noCode);
    Assert.isNull(SupportCodeSentence.shortened(null, 255));
  }
}
