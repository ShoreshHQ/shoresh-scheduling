/**
 * Changing setup fields and adding setup records through an agent or the command line
 * (docs/protocol/api.md API-1.49, API-1.50), on GeneratedTestData's synthetic camp: the setup
 * table's own row save and Add, with the table's new-row defaults and required fields, refused in
 * plain words naming what would do.
 */
@IsTest
private class AgentSetupChangeTest {
  /** POST to change or add in the camp's season; answers [status, sentence]. */
  private static List<Object> post(String action, Map<String, Object> fields) {
    Map<String, Object> body = new Map<String, Object>{
      'season' => [
        SELECT Name
        FROM Season__c
        WHERE Id = :GeneratedTestData.ids.get('Season')
        WITH SYSTEM_MODE
      ]
      .Name
    };
    body.putAll(fields);
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = action == 'read' ? 'GET' : 'POST';
    if (action == 'read') {
      for (String key : body.keySet()) {
        RestContext.request.addParameter(key, String.valueOf(body.get(key)));
      }
    } else {
      RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    }
    RestContext.response = new RestResponse();
    if (action == 'read') {
      AgentRequest.answer(new AgentReadSetup());
    } else {
      AgentRequest.answer(
        action == 'change'
          ? (AgentRequest.Change) new AgentChangeSetup()
          : new AgentAddSetup()
      );
    }
    Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    return new List<Object>{
      RestContext.response.statusCode,
      answer.get('message')
    };
  }

  /** Main runs on Saturday too, said to change_in_setup as read. */
  private static List<Object> saturdayOnMain() {
    return post(
      'change',
      new Map<String, Object>{
        'kind' => 'program',
        'name' => 'Main',
        'fields' => new Map<String, Object>{ 'saturday' => 'yes' },
        'seen' => new Map<String, Object>{ 'saturday' => 'no' }
      }
    );
  }

