/**
 * Import a list, Import worksheet and Undo last import through an agent or the command line
 * (docs/protocol/api.md API-1.80 to API-1.83), on a made-up camp: what the screen reads is read
 * with the setup's stamp, the screen's own save runs only while the setup still has that stamp,
 * and Undo undoes only the last import as read. Records are made inside the scheduler's runAs.
 */
@IsTest
private class AgentImportsTest {
  private static final String SEASON = 'Summer 2031 (made up)';

  /** The made-up camp: a season with a gym; answers the season's Id. */
  private static Id camp() {
    Camp__c record = ShoreshTestData.camp('Pine Hollow (made up)');
    Season__c season = ShoreshTestData.season(record.Id, SEASON);
    Location__c gym = new Location__c(
      Season__c = season.Id,
      Name = 'Gym',
      GroupsThatFit__c = 2
    );
    insert as user gym;
    return season.Id;
  }

  /** A GET of what the screen reads; answers [status, the answer as JSON]. */
  private static List<Object> read(Boolean workbook) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'GET';
    RestContext.request.addParameter('season', SEASON);
    RestContext.response = new RestResponse();
    if (workbook) {
      AgentImportWorksheet.get();
    } else {
      AgentImportList.get();
    }
    return new List<Object>{
      RestContext.response.statusCode,
      JSON.deserializeUntyped(RestContext.response.responseBody.toString())
    };
  }

  /** One request to a door; answers [status, sentence]. */
  private static List<Object> ask(
    Object door,
    String method,
    Map<String, Object> body
  ) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = method;
    if (method == 'GET') {
      for (String key : body.keySet()) {
        RestContext.request.addParameter(key, String.valueOf(body.get(key)));
      }
    } else {
      RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    }
    RestContext.response = new RestResponse();
    AgentAskFirstTestCalls.answer(door);
    Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    return new List<Object>{
      RestContext.response.statusCode,
      answer.get('message')
    };
  }

  private static String activities(Id seasonId, String name) {
    return JSON.serialize(
      ImportTestPlans.listPlan(
        seasonId,
        new List<Object>{
          ImportTestPlans.newActivity(
            name,
            new Map<String, Object>(),
            new List<Object>()
          )
        }
      )
    );
  }

  private static Map<String, Object> save(String seen, String plan) {
    return new Map<String, Object>{
      'season' => SEASON,
      'seen' => seen,
      'plan' => plan
    };
  }

  private static Integer named(String name) {
    return [SELECT COUNT() FROM Activity__c WHERE Name = :name];
  }

  /** The review's seen, read as the connector reads it; asserts the read stays well in bounds. */
  private static String seenNow() {
    Integer before = Limits.getQueries();
    List<Object> first = read(false);
    Integer reading = Limits.getQueries() - before;
    Map<String, Object> answer = (Map<String, Object>) first[1];
    Assert.areEqual(200, first[0]);
    // Bound: measured 32 (2026-11-25).
    Assert.isTrue(
      reading < 37,
      'one read stays well under the limit: ' + reading
    );
    Assert.isNotNull(answer.get('setup'));
    Assert.isNotNull(answer.get('answers'));
    return (String) answer.get('seen');
  }

  // API-1.80
  @IsTest
  static void aListIsTheScreensSaveOnlyWhileTheSetupIsAsRead() {
    System.runAs(ShoreshTestData.scheduler()) {
      Id seasonId = camp();
      String seen = seenNow();
      Test.startTest();
      List<Object> saved = ask(
        new AgentImportList(),
        'POST',
        save(seen, activities(seasonId, 'Canoeing'))
      );
      Integer saving = Limits.getQueries();
      Test.stopTest();
      // The setup changed with that save: the review read before it is refused.
      List<Object> stale = ask(
        new AgentImportList(),
        'POST',
        save(seen, activities(seasonId, 'Kayaking'))
      );
      Assert.areEqual(16, seen.length());
      Assert.areEqual(200, saved[0], String.valueOf(saved[1]));
      // Bound: measured 18 (2026-11-25).
      Assert.isTrue(
        saving < 23,
        'a save stays well under the limit: ' + saving
      );
      Map<String, Object> result = (Map<String, Object>) JSON.deserializeUntyped(
        (String) saved[1]
      );
      Assert.areEqual(
        1,
        ((Map<String, Object>) result.get('added')).get('Activity')
      );
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(1, named('Canoeing'));
      Assert.areEqual(0, named('Kayaking'));
    }
  }

  // API-1.80
  @IsTest
  static void aListIsRefusedWithoutTheSetupAsReadOrForAnotherSeason() {
    System.runAs(ShoreshTestData.scheduler()) {
      Id seasonId = camp();
      String seen = seenNow();
      Id other = ShoreshTestData.camp('Other (made up)').Id;
      Test.startTest();
      List<Object> wrong = ask(
        new AgentImportList(),
        'POST',
        save('0000000000000000', activities(seasonId, 'Canoeing'))
      );
      List<Object> none = ask(
        new AgentImportList(),
        'POST',
        save('', activities(seasonId, 'Canoeing'))
      );
      List<Object> elsewhere = ask(
        new AgentImportList(),
        'POST',
        save(seen, activities(other, 'Canoeing'))
      );
      Test.stopTest();
      Assert.areEqual(409, wrong[0], String.valueOf(wrong[1]));
      Assert.areEqual(400, none[0]);
      Assert.areEqual(400, elsewhere[0]);
      Assert.areEqual(0, named('Canoeing'));
    }
  }

  // CORE-6.28 (review of #648): a worksheet's camp word that isn't what its review showed is the
  // same conflict (409) as a setup changed since, with nothing saved.
  @IsTest
  static void aWorksheetsCampWordChangedSinceIsAConflict() {
    System.runAs(ShoreshTestData.scheduler()) {
      Id seasonId = camp();
      Map<String, Object> word = ImportTestPlans.word(
        'Group',
        'Cabin',
        'Cabins'
      );
      // The review showed Bunk; the camp says Group.
      word.put('seen', 'Bunk / Bunks');
      String plan = JSON.serialize(
        ImportTestPlans.workbookPlan(
          seasonId,
          new List<Object>(),
          new List<Object>{ word }
        )
      );
      List<Object> first = read(true);
      String seen = (String) ((Map<String, Object>) first[1]).get('seen');
      Test.startTest();
      List<Object> saved = ask(
        new AgentImportWorksheet(),
        'POST',
        save(seen, plan)
      );
      Test.stopTest();
      Assert.areEqual(409, saved[0], String.valueOf(saved[1]));
      Assert.isTrue(
        String.valueOf(saved[1]).contains('since the file was reviewed'),
        String.valueOf(saved[1])
      );
      Assert.areEqual(0, [SELECT COUNT() FROM CampLabel__c WITH SYSTEM_MODE]);
    }
  }

  // API-1.81
  @IsTest
  static void aWorksheetIsTheScreensSaveWithTheSetupSeen() {
    System.runAs(ShoreshTestData.scheduler()) {
      Id seasonId = camp();
      String plan = JSON.serialize(
        ImportTestPlans.workbookPlan(
          seasonId,
          new List<Object>{
            ImportTestPlans.rec(
              'Location',
              'Location:Lake',
              new Map<String, Object>{
                'Name' => 'Lake',
                'GroupsThatFit__c' => 1
              }
            )
          },
          new List<Object>()
        )
      );
      List<Object> first = read(true);
      String seen = (String) ((Map<String, Object>) first[1]).get('seen');
      Test.startTest();
      List<Object> saved = ask(
        new AgentImportWorksheet(),
        'POST',
        save(seen, plan)
      );
      Test.stopTest();
      Assert.areEqual(200, first[0]);
      Assert.areEqual(200, saved[0], String.valueOf(saved[1]));
      Assert.areEqual(1, [SELECT COUNT() FROM Location__c WHERE Name = 'Lake']);
      Assert.areEqual(
        'camp.xlsx',
        [SELECT Files__c FROM Import__c WHERE Season__c = :seasonId].Files__c
      );
    }
  }

  // API-1.82, API-1.83
  @IsTest
  static void undoIsTheScreensUndoOfTheLastImportRead() {
    System.runAs(ShoreshTestData.scheduler()) {
      Id seasonId = camp();
      Id older = ImportController.saveList(
          ImportTestPlans.asSeen(activities(seasonId, 'Canoeing'))
        )
        .importId;
      Id last = ImportController.saveList(
          ImportTestPlans.asSeen(activities(seasonId, 'Kayaking'))
        )
        .importId;
      Map<String, Object> asked = new Map<String, Object>{ 'season' => SEASON };
      Test.startTest();
      List<Object> listed = ask(new AgentReadLastImports(), 'GET', asked);
      List<Object> earlier = ask(
        new AgentUndoImport(),
        'POST',
        new Map<String, Object>{ 'season' => SEASON, 'seen' => older }
      );
      List<Object> undone = ask(
        new AgentUndoImport(),
        'POST',
        new Map<String, Object>{ 'season' => SEASON, 'seen' => last }
      );
      List<Object> again = ask(
        new AgentUndoImport(),
        'POST',
        new Map<String, Object>{ 'season' => SEASON, 'seen' => last }
      );
      List<Object> after = ask(new AgentReadLastImports(), 'GET', asked);
      Test.stopTest();
      Assert.areEqual(200, listed[0], String.valueOf(listed[1]));
      String said = (String) listed[1];
      Assert.isTrue(
        said.contains('Last import: activities.csv (Activities)'),
        said
      );
      Assert.isTrue(said.contains('seen: "' + last + '"'), said);
      Assert.areEqual(409, earlier[0], String.valueOf(earlier[1]));
      Assert.areEqual(200, undone[0], String.valueOf(undone[1]));
      Map<String, Object> result = (Map<String, Object>) JSON.deserializeUntyped(
        (String) undone[1]
      );
      Assert.isTrue((Integer) result.get('removed') >= 1);
      Assert.areEqual(0, named('Kayaking'));
      Assert.areEqual(1, named('Canoeing'), 'only the last import is undone');
      Assert.areEqual(400, again[0]);
      Assert.isTrue(((String) after[1]).startsWith('Nothing imported'));
    }
  }

  // CORE-6.10: an import's time is said month first, by the read and by the undo's ask-first.
  @IsTest
  static void anImportsTimeIsSaidMonthFirst() {
    System.runAs(ShoreshTestData.scheduler()) {
      Id last = ImportController.saveList(
          ImportTestPlans.asSeen(activities(camp(), 'Kayaking'))
        )
        .importId;
      Test.setCreatedDate(last, Datetime.newInstance(2026, 11, 1, 10, 3, 0));
      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'POST';
      RestContext.request.requestBody = Blob.valueOf(
        JSON.serialize(
          new Map<String, Object>{ 'season' => SEASON, 'seen' => last }
        )
      );
      RestContext.response = new RestResponse();
      Test.startTest();
      // Asked first, not yet undone.
      AgentRequest.answer(new AgentUndoImport());
      String undo = RestContext.response.responseBody.toString();
      List<Object> listed = ask(
        new AgentReadLastImports(),
        'GET',
        new Map<String, Object>{ 'season' => SEASON }
      );
      Test.stopTest();
      Assert.isTrue(
        ((String) listed[1])
          .contains(', Nov 1, 2026 10:03 AM, seen: "' + last + '"'),
        String.valueOf(listed[1])
      );
      Assert.isTrue(
        undo.contains(', Nov 1, 2026 10:03 AM. What it added'),
        undo
      );
    }
  }

  // API-1.82: an outside system's last batch is listed for its own Undo, named by where it came
  // from, at the read's web address.
  @IsTest
  static void anOutsideSystemsLastBatchIsListedWithWhereItCameFrom() {
    System.runAs(ShoreshTestData.scheduler()) {
      Import__c batch = new Import__c(
        Season__c = camp(),
        Source__c = 'Bunk Planner (made up)',
        Files__c = 'campers from Bunk Planner (made up)'
      );
      Database.insert(batch, AccessLevel.SYSTEM_MODE);
      Test.setCreatedDate(
        batch.Id,
        Datetime.newInstance(2026, 11, 1, 10, 3, 0)
      );
      Test.startTest();
      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'GET';
      RestContext.request.addParameter('season', SEASON);
      RestContext.response = new RestResponse();
      AgentReadLastImports.get();
      Test.stopTest();
      String said = (String) ((Map<String, Object>) JSON.deserializeUntyped(
          RestContext.response.responseBody.toString()
        ))
        .get('message');
      Assert.areEqual(200, RestContext.response.statusCode, said);
      Assert.isTrue(
        said.contains(
          'Last from Bunk Planner (made up): campers, Nov 1, 2026 10:03 AM, seen: "' +
            batch.Id +
            '", from: "Bunk Planner (made up)"'
        ),
        said
      );
    }
  }

  // API-1.82: an Id read with other capitals is another Id, so Undo is refused as not the one read.
  @IsTest
  static void undoRefusesAnIdReadWithOtherCapitals() {
    System.runAs(ShoreshTestData.scheduler()) {
      Id seasonId = camp();
      Id last = ImportController.saveList(
          ImportTestPlans.asSeen(activities(seasonId, 'Kayaking'))
        )
        .importId;
      String other = String.valueOf(last).left(15).swapCase();
      Assert.isFalse(String.valueOf(last).left(15).equals(other));
      Test.startTest();
      List<Object> answer = ask(
        new AgentUndoImport(),
        'POST',
        new Map<String, Object>{ 'season' => SEASON, 'seen' => other }
      );
      Test.stopTest();
      Assert.areEqual(409, answer[0], String.valueOf(answer[1]));
      Assert.areEqual(1, named('Kayaking'), 'nothing was undone');
    }
  }
}
