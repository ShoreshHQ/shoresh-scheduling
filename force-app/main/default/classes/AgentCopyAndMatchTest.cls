/**
 * Copy season and "Update to match setup" through an agent or the command line
 * (docs/protocol/api.md API-1.61 to API-1.64), on GeneratedTestData's synthetic camp: each the
 * screen's own preview and save, refused with nothing saved when what the AI saw has changed.
 */
@IsTest
private class AgentCopyAndMatchTest {
  private static Season__c season() {
    return [
      SELECT Id, Name, Camp__c, StartDate__c, EndDate__c
      FROM Season__c
      WHERE Id = :GeneratedTestData.ids.get('Season')
      WITH SYSTEM_MODE
    ];
  }

  private static Map<String, Object> copyAsk(
    Season__c season,
    String name,
    Map<String, Object> seen
  ) {
    Map<String, Object> body = new Map<String, Object>{
      'season' => season.Name,
      'name' => name,
      'start_date' => String.valueOf(season.StartDate__c.addDays(364))
    };
    if (seen != null) {
      body.put('seen', seen);
    }
    return body;
  }

  private static Integer seasons() {
    return [SELECT COUNT() FROM Season__c WITH SYSTEM_MODE];
  }

  // API-1.61
  @IsTest
  static void copyReadIsTheCopyPagesPreview() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Season__c season = season();
      Date start = season.StartDate__c.addDays(364);
      Test.startTest();
      List<Object> read = AgentAskFirstTestCalls.ask(
        new AgentReadSeasonCopy(),
        'GET',
        new Map<String, Object>{
          'season' => season.Name,
          'start_date' => String.valueOf(start)
        }
      );
      List<Object> noDate = AgentAskFirstTestCalls.ask(
        new AgentReadSeasonCopy(),
        'GET',
        new Map<String, Object>{ 'season' => season.Name }
      );
      Test.stopTest();
      Assert.areEqual(200, read[0], String.valueOf(read[1]));
      Map<String, String> seen = AgentCopySeason.seenOf(
        SeasonSetupController.previewCopy(season.Id, start)
      );
      for (String key : seen.keySet()) {
        Assert.isTrue(
          ((String) read[1]).contains(key + ': ' + seen.get(key)),
          key + ' in: ' + read[1]
        );
      }
      Assert.areEqual(400, noDate[0], String.valueOf(noDate[1]));
    }
  }

  // API-1.62, INGEST-5.10: the AI's copy is the new season's last import; its Undo takes it away.
  @IsTest
  static void ingest510TheAisCopyIsUndoneByTheAisUndo() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Season__c season = season();
      Integer before = seasons();
      // The Copy the AI's copy_season makes (its answer is copyIsTheCopyPagesCopyWithTheDatesSeen's);
      // the AI's ask-first preview of the undo then fits beside it before the test starts.
      SeasonSetupController.copySeason(
        season.Id,
        'Next summer',
        season.StartDate__c.addDays(364)
      );
      Id copyId = [SELECT Id FROM Season__c WHERE Name = 'Next summer'].Id;
      Map<String, Object> undo = new Map<String, Object>{
        'season' => 'Next summer',
        'seen' => ImportUndo.latest(copyId)
      };
      // Worked out without the try (API-1.181), so the setup's limits hold it.
      undo.put(
        AgentAskFirst.FIELD,
        AgentAskFirstTestCalls.confirmUntried(new AgentUndoImport(), undo)
      );
      Test.startTest();
      List<Object> undone = AgentAskFirstTestCalls.ask(
        new AgentUndoImport(),
        'POST',
        undo
      );
      Test.stopTest();
      Assert.areEqual(200, undone[0], String.valueOf(undone[1]));
      Map<String, Object> result = (Map<String, Object>) JSON.deserializeUntyped(
        (String) undone[1]
      );
      Assert.areEqual(true, result.get('seasonRemoved'));
      Assert.areEqual(before, seasons());
    }
  }

  // API-1.62
  @IsTest
  static void copyIsTheCopyPagesCopyWithTheDatesSeen() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Season__c season = season();
      Map<String, Object> seen = new Map<String, Object>();
      Map<String, String> dates = AgentCopySeason.seenOf(
        SeasonSetupController.previewCopy(
          season.Id,
          season.StartDate__c.addDays(364)
        )
      );
      for (String key : dates.keySet()) {
        seen.put(key, dates.get(key));
      }
      Map<String, Object> stale = seen.clone();
      stale.put(AgentCopySeason.WHOLE, 'something else');
      // The ask-first question says, in plain words, that Shoresh stays where it is.
      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'POST';
      RestContext.request.requestBody = Blob.valueOf(
        JSON.serialize(copyAsk(season, 'Next summer', seen))
      );
      RestContext.response = new RestResponse();
      AgentRequest.answer(new AgentCopySeason());
      String question = (String) ((Map<String, Object>) JSON.deserializeUntyped(
          RestContext.response.responseBody.toString()
        ))
        .get('message');
      Integer before = seasons();
      Test.startTest();
      List<Object> noSeen = AgentAskFirstTestCalls.ask(
        new AgentCopySeason(),
        'POST',
        copyAsk(season, 'Next summer', null)
      );
      List<Object> refused = AgentAskFirstTestCalls.ask(
        new AgentCopySeason(),
        'POST',
        copyAsk(season, 'Next summer', stale)
      );
      Integer afterRefused = seasons();
      List<Object> taken = AgentAskFirstTestCalls.ask(
        new AgentCopySeason(),
        'POST',
        copyAsk(season, season.Name, seen)
      );
      // The yes with the question's confirm, worked out without the try (API-1.181): the question
      // above tried the copy already, before the test's limits.
      Map<String, Object> yes = copyAsk(season, 'Next summer', seen);
      yes.put(
        AgentAskFirst.FIELD,
        AgentAskFirstTestCalls.confirmUntried(new AgentCopySeason(), yes)
      );
      List<Object> copied = AgentAskFirstTestCalls.ask(
        new AgentCopySeason(),
        'POST',
        yes
      );
      Test.stopTest();
      Assert.isTrue(
        question.contains(
          '"' +
            season.Name +
            '" itself is unchanged, and Shoresh doesn\'t switch to "Next summer": name it to work in it.'
        ),
        question
      );
      Assert.areEqual(400, noSeen[0], String.valueOf(noSeen[1]));
      Assert.areEqual(409, refused[0], String.valueOf(refused[1]));
      Assert.areEqual(before, afterRefused, 'nothing copied when refused');
      Assert.areEqual(400, taken[0], String.valueOf(taken[1]));
      Assert.areEqual(200, copied[0], String.valueOf(copied[1]));
      Assert.isTrue(
        ((String) copied[1]).contains('undo_import'),
        String.valueOf(copied[1])
      );
      Season__c copy = [
        SELECT CopiedFrom__c, StartDate__c
        FROM Season__c
        WHERE Name = 'Next summer'
        WITH SYSTEM_MODE
      ];
      Assert.areEqual(season.Id, copy.CopiedFrom__c);
      Assert.areEqual(season.StartDate__c.addDays(364), copy.StartDate__c);
      Assert.areEqual(season.StartDate__c, season().StartDate__c);
    }
  }

  /** The generated week with Swim in Group A's Monday Lunch, then Swim deleted from setup. */
  private static Id weekWithSwimGone(Map<String, Id> ids) {
    GeneratedWeekSave request = GeneratedTestData.filled(
      GeneratedTestData.request(
        GeneratedTestData.inputs(),
        GeneratedSaves.GENERATE,
        1
      ),
      'Gym games'
    );
    GeneratedTestData.put(
      request.days[0],
      GeneratedTestData.at(GeneratedTestData.GROUP_A, GeneratedTestData.LUNCH),
      'Swim'
    );
    Id draftId = GeneratedTestData.save(request).scheduleId;
    Database.delete(ids.get('Swim'), AccessLevel.SYSTEM_MODE);
    return draftId;
  }

  private static Map<String, Object> weekAsk(Id draftId) {
    Schedule__c draft = [
      SELECT Week__r.Name, Program__r.Name
      FROM Schedule__c
      WHERE Id = :draftId
      WITH SYSTEM_MODE
    ];
    return new Map<String, Object>{
      'season' => season().Name,
      'week' => draft.Week__r.Name,
      'program' => draft.Program__r.Name
    };
  }

  // API-1.63
  @IsTest
  static void setupChangesAreTheScreensListWithTheWeekSeen() {
    System.runAs(TestData.scheduler()) {
      Id draftId = weekWithSwimGone(GeneratedTestData.camp());
      Map<String, Object> weekAsked = weekAsk(draftId);
      Test.startTest();
      List<Object> read = AgentAskFirstTestCalls.ask(
        new AgentReadSetupChanges(),
        'GET',
        weekAsked
      );
      Test.stopTest();
      SetupMatch.Preview preview = SetupMatchController.getSetupChanges(
        draftId
      );
      String said = (String) read[1];
      Assert.areEqual(200, read[0], said);
      Assert.isTrue(said.contains(preview.changes[0].key), said);
      Assert.isTrue(said.contains('Swim -> Open (Deleted from setup)'), said);
      Assert.isTrue(
        said.contains(AgentUpdateToMatch.seenOf(preview.revisions)),
        said
      );
    }
  }

  /** The week's change asked for: its key, with the week as read (seen) unless told. */
  private static Map<String, Object> updateAsk(
    Map<String, Object> weekAsked,
    List<String> keyAndSeen
  ) {
    Map<String, Object> body = weekAsked.clone();
    body.put('changes', new List<Object>{ keyAndSeen[0] });
    body.put('seen', keyAndSeen[1]);
    return body;
  }

  /**
   * The one change the week shows, and the week as read: [key, seen, whether it replaces a
   * placement]. One read: a test camp's setup and week fill most of a test's queries.
   */
  private static List<String> shown(Id draftId) {
    SetupMatch.Preview preview = SetupMatchController.getSetupChanges(draftId);
    return new List<String>{
      preview.changes[0].key,
      AgentUpdateToMatch.seenOf(preview.revisions),
      String.valueOf(preview.changes[0].takesChoices)
    };
  }

  // API-1.64
  @IsTest
  static void updateIsRefusedWhenTheWeekOrSetupChangedSince() {
    System.runAs(TestData.scheduler()) {
      Id draftId = weekWithSwimGone(GeneratedTestData.camp());
      Map<String, Object> weekAsked = weekAsk(draftId);
      List<String> read = shown(draftId);
      Test.startTest();
      List<Object> stale = AgentAskFirstTestCalls.ask(
        new AgentUpdateToMatch(),
        'POST',
        updateAsk(weekAsked, new List<String>{ read[0], 'not the week' })
      );
      List<Object> unknown = AgentAskFirstTestCalls.ask(
        new AgentUpdateToMatch(),
        'POST',
        updateAsk(weekAsked, new List<String>{ 'no such change', read[1] })
      );
      Test.stopTest();
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(409, unknown[0], String.valueOf(unknown[1]));
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM Schedule__c
          WHERE SourceSchedule__c = :draftId
          WITH SYSTEM_MODE
        ],
        'nothing kept or changed when refused'
      );
    }
  }

  // API-1.106: run on its own, with no question before it, an update refuses and changes nothing.
  @IsTest
  static void anUpdateRunWithNoQuestionBeforeItIsRefusedAndChangesNothing() {
    System.runAs(TestData.scheduler()) {
      Id draftId = weekWithSwimGone(GeneratedTestData.camp());
      Map<String, Object> weekAsked = weekAsk(draftId);
      List<String> read = shown(draftId);
      read.remove(2);
      String said;
      Test.startTest();
      try {
        new AgentUpdateToMatch().run(updateAsk(weekAsked, read));
      } catch (SchedulingException e) {
        said = e.getMessage();
      }
      Boolean stillDiffers = !SetupMatchController.getSetupChanges(draftId)
        .changes.isEmpty();
      Test.stopTest();
      Assert.areEqual(
        'Shoresh has to ask before it does this. Nothing was done.',
        said
      );
      Assert.isTrue(stillDiffers, 'the week still differs from setup');
    }
  }

  // API-1.64
  @IsTest
  static void updateIsTheScreensUpdateWithTheWeekSeen() {
    System.runAs(TestData.scheduler()) {
      Id draftId = weekWithSwimGone(GeneratedTestData.camp());
      Map<String, Object> weekAsked = weekAsk(draftId);
      List<String> read = shown(draftId);
      Boolean replacesHand = Boolean.valueOf(read.remove(2));
      Map<String, Object> yes = updateAsk(weekAsked, read);
      Test.startTest();
      // The person's yes, asked first, so the request counted is the confirmed update alone
      // (API-1.106).
      String confirm = AgentAskFirstTestCalls.confirmFor(
        new AgentUpdateToMatch(),
        yes
      );
      if (confirm != null) {
        yes.put(AgentAskFirst.FIELD, confirm);
      }
      Integer before = Limits.getQueries();
      List<Object> done = AgentAskFirstTestCalls.ask(
        new AgentUpdateToMatch(),
        'POST',
        yes
      );
      Integer queries = Limits.getQueries() - before;
      Boolean matched = SetupMatchController.getSetupChanges(draftId)
        .changes.isEmpty();
      Test.stopTest();
      Assert.areEqual(200, done[0], String.valueOf(done[1]));
      Assert.isTrue(matched, 'the week matches setup after the update');
      // API-1.148: only the version the screen's update keeps, when it keeps one (what was chosen
      // by hand replaced), as the screen keeps it.
      List<Schedule__c> kept = [
        SELECT Name, VersionReason__c
        FROM Schedule__c
        WHERE SourceSchedule__c = :draftId
        WITH SYSTEM_MODE
      ];
      Assert.areEqual(replacesHand ? 1 : 0, kept.size(), String.valueOf(kept));
      for (Schedule__c version : kept) {
        Assert.areEqual(SetupMatch.BEFORE_UPDATE, version.Name);
        Assert.areEqual(ManualVersions.AUTO_SAVED, version.VersionReason__c);
      }
      Assert.isTrue(queries < 49, 'Update used ' + queries + ' queries');
    }
  }

  // API-1.106, API-1.64: an update that replaces a placement asks first, naming the cell (never as
  // chosen by hand when nothing shows it was, LOCK-5.6), and changes nothing until the person's
  // yes.
  @IsTest
  static void anUpdateThatReplacesAHandPlacementAsksFirst() {
    System.runAs(TestData.scheduler()) {
      Id draftId = weekWithSwimGone(GeneratedTestData.camp());
      Map<String, Object> weekAsked = weekAsk(draftId);
      List<String> read = shown(draftId);
      Assert.areEqual('true', read.remove(2), 'Swim is replaced');
      Map<String, Object> asked = updateAsk(weekAsked, read);
      // A test camp's setup and week fill most of the queries before the test starts.
      Test.startTest();
      String confirm = AgentAskFirstTestCalls.confirmFor(
        new AgentUpdateToMatch(),
        asked
      );
      String preview = (String) ((Map<String, Object>) JSON.deserializeUntyped(
          RestContext.response.responseBody.toString()
        ))
        .get('preview');
      String asIs = WeekTickets.stamp(ScheduleDays.read(draftId));
      Map<String, Object> yes = asked.clone();
      yes.put(AgentAskFirst.FIELD, confirm);
      List<Object> done = AgentAskFirstTestCalls.ask(
        new AgentUpdateToMatch(),
        'POST',
        yes
      );
      Boolean matched = SetupMatchController.getSetupChanges(draftId)
        .changes.isEmpty();
      Test.stopTest();
      Assert.isNotNull(confirm, 'asks first');
      Assert.isTrue(
        preview.contains(
          'to match setup, replacing: Group A · Monday · Lunch: Swim -> Open (Deleted from setup). A lock'
        ),
        preview
      );
      Assert.isTrue(preview.contains(SetupMatch.BEFORE_UPDATE), preview);
      Assert.areEqual(
        read[1],
        AgentUpdateToMatch.seenOf(asIs),
        'nothing changed before the yes'
      );
      Assert.areEqual(200, done[0], String.valueOf(done[1]));
      Assert.isTrue(matched, 'updated on the yes');
    }
  }

  // API-1.64, API-1.14: the screen has no Undo for an update; Undo says so, changing nothing.
  @IsTest
  static void anUpdateHasNoUndoAsOnTheScreen() {
    System.runAs(TestData.scheduler()) {
      Id draftId = weekWithSwimGone(GeneratedTestData.camp());
      Map<String, Object> weekAsked = weekAsk(draftId);
      List<String> read = shown(draftId);
      read.remove(2);
      Test.startTest();
      List<Object> done = AgentAskFirstTestCalls.ask(
        new AgentUpdateToMatch(),
        'POST',
        updateAsk(weekAsked, read)
      );
      String updated = WeekTickets.stamp(ScheduleDays.read(draftId));
      Map<String, Object> undoAsked = new Map<String, Object>(weekAsked);
      undoAsked.put(
        'held',
        AgentUndoTestCalls.held(AgentUndoTestCalls.undoIn(RestContext.response))
      );
      Integer before = Limits.getQueries();
      List<Object> undone = AgentAskFirstTestCalls.ask(
        new AgentUndo(),
        'POST',
        undoAsked
      );
      Integer queries = Limits.getQueries() - before;
      String after = WeekTickets.stamp(ScheduleDays.read(draftId));
      Test.stopTest();
      Assert.isTrue(queries < 40, 'Undo used ' + queries + ' queries');
      Assert.areEqual(200, done[0], String.valueOf(done[1]));
      Assert.areEqual(400, undone[0], String.valueOf(undone[1]));
      Assert.isTrue(
        String.valueOf(undone[1])
          .startsWith(
            'The screen has no Undo for "Update to Match Setup", so nothing was undone.'
          ),
        String.valueOf(undone[1])
      );
      Assert.areEqual(updated, after, 'the update stays, nothing changed');
    }
  }

  // A date that doesn't exist is refused through the tool, never moved to one that does.
  @IsTest
  static void copyRefusesADateThatDoesNotExist() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow');
      Database.insert(
        new Season__c(
          Camp__c = camp.Id,
          Name = 'Summer',
          Status__c = 'Planning',
          StartDate__c = Date.newInstance(2027, 6, 28),
          EndDate__c = Date.newInstance(2027, 8, 6)
        ),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'POST';
      RestContext.request.requestBody = Blob.valueOf(
        JSON.serialize(
          new Map<String, Object>{
            'season' => 'Summer',
            'name' => 'Summer two',
            'start_date' => '2027-02-30'
          }
        )
      );
      RestContext.response = new RestResponse();
      AgentRequest.answer(new AgentCopySeason());
      Test.stopTest();
      String said = RestContext.response.responseBody.toString();
      Assert.areEqual(400, RestContext.response.statusCode, said);
      Assert.isTrue(said.contains('as a date like'), said);
      Assert.areEqual(1, [SELECT COUNT() FROM Season__c]);
    }
  }
}