  // WEEK-2.7
  @IsTest
  static void aProgramsNewDayMovesTheWeeksAndTheAnswerSaysSo() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Test.startTest();
      List<Object> saturday = saturdayOnMain();
      Test.stopTest();
      String said = String.valueOf(saturday[1]);
      Assert.areEqual(200, saturday[0], said);
      Assert.isTrue(said.contains('now run Monday to Saturday.'), said);
      Assert.areEqual(
        Date.newInstance(2026, 7, 4),
        [
          SELECT EndDate__c
          FROM Week__c
          WHERE Id = :GeneratedTestData.ids.get('Week 1')
          WITH SYSTEM_MODE
        ]
        .EndDate__c
      );
    }
  }

  // API-1.49, API-1.25: a field naming one of two records that read the same takes the one
  // spelled exactly so; otherwise it is refused naming both, with nothing saved.
  @IsTest
  static void aFieldNamingALookAlikeTakesTheExactOneOrIsRefused() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Location__c twin = new Location__c(
        Season__c = ids.get('Season'),
        Name = 'GYM!',
        GroupsThatFit__c = 1
      );
      Database.insert(twin, AccessLevel.SYSTEM_MODE);
      Test.startTest();
      List<Object> folded = post(
        'change',
        new Map<String, Object>{
          'kind' => 'activity',
          'name' => 'Swim',
          'fields' => new Map<String, Object>{ 'location' => 'gym' },
          'seen' => new Map<String, Object>{ 'location' => 'Pool' }
        }
      );
      List<Object> exact = post(
        'change',
        new Map<String, Object>{
          'kind' => 'activity',
          'name' => 'Swim',
          'fields' => new Map<String, Object>{ 'location' => 'GYM!' },
          'seen' => new Map<String, Object>{ 'location' => 'Pool' }
        }
      );
      Test.stopTest();
      Assert.areEqual(400, folded[0], String.valueOf(folded[1]));
      Assert.isTrue(
        String.valueOf(folded[1])
          .contains(
            '"Gym" and "GYM!" are both locations with that name, so Shoresh can\'t tell which you mean. Nothing was changed.'
          ),
        String.valueOf(folded[1])
      );
      Assert.areEqual(200, exact[0], String.valueOf(exact[1]));
      Assert.areEqual(
        twin.Id,
        [
          SELECT Location__c
          FROM Activity__c
          WHERE Id = :ids.get('Swim')
          WITH SYSTEM_MODE
        ]
        .Location__c
      );
    }
  }

  // API-1.49
  @IsTest
  static void changingFieldsIsTheSetupTablesRowSave() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Test.startTest();
      List<Object> read = post(
        'read',
        new Map<String, Object>{ 'kind' => 'time block', 'name' => 'Lunch' }
      );
      String lunchStart = String.valueOf(read[1])
        .substringAfter('start_time: ')
        .substringBefore(';');
      List<Object> swim = post(
        'change',
        new Map<String, Object>{
          'kind' => 'activity',
          'name' => 'swim',
          'fields' => new Map<String, Object>{
            'length' => 2,
            'location' => 'gym',
            'priority' => 'high',
            'outdoor' => 'yes'
          },
          'seen' => new Map<String, Object>{
            'length' => '1',
            'location' => 'Pool',
            'priority' => 'Low',
            'outdoor' => 'no'
          }
        }
      );
      List<Object> lunch = post(
        'change',
        new Map<String, Object>{
          'kind' => 'time block',
          'name' => 'Lunch',
          'fields' => new Map<String, Object>{ 'start_time' => '12:30 pm' },
          'seen' => new Map<String, Object>{ 'start_time' => lunchStart }
        }
      );
      List<Object> moved = post(
        'change',
        new Map<String, Object>{
          'kind' => 'group',
          'name' => 'Group A',
          'fields' => new Map<String, Object>{ 'division' => 'Seniors' },
          'seen' => new Map<String, Object>{ 'division' => 'Juniors' }
        }
      );
      List<Object> noField = post(
        'change',
        new Map<String, Object>{
          'kind' => 'location',
          'name' => 'Pool',
          'fields' => new Map<String, Object>{ 'capacity' => '4' }
        }
      );
      List<Object> noPlace = post(
        'change',
        new Map<String, Object>{
          'kind' => 'activity',
          'name' => 'Soccer',
          'fields' => new Map<String, Object>{ 'location' => 'Lake' }
        }
      );
      List<Object> badTime = post(
        'change',
        new Map<String, Object>{
          'kind' => 'time block',
          'name' => 'Lunch',
          'fields' => new Map<String, Object>{ 'end_time' => 'noonish' }
        }
      );
      Test.stopTest();
      Assert.areEqual(200, read[0], String.valueOf(read[1]));
      Assert.isTrue(
        String.valueOf(read[1])
          .startsWith('The time block "Lunch" holds start_time: '),
        String.valueOf(read[1])
      );
      Assert.areEqual(200, swim[0], String.valueOf(swim[1]));
      Assert.areEqual(
        'Changed the activity "Swim": location gym, length 2, priority high, outdoor yes.',
        swim[1]
      );
      Activity__c activity = [
        SELECT Length__c, Location__c, Priority__c, Outdoor__c
        FROM Activity__c
        WHERE Id = :GeneratedTestData.ids.get('Swim')
        WITH SYSTEM_MODE
      ];
      Assert.areEqual(2, activity.Length__c);
      Assert.areEqual(GeneratedTestData.ids.get('Gym'), activity.Location__c);
      Assert.areEqual('High', activity.Priority__c);
      Assert.isTrue(activity.Outdoor__c);
      Assert.areEqual(200, lunch[0], String.valueOf(lunch[1]));
      Assert.areEqual(
        Time.newInstance(12, 30, 0, 0),
        [
          SELECT StartTime__c
          FROM TimeBlock__c
          WHERE Id = :GeneratedTestData.ids.get('Lunch')
          WITH SYSTEM_MODE
        ]
        .StartTime__c
      );
      Assert.areEqual(200, moved[0], String.valueOf(moved[1]));
      Assert.areEqual(
        GeneratedTestData.ids.get('Seniors'),
        [
          SELECT Division__c
          FROM Group__c
          WHERE Id = :GeneratedTestData.ids.get('Group A')
          WITH SYSTEM_MODE
        ]
        .Division__c
      );
      Assert.areEqual(400, noField[0]);
      Assert.areEqual(
        'A location has no field "capacity". Its fields: location_type, groups_that_fit, area, notes.',
        noField[1]
      );
      Assert.areEqual('An activity', AgentSetupFields.aOrAn('activity'));
      Assert.areEqual(
        Time.newInstance(12, 0, 0, 0),
        AgentSetupTimes.timeOf('start_time', '12 PM')
      );
      Assert.areEqual(
        Time.newInstance(0, 15, 0, 0),
        AgentSetupTimes.timeOf('start_time', '12:15am')
      );
      Assert.areEqual(
        Time.newInstance(14, 30, 0, 0),
        AgentSetupTimes.timeOf('start_time', '14:30')
      );
      Assert.areEqual(400, noPlace[0]);
      Assert.isTrue(
        String.valueOf(noPlace[1])
          .startsWith(
            'There is no location called "Lake" that you can see. The locations: '
          ),
        String.valueOf(noPlace[1])
      );
      Assert.areEqual(400, badTime[0]);
      Assert.areEqual('Give the end time as a time like 9:00 AM.', badTime[1]);
    }
  }

  // API-1.50
  @IsTest
  static void addingIsTheSetupTablesAdd() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Test.startTest();
      List<Object> archery = post(
        'add',
        new Map<String, Object>{
          'kind' => 'activity',
          'name' => 'Archery',
          'fields' => new Map<String, Object>{ 'location' => 'Field A' }
        }
      );
      List<Object> groupD = post(
        'add',
        new Map<String, Object>{
          'kind' => 'group',
          'name' => 'Group D',
          'fields' => new Map<String, Object>{ 'division' => 'Juniors' }
        }
      );
      List<Object> cit = post(
        'add',
        new Map<String, Object>{
          'kind' => 'group',
          'name' => 'CIT',
          'program' => 'Main',
          'fields' => new Map<String, Object>{ 'division' => 'none' }
        }
      );
      List<Object> noEnd = post(
        'add',
        new Map<String, Object>{
          'kind' => 'time block',
          'name' => 'Period 3',
          'fields' => new Map<String, Object>{ 'start_time' => '2:00 PM' }
        }
      );
      List<Object> noProgram = post(
        'add',
        new Map<String, Object>{
          'kind' => 'division',
          'name' => 'Teens',
          'program' => 'Day camp'
        }
      );
      Test.stopTest();
      Assert.areEqual(200, archery[0], String.valueOf(archery[1]));
      Assert.areEqual(
        'Added the activity "Archery": location Field A.',
        archery[1]
      );
      Activity__c added = [
        SELECT Length__c, Priority__c, Location__c, SortOrder__c
        FROM Activity__c
        WHERE Name = 'Archery'
        WITH SYSTEM_MODE
      ];
      Assert.areEqual(1, added.Length__c);
      Assert.areEqual('Low', added.Priority__c);
      Assert.areEqual(GeneratedTestData.ids.get('Field A'), added.Location__c);
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM Activity__c
          WHERE SortOrder__c >= :added.SortOrder__c AND Id != :added.Id
          WITH SYSTEM_MODE
        ],
        'A new row goes last.'
      );
      Assert.areEqual(200, groupD[0], String.valueOf(groupD[1]));
      Group__c d = [
        SELECT Division__c, Availability__c
        FROM Group__c
        WHERE Name = 'Group D'
        WITH SYSTEM_MODE
      ];
      Assert.areEqual(GeneratedTestData.ids.get('Juniors'), d.Division__c);
      Assert.areEqual('AllDay', d.Availability__c);
      Assert.areEqual(200, cit[0], String.valueOf(cit[1]));
      Assert.isTrue(
        [
          SELECT Division__r.NoDivision__c
          FROM Group__c
          WHERE Name = 'CIT'
          WITH SYSTEM_MODE
        ]
        .Division__r.NoDivision__c
      );
      Assert.areEqual(400, noEnd[0]);
      Assert.areEqual(
        'A new time block needs these fields too: end_time.',
        noEnd[1]
      );
      Assert.areEqual(400, noProgram[0]);
      Assert.areEqual(
        'There is no program called "Day camp" that you can see. The programs: Main.',
        noProgram[1]
      );
    }
  }

  // API-1.49
  @IsTest
  static void aChangeSomeoneMadeSinceTheReadIsRefused() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id swim = GeneratedTestData.ids.get('Swim');
      Test.startTest();
      // The AI read length 1; then the director made it 3 on Camp Setup.
      update as user new Activity__c(Id = swim, Length__c = 3);
      List<Object> stale = post(
        'change',
        new Map<String, Object>{
          'kind' => 'activity',
          'name' => 'Swim',
          'fields' => new Map<String, Object>{ 'length' => '2' },
          'seen' => new Map<String, Object>{ 'length' => '1' }
        }
      );
      List<Object> unseen = post(
        'change',
        new Map<String, Object>{
          'kind' => 'activity',
          'name' => 'Swim',
          'fields' => new Map<String, Object>{ 'length' => '2' }
        }
      );
      List<Object> fraction = post(
        'change',
        new Map<String, Object>{
          'kind' => 'activity',
          'name' => 'Swim',
          'fields' => new Map<String, Object>{ 'length' => '1.5' },
          'seen' => new Map<String, Object>{ 'length' => '3' }
        }
      );
      Test.stopTest();
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(
        'Someone else changed "Swim" since, so nothing was saved. Read it again in Shoresh.',
        stale[1]
      );
      Assert.areEqual(
        3,
        [SELECT Length__c FROM Activity__c WHERE Id = :swim WITH SYSTEM_MODE]
        .Length__c
      );
      Assert.areEqual(400, unseen[0]);
      Assert.isTrue(
        String.valueOf(unseen[1])
          .startsWith(
            'Say what each field held when you read it (seen: length)'
          ),
        String.valueOf(unseen[1])
      );
      Assert.areEqual(400, fraction[0]);
      Assert.areEqual(
        'Give the length as a whole number, like 2.',
        fraction[1]
      );
    }
  }

  /** A failure Shoresh can't explain, as the platform's own would be. */
  private class OddException extends Exception {
  }

  /** A week that can't be saved, failing as given. */
  private class WeeksRefused implements SetupWrite.WeekSaves {
    private final Exception failure;
    WeeksRefused(Exception failure) {
      this.failure = failure;
    }
    public void saveWeeks(List<Week__c> weeks) {
      throw failure;
    }
  }

  /** The AI adding Saturday to Main while a week's save fails as given: [status, words]. */
  private static List<Object> saturdayWhileWeeksFail(Exception failure) {
    SetupWrite.weekSavesForTest = new WeeksRefused(failure);
    return saturdayOnMain();
  }

  // API-1.49, WEEK-2.7, API-1.177: the days and the weeks are one save: a week that can't be saved
  // refuses the change, days included, saying so first, and keeping the failure's kind: someone
  // else's change since is a conflict (409), a refusal a refusal (400), and a failure Shoresh
  // can't explain stays one (500) with one support code.
  @IsTest
  static void aWeekThatCantBeSavedRefusesTheWholeChangeAsItsKind() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      String first = '"Main" not saved. The weeks couldn\'t follow the new days, so nothing was saved. ';
      Test.startTest();
      List<Object> since = saturdayWhileWeeksFail(
        new ChangedSinceException('Week 2 was changed by someone else since.')
      );
      List<Object> refused = saturdayWhileWeeksFail(
        new SchedulingException('Week 2 is archived.')
      );
      List<Object> unknown = saturdayWhileWeeksFail(
        new OddException('A platform failure')
      );
      Test.stopTest();
      Assert.areEqual(409, since[0], String.valueOf(since[1]));
      Assert.areEqual(
        first + 'Week 2 was changed by someone else since.',
        since[1]
      );
      Assert.areEqual(400, refused[0], String.valueOf(refused[1]));
      Assert.areEqual(first + 'Week 2 is archived.', refused[1]);
      Assert.areEqual(500, unknown[0], String.valueOf(unknown[1]));
      String said = (String) unknown[1];
      Assert.isTrue(
        said.startsWith(first + 'Shoresh couldn\'t tell why.'),
        said
      );
      Assert.areEqual(1, said.countMatches('For support'), said);
      Assert.isFalse(said.contains('A platform failure'), said);
      Assert.isFalse(
        [
          SELECT Saturday__c
          FROM Program__c
          WHERE Id = :GeneratedTestData.ids.get('Main')
          WITH SYSTEM_MODE
        ]
        .Saturday__c,
        'Nothing is saved, the new day included'
      );
    }
  }

  // API-1.49, WEEK-2.7: weeks that can't follow a program's new days (another number of weeks)
  // stay as they are; the days are saved and the answer says why.
  @IsTest
  static void weeksThatCantFollowLeaveTheNewDaysSavedAndSayWhy() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Date weekOneEnd = [
        SELECT EndDate__c
        FROM Week__c
        WHERE Id = :GeneratedTestData.ids.get('Week 1')
        WITH SYSTEM_MODE
      ]
      .EndDate__c;
      // One week fewer than the season's days would hold.
      Database.delete(
        [
          SELECT Id
          FROM Week__c
          WHERE Season__c = :GeneratedTestData.ids.get('Season')
          WITH SYSTEM_MODE
          ORDER BY StartDate__c DESC
          LIMIT 1
        ],
        AccessLevel.SYSTEM_MODE
      );
      Test.startTest();
      List<Object> saturday = saturdayOnMain();
      Test.stopTest();
      String said = String.valueOf(saturday[1]);
      Assert.areEqual(200, saturday[0], said);
      Assert.isTrue(said.contains(' were left as they are'), said);
      Assert.isTrue(
        [
          SELECT Saturday__c
          FROM Program__c
          WHERE Id = :GeneratedTestData.ids.get('Main')
          WITH SYSTEM_MODE
        ]
        .Saturday__c,
        'The new day is saved'
      );
      Assert.areEqual(
        weekOneEnd,
        [
          SELECT EndDate__c
          FROM Week__c
          WHERE Id = :GeneratedTestData.ids.get('Week 1')
          WITH SYSTEM_MODE
        ]
        .EndDate__c
      );
    }
  }

  // API-1.50: a new program is numbered as Camp Setup numbers it (how many there are, plus one),
  // and a new division counts no holding "No division" record (DIV-1.1).
  @IsTest
  static void aNewProgramAndDivisionAreNumberedAsTheTablesNumberThem() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Database.update(
        new Program__c(
          Id = GeneratedTestData.ids.get('Main'),
          SortOrder__c = 5
        ),
        AccessLevel.SYSTEM_MODE
      );
      Assert.areEqual(
        200,
        post(
          'add',
          new Map<String, Object>{
            'kind' => 'group',
            'name' => 'CIT',
            'fields' => new Map<String, Object>{ 'division' => 'none' }
          }
        )[0]
      );
      Id holdingId = [
        SELECT Division__c
        FROM Group__c
        WHERE Name = 'CIT'
        WITH SYSTEM_MODE
      ]
      .Division__c;
      Database.update(
        new Division__c(Id = holdingId, SortOrder__c = 50),
        AccessLevel.SYSTEM_MODE
      );
      Decimal lastDivision = [
        SELECT SortOrder__c
        FROM Division__c
        WHERE
          Program__c = :GeneratedTestData.ids.get('Main')
          AND NoDivision__c = FALSE
        WITH SYSTEM_MODE
        ORDER BY SortOrder__c DESC NULLS LAST
        LIMIT 1
      ]
      .SortOrder__c;
      Test.startTest();
      List<Object> evening = post(
        'add',
        new Map<String, Object>{ 'kind' => 'program', 'name' => 'Evening' }
      );
      List<Object> teens = post(
        'add',
        new Map<String, Object>{
          'kind' => 'division',
          'name' => 'Teens',
          'program' => 'Main'
        }
      );
      Test.stopTest();
      Assert.areEqual(200, evening[0], String.valueOf(evening[1]));
      Assert.areEqual(
        2,
        [
          SELECT SortOrder__c
          FROM Program__c
          WHERE Name = 'Evening'
          WITH SYSTEM_MODE
        ]
        .SortOrder__c
      );
      Assert.areEqual(200, teens[0], String.valueOf(teens[1]));
      Assert.areEqual(
        lastDivision + 1,
        [
          SELECT SortOrder__c
          FROM Division__c
          WHERE Name = 'Teens'
          WITH SYSTEM_MODE
        ]
        .SortOrder__c
      );
    }
  }

  // API-1.47: a holding "No division" record is no division an AI can find (DIV-1.1).
  @IsTest
  static void aHoldingNoDivisionRecordIsNoDivisionAnAiCanFind() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      post(
        'add',
        new Map<String, Object>{
          'kind' => 'group',
          'name' => 'CIT',
          'fields' => new Map<String, Object>{ 'division' => 'none' }
        }
      );
      Test.startTest();
      List<Object> asHolding = post(
        'read',
        new Map<String, Object>{ 'kind' => 'division', 'name' => 'CIT' }
      );
      Test.stopTest();
      String said = String.valueOf(asHolding[1]);
      Assert.areEqual(400, asHolding[0], said);
      Assert.isTrue(said.contains('"CIT"'), said);
      Assert.isTrue(
        [
          SELECT Division__r.NoDivision__c
          FROM Group__c
          WHERE Name = 'CIT'
          WITH SYSTEM_MODE
        ]
        .Division__r.NoDivision__c
      );
    }
  }

  // API-1.50: a new group without its division is refused at the door's own web address, saying
  // how to ask for none; nothing is added.
  @IsTest
  static void aNewGroupWithoutItsDivisionSaysHowToAskForNone() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'POST';
      RestContext.request.requestBody = Blob.valueOf(
        JSON.serialize(
          new Map<String, Object>{
            'season' => [
              SELECT Name
              FROM Season__c
              WHERE Id = :GeneratedTestData.ids.get('Season')
              WITH SYSTEM_MODE
            ]
            .Name,
            'kind' => 'group',
            'name' => 'Group E'
          }
        )
      );
      RestContext.response = new RestResponse();
      Test.startTest();
      AgentAddSetup.post();
      Test.stopTest();
      Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
        RestContext.response.responseBody.toString()
      );
      Assert.areEqual(
        400,
        RestContext.response.statusCode,
        String.valueOf(answer)
      );
      Assert.areEqual(
        'A new group needs these fields too: division ("none" for no division).',
        answer.get('message')
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Group__c WHERE Name = 'Group E' WITH USER_MODE]
      );
    }
  }

  // API-1.50: a new record with no name, or with no program named in a season of two, is refused
  // asking for it; nothing is added.
  @IsTest
  static void aNewRecordWithoutItsNameOrProgramIsAskedFor() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      insert as user new Program__c(
        Season__c = GeneratedTestData.ids.get('Season'),
        Name = 'Overnight',
        SortOrder__c = 9
      );
      Integer divisionsBefore = [
        SELECT COUNT()
        FROM Division__c
        WITH USER_MODE
      ];
      Integer activitiesBefore = [
        SELECT COUNT()
        FROM Activity__c
        WITH USER_MODE
      ];
      Test.startTest();
      List<Object> noName = post(
        'add',
        new Map<String, Object>{ 'kind' => 'activity', 'name' => ' ' }
      );
      List<Object> noProgram = post(
        'add',
        new Map<String, Object>{ 'kind' => 'division', 'name' => 'Teens' }
      );
      Test.stopTest();
      Assert.areEqual(400, noName[0], String.valueOf(noName[1]));
      Assert.areEqual('Say what to call the new activity (name).', noName[1]);
      Assert.areEqual(400, noProgram[0], String.valueOf(noProgram[1]));
      String said = String.valueOf(noProgram[1]);
      Assert.isTrue(said.startsWith('Say which program (program). '), said);
      Assert.isTrue(said.contains('Main') && said.contains('Overnight'), said);
      Assert.areEqual(
        divisionsBefore,
        [SELECT COUNT() FROM Division__c WITH USER_MODE],
        'no division added'
      );
      Assert.areEqual(
        activitiesBefore,
        [SELECT COUNT() FROM Activity__c WITH USER_MODE],
        'no activity added'
      );
    }
  }

  // API-1.25, API-1.47: the program a new record goes in is found as every name is found
  // (FoundByName): spelled exactly so wins over one that only reads the same, and with neither
  // spelled so both are named, never the first taken.
  @IsTest
  static void aNewRecordsProgramIsTheOneSpelledSoOrAsked() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Program__c shouty = new Program__c(
        Season__c = GeneratedTestData.ids.get('Season'),
        Name = 'MAIN!',
        SortOrder__c = 9
      );
      insert as user shouty;
      Test.startTest();
      List<Object> exact = post(
        'add',
        new Map<String, Object>{
          'kind' => 'division',
          'name' => 'Teens',
          'program' => 'MAIN!'
        }
      );
      List<Object> neither = post(
        'add',
        new Map<String, Object>{
          'kind' => 'division',
          'name' => 'Look-alike check',
          'program' => 'main'
        }
      );
      Test.stopTest();
      Assert.areEqual(200, exact[0], String.valueOf(exact[1]));
      Assert.areEqual(
        shouty.Id,
        [SELECT Program__c FROM Division__c WHERE Name = 'Teens' WITH USER_MODE]
        .Program__c
      );
      Assert.areEqual(400, neither[0], String.valueOf(neither[1]));
      Assert.areEqual(
        '"Main" and "MAIN!" are both programs with that name, so Shoresh can\'t tell which you mean. Nothing was changed.',
        neither[1]
      );
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM Division__c
          WHERE Name = 'Look-alike check'
          WITH USER_MODE
        ]
      );
    }
  }
}
