/**
 * One status per kind of failure, from every door (docs/protocol/api.md API-1.177): someone
 * else's change is a conflict (409), Shoresh's or the screen's refusal a refusal (400), and a
 * failure Shoresh can't explain is said with its support code (500), whether the door says it in
 * its own words (AgentRefusal.wrapped) or lets it reach the runner as it is. Stand-in doors, as
 * a scheduler.
 */
@IsTest
private class AgentRefusalTest {
  /** A failure that is neither Shoresh's refusal nor a conflict: Shoresh can't explain it. */
  private class OddException extends Exception {
  }

  /** A door whose save fails with failure; wrapping, it says it in its own words first. */
  private class Saves implements AgentRequest.Change {
    private final Exception failure;
    private final Boolean wrapping;
    Saves(Exception failure, Boolean wrapping) {
      this.failure = failure;
      this.wrapping = wrapping;
    }
    public Set<String> fields() {
      return new Set<String>();
    }
    public String run(Map<String, Object> body) {
      try {
        throw failure;
      } catch (Exception e) {
        if (wrapping) {
          throw AgentRefusal.wrapped('"Archery" not saved. ', e);
        }
        throw e;
      }
    }
  }

  private static List<Object> post(AgentRequest.Change door) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf('{}');
    RestContext.response = new RestResponse();
    AgentRequest.answer(door);
    return new List<Object>{
      RestContext.response.statusCode,
      ((Map<String, Object>) JSON.deserializeUntyped(
          RestContext.response.responseBody.toString()
        ))
        .get('message')
    };
  }

  // API-1.177
  @IsTest
  static void aFailureHasOneStatusFromEveryDoor() {
    System.runAs(TestData.scheduler()) {
      Exception since = new ChangedSinceException(
        'Someone else changed this schedule since you opened it.'
      );
      Exception refusal = new SchedulingException('That name is taken.');
      Exception unknown = new OddException('A platform failure');
      // Another save holding the record (Salesforce's held read): a conflict, from every door.
      Exception busy = new QueryException(
        'Record Currently Unavailable: another save holds it'
      );
      Test.startTest();
      List<Object> sinceAsIs = post(new Saves(since, false));
      List<Object> sinceWrapped = post(new Saves(since, true));
      List<Object> refusalAsIs = post(new Saves(refusal, false));
      List<Object> refusalWrapped = post(new Saves(refusal, true));
      List<Object> unknownAsIs = post(new Saves(unknown, false));
      List<Object> unknownWrapped = post(new Saves(unknown, true));
      List<Object> busyAsIs = post(new Saves(busy, false));
      List<Object> busyWrapped = post(new Saves(busy, true));
      Test.stopTest();

      Assert.areEqual(409, sinceAsIs[0]);
      Assert.areEqual(409, sinceWrapped[0]);
      Assert.areEqual(
        '"Archery" not saved. Someone else changed this schedule since you opened it.',
        sinceWrapped[1]
      );
      Assert.areEqual(400, refusalAsIs[0]);
      Assert.areEqual(400, refusalWrapped[0]);
      Assert.areEqual(
        '"Archery" not saved. That name is taken.',
        refusalWrapped[1]
      );
      Assert.areEqual(500, unknownAsIs[0]);
      Assert.areEqual(500, unknownWrapped[0]);
      String wrapped = (String) unknownWrapped[1];
      Assert.isTrue(
        wrapped.startsWith('"Archery" not saved. Shoresh couldn\'t tell why.'),
        wrapped
      );
      Assert.isTrue(
        wrapped.countMatches('For support') <= 1,
        'At most one support code: ' + wrapped
      );
      Assert.isFalse(wrapped.contains('A platform failure'), wrapped);
      // Another save holding the record: to try again, never a final refusal.
      Assert.areEqual(409, busyAsIs[0], String.valueOf(busyAsIs[1]));
      Assert.areEqual(409, busyWrapped[0], String.valueOf(busyWrapped[1]));
      Assert.areEqual(
        '"Archery" not saved. ' + String.valueOf(busyAsIs[1]),
        busyWrapped[1]
      );
      // An AI's conflict is the same kind as a screen's.
      Assert.isInstanceOfType(
        new AgentWeeks.ConflictException('x'),
        ChangedSinceException.class
      );
    }
  }

  /** A door refused in one of the screen's reload sentences (said), by its number. */
  private class Reloads implements AgentRequest.Change {
    private final Integer said;
    Reloads(Integer said) {
      this.said = said;
    }
    public Set<String> fields() {
      return new Set<String>();
    }
    public String run(Map<String, Object> body) {
      List<String> sentences = new List<String>{
        AgentRefusal.reload('That is no longer there.'),
        AgentRefusal.reload('That change could not be read.', 'and try again'),
        AgentRefusal.reloadOr(
          ScreenErrors.NOT_TOLD,
          'to try again',
          'Try again.'
        ),
        'Who leads it' + AgentRefusal.wasNotSaved()
      };
      throw new SchedulingException(sentences[said]);
    }
  }

  /** What a screen hears from the door: its own refusal, word for word. */
  private static String onScreen(AgentRequest.Change door) {
    try {
      door.run(new Map<String, Object>());
    } catch (SchedulingException e) {
      return e.getMessage();
    }
    return null;
  }

  // API-1.105, CI-9: the screen's reload advice is said by AgentRefusal alone, and each sentence is
  // the same word for word as before it moved there: a screen keeps its advice, and an AI, through
  // the runner, hears the problem alone (or its own "Try again.").
  @IsTest
  static void theReloadAdviceIsSaidToTheScreenAlone() {
    List<String> screen = new List<String>{
      'That is no longer there. Reload the page.',
      'That change could not be read. Reload the page and try again.',
      'Shoresh couldn\'t tell why. Reload the page to try again.',
      'Who leads it wasn\'t saved: reload the page and change it again.'
    };
    List<String> agent = new List<String>{
      'That is no longer there.',
      'That change could not be read.',
      'Shoresh couldn\'t tell why. Try again.',
      'Who leads it wasn\'t saved.'
    };
    System.runAs(TestData.scheduler()) {
      List<String> heardOnScreen = new List<String>();
      List<List<Object>> heardByAgent = new List<List<Object>>();
      Test.startTest();
      for (Integer i = 0; i < screen.size(); i++) {
        heardOnScreen.add(onScreen(new Reloads(i)));
        heardByAgent.add(post(new Reloads(i)));
      }
      Test.stopTest();
      Assert.areEqual(screen, heardOnScreen);
      for (Integer i = 0; i < agent.size(); i++) {
        Assert.areEqual(400, heardByAgent[i][0], agent[i]);
        Assert.areEqual(agent[i], heardByAgent[i][1]);
      }
      Assert.isFalse(AgentRefusal.forAgent, 'Only for the request');
    }
  }

  /** A door whose save is a screen module's own, meeting someone else's save (what). */
  private class Meets implements AgentRequest.Change {
    private final String what;
    private final Map<String, Object> given;
    Meets(String what, Map<String, Object> given) {
      this.what = what;
      this.given = given;
    }
    public Set<String> fields() {
      return new Set<String>();
    }
    public String run(Map<String, Object> body) {
      switch on what {
        when 'recurring' {
          SetTimeAround.split(
            new List<SObject>{ (SObject) given.get('row') },
            (List<SetTimeAround.Piece>) given.get('pieces')
          );
        }
        when 'workbook' {
          ImportController.saveWorkbook((String) given.get('request'));
        }
        when else {
          UserModeWrites.save(new List<SObject>{ (SObject) given.get('row') });
        }
      }
      return 'Saved.';
    }
  }

  private static SetTimeAround.Piece piece(
    Id target,
    Id block,
    Integer length
  ) {
    SetTimeAround.Piece result = new SetTimeAround.Piece();
    result.target = target;
    result.timeBlock = block;
    result.length = length;
    result.seenName = 'Field day';
    result.seenTimeBlock = block;
    result.seenLength = 3;
    return result;
  }

  // API-1.177: a recurring activity changed since the person saw it, under a fixed activity saved
  // over it (SetTimeAround), is a conflict to an AI, as every other change since is.
  @IsTest
  static void aRecurringActivityChangedSinceIsAConflict() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = SetTimeTestData.camp();
      RecurringActivity__c fieldDay = SetTimeTestData.recurring(
        ids,
        'Field day',
        'Period 1'
      );
      // Seen 3 long; someone else made it 2.
      fieldDay.Length__c = 2;
      Id fieldDayId = SetTimeTestData.save(new List<SObject>{ fieldDay })[0];
      Map<String, Object> given = new Map<String, Object>{
        'row' => SetTimeTestData.fixed(ids, 'Rest', 'Period 2'),
        'pieces' => new List<SetTimeAround.Piece>{
          piece(fieldDayId, ids.get('Period 1'), 1),
          piece(fieldDayId, ids.get('Lunch'), 1)
        }
      };
      Test.startTest();
      List<Object> answer = post(new Meets('recurring', given));
      Test.stopTest();
      Assert.areEqual(409, answer[0], String.valueOf(answer[1]));
      Assert.areEqual(
        '"Field day" was changed by someone else since you saw it. Nothing was saved.',
        answer[1]
      );
    }
  }

  // API-1.177: weeks added between a worksheet's review and its save (ImportWorkbookExtras) are
  // a conflict to an AI, through the screen's own save.
  @IsTest
  static void weeksAddedSinceTheFileWasChosenAreAConflict() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow (made up)');
      Season__c season = TestData.season(camp.Id, 'Summer 2026');
      TestData.weeks(season.Id, 1);
      String request = JSON.serialize(
        new Map<String, Object>{
          'seasonId' => season.Id,
          // The setup as reviewed, so the save reaches the weeks it would fill in.
          'seen' => AgentImportStamp.of(season.Id, camp.Id),
          'files' => 'camp.xlsx',
          'records' => new List<Object>(),
          'campWords' => new List<Object>(),
          'fillWeeks' => new List<Object>{
            new Map<String, Object>{
              'start' => '2026-06-29',
              'name' => 'Week 1'
            }
          }
        }
      );
      Test.startTest();
      List<Object> answer = post(
        new Meets('workbook', new Map<String, Object>{ 'request' => request })
      );
      Test.stopTest();
      Assert.areEqual(409, answer[0], String.valueOf(answer[1]));
      Assert.areEqual(
        'The weeks changed since you chose the file. Choose it again.',
        answer[1]
      );
    }
  }

  // API-1.177: a remembered answer saved by someone else at the same moment (the platform's
  // duplicate) is a conflict to an AI, to try again.
  @IsTest
  static void anAnswerSavedTwiceAtOnceIsAConflict() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow (made up)');
      String key = ImportAnswers.keyOf(camp.Id, 'kind|Lunch');
      insert as user new ImportAnswer__c(
        Camp__c = camp.Id,
        Key__c = key,
        QuestionKey__c = 'kind|Lunch',
        Answer__c = 'activity'
      );
      ImportAnswer__c again = new ImportAnswer__c(
        Camp__c = camp.Id,
        Key__c = key,
        QuestionKey__c = 'kind|Lunch',
        Answer__c = 'fixed'
      );
      Test.startTest();
      List<Object> answer = post(
        new Meets('answer', new Map<String, Object>{ 'row' => again })
      );
      Test.stopTest();
      Assert.areEqual(409, answer[0], String.valueOf(answer[1]));
      Assert.areEqual(
        'Someone else saved at the same time. Try again.',
        answer[1]
      );
    }
  }

  // API-1.177: a worksheet saved on a review of the setup someone has changed since (ImportSeen,
  // the screen's own check) is a conflict to an AI.
  @IsTest
  static void aWorksheetOnAnOldReviewIsAConflict() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow (made up)');
      Season__c season = TestData.season(camp.Id, 'Summer 2026');
      String seen = AgentImportStamp.of(season.Id, camp.Id);
      // Someone else adds a week after the review was read.
      TestData.weeks(season.Id, 1);
      String request = JSON.serialize(
        new Map<String, Object>{
          'seasonId' => season.Id,
          'seen' => seen,
          'files' => 'camp.xlsx',
          'records' => new List<Object>(),
          'campWords' => new List<Object>()
        }
      );
      Test.startTest();
      List<Object> answer = post(
        new Meets('workbook', new Map<String, Object>{ 'request' => request })
      );
      Test.stopTest();
      Assert.areEqual(409, answer[0], String.valueOf(answer[1]));
      Assert.areEqual(ImportSeen.CHANGED, answer[1]);
    }
  }
}
