/**
 * What the setup screens mark as guessed from a file, read and said to look right through an agent
 * or the command line (docs/protocol/api.md API-1.59, API-1.60), on a made-up camp's import: the
 * screen's own read and its own Looks right, refused with nothing changed when what the AI saw has
 * changed. Every record is made by the scheduler, inside the same System.runAs.
 */
@IsTest
private class AgentGuessesTest {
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
    if (door instanceof AgentRequest.Read) {
      AgentRequest.answer((AgentRequest.Read) door);
    } else {
      AgentRequest.answer((AgentRequest.Change) door);
    }
    Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    return new List<Object>{
      RestContext.response.statusCode,
      answer.get('message')
    };
  }

  /** A new camp's week, imported with what Camp Setup marks as guessed (as SetupGuessesTest). */
  private static Season__c guessedCamp() {
    Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
    Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
    Map<String, Object> plan = ImportTestPlans.newCamp(season.Id);
    plan.put(
      'guessed',
      new List<Object>{
        guessed('Activity', 'A|Swim', new List<Object>{ 'often', 'who' }),
        guessed('Activity', 'A|Boating', new List<Object>{ 'often', 'who' }),
        guessed('Location', 'L|Hall', new List<Object>{ 'fits' }),
        guessed('Group', 'G|Bunk 1', new List<Object>{ 'division' })
      }
    );
    ImportController.saveSetup(
      ImportTestStamps.lastYearSeen(JSON.serialize(plan))
    );
    return season;
  }

  private static Map<String, Object> guessed(
    String kind,
    String key,
    List<Object> fields
  ) {
    return new Map<String, Object>{
      'kind' => kind,
      'key' => key,
      'fields' => fields
    };
  }

  /** The camp's guesses still remembered (Looks right forgets one). */
  private static Integer remembered() {
    Integer result = 0;
    for (ImportAnswer__c row : [
      SELECT QuestionKey__c
      FROM ImportAnswer__c
      WITH SYSTEM_MODE
    ]) {
      if (row.QuestionKey__c.startsWith(SetupGuessValues.PREFIX)) {
        result++;
      }
    }
    return result;
  }

  /** A Looks right asked for: kind, name, field, then seen (left out when null). */
  private static Map<String, Object> confirm(List<String> asked) {
    Map<String, Object> body = new Map<String, Object>{
      'season' => 'Summer 2027',
      'kind' => asked[0],
      'name' => asked[1],
      'field' => asked[2]
    };
    if (asked[3] != null) {
      body.put('seen', asked[3]);
    }
    return body;
  }

  // API-1.59
  @IsTest
  static void readSaysWhatCampSetupMarksWithItsValueNow() {
    System.runAs(ShoreshTestData.scheduler()) {
      guessedCamp();
      Test.startTest();
      List<Object> read = ask(
        new AgentReadGuesses(),
        'GET',
        new Map<String, Object>{ 'season' => 'Summer 2027' }
      );
      Test.stopTest();
      Assert.areEqual(200, read[0], String.valueOf(read[1]));
      String said = (String) read[1];
      for (
        String one : new List<String>{
          '"Swim": how_often 1 to 2 a week',
          '"Swim": who everyone',
          '"Boating": how_often 0 to 1 a week',
          '"Boating": who Seniors',
          '"Hall": groups_that_fit 4',
          '"Bunk 1" in program "Main": division Juniors'
        }
      ) {
        Assert.isTrue(said.contains(one), one + ' in: ' + said);
      }
    }
  }

  // API-1.60
  @IsTest
  static void looksRightIsTheMarksOwnWithTheValueSeen() {
    System.runAs(ShoreshTestData.scheduler()) {
      guessedCamp();
      Test.startTest();
      Integer before = Limits.getQueries();
      List<Object> done = ask(
        new AgentConfirmGuess(),
        'POST',
        confirm(
          new List<String>{ 'Activity', 'swim', 'how often', '1 to 2 a week' }
        )
      );
      Integer queries = Limits.getQueries() - before;
      List<Object> again = ask(
        new AgentConfirmGuess(),
        'POST',
        confirm(
          new List<String>{ 'activity', 'Swim', 'how_often', '1 to 2 a week' }
        )
      );
      List<Object> bunk = ask(
        new AgentConfirmGuess(),
        'POST',
        confirm(new List<String>{ 'group', 'Bunk 1', 'division', 'Juniors' })
      );
      Test.stopTest();

      Assert.areEqual(200, done[0], String.valueOf(done[1]));
      // The field in words, as Camp Setup's column names it, never its input name how_often.
      Assert.areEqual(
        'Marked Looks right: the activity "Swim", times per week: 1 to 2 a week. Camp Setup no longer marks it as guessed.',
        done[1]
      );
      Assert.areEqual(409, again[0], 'once looked at, it is no longer marked');
      Assert.areEqual(200, bunk[0], String.valueOf(bunk[1]));
      // Of six: Swim's how often and Bunk 1's division looked at, forgotten as the mark forgets.
      Assert.areEqual(4, remembered());
      Assert.isTrue(
        queries < 31,
        'One Looks right stays well under 100 queries: ' + queries
      );
    }
  }

  // API-1.60, API-1.25: a guess named by a look-alike ("S-W-I-M" for Swim) is found as every name
  // is found; its own record is then locked and the guesses read again before Looks right
  // (review of #645).
  @IsTest
  static void aLookAlikeNameIsLockedAndReadAgainBeforeLooksRight() {
    System.runAs(ShoreshTestData.scheduler()) {
      guessedCamp();
      Test.startTest();
      Integer before = Limits.getQueries();
      List<Object> done = ask(
        new AgentConfirmGuess(),
        'POST',
        confirm(
          new List<String>{
            'Activity',
            'S-W-I-M',
            'how often',
            '1 to 2 a week'
          }
        )
      );
      Integer queries = Limits.getQueries() - before;
      Test.stopTest();
      Assert.areEqual(200, done[0], String.valueOf(done[1]));
      Assert.isTrue(
        queries < 61,
        'A look-alike read twice still stays under 100 queries: ' + queries
      );
    }
  }

  // API-1.60
  @IsTest
  static void aGuessChangedOrSeenOtherwiseIsRefusedWithNothingChanged() {
    System.runAs(ShoreshTestData.scheduler()) {
      Season__c season = guessedCamp();
      Id hall = [
        SELECT Id
        FROM Location__c
        WHERE Season__c = :season.Id AND Name = 'Hall'
        WITH USER_MODE
      ]
      .Id;
      Test.startTest();
      List<Object> noSeen = ask(
        new AgentConfirmGuess(),
        'POST',
        confirm(new List<String>{ 'activity', 'Swim', 'how_often', null })
      );
      List<Object> stale = ask(
        new AgentConfirmGuess(),
        'POST',
        confirm(
          new List<String>{ 'activity', 'Swim', 'how_often', '1 to 3 a week' }
        )
      );
      // Changed since the AI read it: the mark is gone, and nothing is marked as looked at.
      Database.update(
        new Location__c(Id = hall, GroupsThatFit__c = 5),
        AccessLevel.USER_MODE
      );
      List<Object> changed = ask(
        new AgentConfirmGuess(),
        'POST',
        confirm(new List<String>{ 'location', 'Hall', 'groups_that_fit', '4' })
      );
      Test.stopTest();

      Assert.areEqual(400, noSeen[0], String.valueOf(noSeen[1]));
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(409, changed[0], String.valueOf(changed[1]));
      // MEMO-8.2: Hall's guess went with the change itself; no refusal forgot one.
      Assert.areEqual(5, remembered(), 'a refusal forgets no guess');
    }
  }

  // API-1.60, MEMO-8.1: two groups of one name in one program (each in its own division), both
  // guessed, are told apart by the value the AI read; the other stays marked.
  @IsTest
  static void twoGroupsOfOneNameInAProgramAreToldApartByTheValueSeen() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      Map<String, Object> plan = ImportTestPlans.newCamp(season.Id);
      // No Lunch: six groups would be more than Hall's 4 at Lunch, and the import refuses it.
      plan.put('fixedActivities', new List<Object>());
      List<Object> guesses = new List<Object>();
      for (String division : new List<String>{ 'Juniors', 'Seniors' }) {
        ImportTestPlans.add(
          plan,
          'groups',
          ImportTestPlans.entry(
            new List<Object>{
              'key',
              'G|Cabin A ' + division,
              'divisionKey',
              'D|P0|' + division,
              'name',
              'Cabin A',
              'sortOrder',
              9
            }
          )
        );
        guesses.add(
          guessed(
            'Group',
            'G|Cabin A ' + division,
            new List<Object>{ 'division' }
          )
        );
      }
      plan.put('guessed', guesses);
      ImportController.saveSetup(
        ImportTestStamps.lastYearSeen(JSON.serialize(plan))
      );
      Id inJuniors = [
        SELECT Id
        FROM Group__c
        WHERE Name = 'Cabin A' AND Division__r.Name = 'Juniors'
        WITH USER_MODE
      ]
      .Id;

      Test.startTest();
      List<Object> done = ask(
        new AgentConfirmGuess(),
        'POST',
        confirm(new List<String>{ 'group', 'Cabin A', 'division', 'Seniors' })
      );
      Test.stopTest();

      Assert.areEqual(200, done[0], String.valueOf(done[1]));
      List<ImportAnswer__c> left = [
        SELECT Guess__c
        FROM ImportAnswer__c
        WHERE Guess__c != NULL
        WITH SYSTEM_MODE
      ];
      Assert.areEqual(1, left.size());
      Assert.areEqual(
        SetupGuessValues.guessOf(inJuniors, SetupGuessValues.DIVISION),
        left[0].Guess__c,
        'the Juniors Cabin A is still marked'
      );
    }
  }

  private static AgentGuesses.Entry bunkIn(Id recordId, String program) {
    AgentGuesses.Entry entry = new AgentGuesses.Entry(
      new Group__c(Id = recordId, Name = 'Bunk 1'),
      'Group',
      program
    );
    entry.field = 'division';
    return entry;
  }

  // API-1.60
  @IsTest
  static void aNameTwoProgramsShareIsAskedAboutNeverPicked() {
    Id one = Id.valueOf(
      Group__c.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED)
        .getKeyPrefix() + '000000000001'
    );
    Id two = Id.valueOf(
      Group__c.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED)
        .getKeyPrefix() + '000000000002'
    );
    List<AgentGuesses.Entry> standing = new List<AgentGuesses.Entry>{
      bunkIn(one, 'Main'),
      bunkIn(two, 'Teens')
    };
    String asked;
    try {
      AgentConfirmGuess.onlyOne(standing, bunkIn(null, null));
    } catch (ShoreshException e) {
      asked = e.getMessage();
    }
    Assert.isTrue(
      asked != null && asked.contains('Main, Teens'),
      'both programs named: ' + asked
    );
    Assert.areEqual(
      two,
      AgentConfirmGuess.onlyOne(standing, bunkIn(null, 'teens')).recordId
    );
  }

  // CORE-1.0, CORE-1.34: Looks right on a location's groups that fit says them in the camp's
  // words ("Edot that fit"), never the input's name groups_that_fit.
  @IsTest
  static void looksRightSaysTheFieldInTheCampsWords() {
    System.runAs(ShoreshTestData.scheduler()) {
      Season__c season = guessedCamp();
      Database.insert(
        new CampLabel__c(
          Camp__c = [
            SELECT Camp__c
            FROM Season__c
            WHERE Id = :season.Id
            WITH SYSTEM_MODE
          ]
          .Camp__c,
          ModelTerm__c = 'Group',
          Singular__c = 'Edah',
          Plural__c = 'Edot'
        ),
        AccessLevel.SYSTEM_MODE
      );
      Test.startTest();
      List<Object> done = ask(
        new AgentConfirmGuess(),
        'POST',
        confirm(new List<String>{ 'location', 'Hall', 'groups_that_fit', '4' })
      );
      Test.stopTest();
      Assert.areEqual(
        'Marked Looks right: the location "Hall", Edot that fit: 4. Camp Setup no longer marks it as guessed.',
        done[1]
      );
    }
  }
}
