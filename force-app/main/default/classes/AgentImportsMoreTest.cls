/**
 * Import last year and a special schedule from a file through an agent or the command line
 * (docs/protocol/api.md API-1.84, API-1.85), and a large camp worksheet saved through the agent's
 * door within one request's query limit (API-1.81), on made-up camps. Records are made inside
 * the scheduler's runAs.
 */
@IsTest
private class AgentImportsMoreTest {
  private static final String SEASON = 'Summer 2032 (made up)';

  private static Id camp() {
    Camp__c record = ShoreshTestData.camp('Cedar Brook (made up)');
    return ShoreshTestData.season(record.Id, SEASON).Id;
  }

  /** A GET of what the screen reads; answers its seen. */
  private static String seenBy(String door) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'GET';
    RestContext.request.addParameter('season', SEASON);
    RestContext.response = new RestResponse();
    if (door == 'lastYear') {
      AgentImportLastYear.get();
    } else {
      AgentImportWorksheet.get();
    }
    Assert.areEqual(200, RestContext.response.statusCode);
    Map<String, Object> read = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    if (door == 'lastYear') {
      Assert.isTrue(
        read.containsKey('imported'),
        'what earlier imports brought in'
      );
    }
    return (String) read.get('seen');
  }

  /** One POST to a door; answers [status, sentence]. */
  private static List<Object> post(
    AgentRequest.Change door,
    Map<String, Object> body
  ) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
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

  private static Map<String, Object> save(String seen, Object plan) {
    return new Map<String, Object>{
      'season' => SEASON,
      'seen' => seen,
      'plan' => JSON.serialize(plan)
    };
  }

  // API-1.84
  @IsTest
  static void lastYearIsTheScreensSaveOnlyWhileTheSetupIsAsRead() {
    System.runAs(ShoreshTestData.scheduler()) {
      Id seasonId = camp();
      String seen = seenBy('lastYear');
      Test.startTest();
      List<Object> saved = post(
        new AgentImportLastYear(),
        save(seen, ImportTestPlans.newCamp(seasonId))
      );
      Integer saving = Limits.getQueries();
      Test.stopTest();
      List<Object> stale = post(
        new AgentImportLastYear(),
        save(seen, ImportTestPlans.newCamp(seasonId))
      );
      Assert.areEqual(200, saved[0], String.valueOf(saved[1]));
      // Bound: the screen's own save: measured 41 (2026-11-25).
      Assert.isTrue(saving < 46, 'one save within the limit: ' + saving);
      Map<String, Object> result = (Map<String, Object>) JSON.deserializeUntyped(
        (String) saved[1]
      );
      Assert.isNotNull(result.get('importId'));
      Assert.isTrue(
        !((Map<String, Object>) result.get('added')).isEmpty(),
        'the camp was added'
      );
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM Import__c WHERE Season__c = :seasonId]
      );
    }
  }

  // API-1.81: a whole camp's worksheet, many rows a sheet, in one request through the door.
  @IsTest
  static void aLargeWorksheetSavesWithinOneRequestsQueryLimit() {
    System.runAs(ShoreshTestData.scheduler()) {
      Id seasonId = camp();
      List<Object> records = largeCamp();
      String seen = seenBy('worksheet');
      Test.startTest();
      List<Object> saved = post(
        new AgentImportWorksheet(),
        save(
          seen,
          ImportTestPlans.workbookPlan(seasonId, records, new List<Object>())
        )
      );
      Integer saving = Limits.getQueries();
      Test.stopTest();
      Assert.areEqual(200, saved[0], String.valueOf(saved[1]));
      // Bound: the screen's own save of a large worksheet: measured 31 (2026-11-25).
      Assert.isTrue(
        saving < 36,
        'a large worksheet keeps room under the 100-query limit: ' + saving
      );
      Assert.areEqual(
        200,
        [SELECT COUNT() FROM Activity__c WHERE Season__c = :seasonId]
      );
      Assert.areEqual(
        96,
        [
          SELECT COUNT()
          FROM Group__c
          WHERE Division__r.Program__r.Season__c = :seasonId
        ]
      );
    }
  }

  /**
   * Two programs, each with 6 divisions of 8 groups, 10 time blocks and 4 fixed activities; 40
   * locations and 200 activities: about 470 rows across the sheets.
   */
  private static List<Object> largeCamp() {
    List<Object> records = new List<Object>();
    for (Integer l = 0; l < 40; l++) {
      records.add(
        ImportTestPlans.rec(
          'Location',
          'Location:Place ' + l,
          new Map<String, Object>{
            'Name' => 'Place ' + l,
            'GroupsThatFit__c' => 2
          }
        )
      );
    }
    records.addAll(programRecords('Program:Program 0', 'Program 0'));
    records.addAll(programRecords('Program:Program 1', 'Program 1'));
    for (Integer a = 0; a < 200; a++) {
      records.add(
        ImportTestPlans.newActivity(
          'Activity ' + a,
          new Map<String, Object>{
            'Location__c' => 'Location:Place ' + Math.mod(a, 40)
          },
          new List<Object>()
        )
      );
    }
    return records;
  }

  /** One program: its divisions and groups, time blocks and fixed activities. */
  private static List<Object> programRecords(String program, String name) {
    List<Object> records = new List<Object>();
    Map<String, Object> days = new Map<String, Object>{ 'Name' => name };
    for (String day : ImportTestPlans.WEEK) {
      days.put(day + '__c', true);
    }
    records.add(ImportTestPlans.rec('Program', program, days));
    records.addAll(divisionRecords(program, name));
    for (Integer b = 0; b < 10; b++) {
      String start = String.valueOf(8 + b).leftPad(2, '0') + ':00';
      String finish = String.valueOf(8 + b).leftPad(2, '0') + ':45';
      records.add(
        ImportTestPlans.linked(
          ImportTestPlans.rec(
            'TimeBlock',
            'TimeBlock:' + program + ':Period ' + b,
            new Map<String, Object>{
              'Name' => 'Period ' + b,
              'StartTime__c' => start,
              'EndTime__c' => finish,
              'PartOfDay__c' => 8 + b < 12 ? 'Morning' : 'Afternoon'
            }
          ),
          new Map<String, Object>{ 'Program__c' => program }
        )
      );
    }
    for (Integer f = 0; f < 4; f++) {
      records.add(
        ImportTestPlans.linked(
          ImportTestPlans.rec(
            'FixedActivity',
            'FixedActivity:' + program + ':Meal ' + f,
            new Map<String, Object>{ 'Name' => 'Meal ' + f, 'Length__c' => 1 }
          ),
          new Map<String, Object>{
            'Program__c' => program,
            'TimeBlock__c' => 'TimeBlock:' +
            program +
            ':Period ' +
            f,
            'Location__c' => null
          }
        )
      );
    }
    return records;
  }

  /** A program's six divisions of eight groups. */
  private static List<Object> divisionRecords(String program, String name) {
    List<Object> records = new List<Object>();
    for (Integer d = 0; d < 6; d++) {
      String division = 'Division:' + program + ':Unit ' + d;
      records.add(
        ImportTestPlans.linked(
          ImportTestPlans.rec(
            'Division',
            division,
            new Map<String, Object>{ 'Name' => 'Unit ' + d }
          ),
          new Map<String, Object>{ 'Program__c' => program }
        )
      );
      for (Integer g = 0; g < 8; g++) {
        records.add(
          ImportTestPlans.linked(
            ImportTestPlans.rec(
              'Group',
              'Group:' + division + ':' + name + ' bunk ' + d + '-' + g,
              new Map<String, Object>{
                'Name' => name +
                ' bunk ' +
                d +
                '-' +
                g,
                'Availability__c' => 'AllDay'
              }
            ),
            new Map<String, Object>{ 'Division__c' => division }
          )
        );
      }
    }
    return records;
  }

  // API-1.85
  @IsTest
  static void aSpecialScheduleFromAFileIsThePagesImportAtTheRevisionRead() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SpecialScheduleTestData.campWithFieldDay();
      Id eventId = SpecialScheduleTestData.colorWar(ids);
      String season = [
        SELECT Name
        FROM Season__c
        WHERE Id = :ids.get('Season')
        WITH SYSTEM_MODE
      ]
      .Name;
      String seen = AgentSpecials.revisionOf(SpecialPlans.read(eventId));
      Map<String, Object> file = new Map<String, Object>{
        'season' => season,
        'special' => 'Color War',
        'file_name' => 'color-war.csv',
        'blocks' => new List<Object>{
          new Map<String, Object>{
            'name' => '',
            'startTime' => '09:00',
            'endTime' => '09:45'
          },
          new Map<String, Object>{
            'name' => 'Relays',
            'startTime' => '09:50',
            'endTime' => '11:20'
          }
        },
        'columns' => new List<Object>{
          new Map<String, Object>{
            'name' => 'Blue',
            'cells' => new List<Object>{ 'Tug of war', 'Relay race' }
          },
          new Map<String, Object>{
            'name' => 'Gold',
            'cells' => new List<Object>{ 'Relay race', '' }
          }
        },
        'no_times' => new List<Object>(),
        'places' => 0,
        'page_count' => 1
      };
      Map<String, Object> wrong = file.clone();
      wrong.put('seen', '99');
      Map<String, Object> asRead = file.clone();
      asRead.put('seen', seen);
      Test.startTest();
      // API-1.104: one without seen is refused in plain words, never a platform error.
      List<Object> unseen = post(new AgentImportSpecialSchedule(), file);
      List<Object> stale = post(new AgentImportSpecialSchedule(), wrong);
      List<Object> imported = post(new AgentImportSpecialSchedule(), asRead);
      List<Object> again = post(new AgentImportSpecialSchedule(), asRead);
      Test.stopTest();
      Assert.areEqual(400, unseen[0], String.valueOf(unseen[1]));
      Assert.areEqual(
        'Nothing was imported. Send seen as read_special_schedule said it.',
        unseen[1]
      );
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(200, imported[0], String.valueOf(imported[1]));
      Assert.isTrue(
        ((String) imported[1])
          .startsWith('Imported color-war.csv: 3 cells placed.'),
        String.valueOf(imported[1])
      );
      Assert.areEqual(409, again[0], String.valueOf(again[1]));
    }
  }

  // SPECIAL-6.4: a plan Shoresh can't read is never replaced by an import, through the AI's door
  // as on the page (which hides Import then): refused in the page's words, the plan kept as it
  // is, and no activity the file names added.
  @IsTest
  static void anImportNeverReplacesAPlanThatCannotBeRead() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SpecialScheduleTestData.campWithFieldDay();
      Id eventId = SpecialScheduleTestData.colorWar(ids);
      PlanPart__c part = [
        SELECT Id
        FROM PlanPart__c
        WHERE SpecialEvent__c = :eventId
        WITH USER_MODE
        LIMIT 1
      ];
      part.Plan__c = 'not a grid';
      Database.update(part, AccessLevel.USER_MODE);
      String season = [
        SELECT Name
        FROM Season__c
        WHERE Id = :ids.get('Season')
        WITH SYSTEM_MODE
      ]
      .Name;
      Map<String, Object> file = new Map<String, Object>{
        'season' => season,
        'special' => 'Color War',
        'file_name' => 'color-war.csv',
        'seen' => AgentSpecials.revisionOf(SpecialPlans.read(eventId)),
        'blocks' => new List<Object>{
          new Map<String, Object>{
            'name' => '',
            'startTime' => '09:00',
            'endTime' => '09:45'
          }
        },
        'columns' => new List<Object>{
          new Map<String, Object>{
            'name' => 'Blue',
            'cells' => new List<Object>{ 'Sack race (made up)' }
          }
        },
        'no_times' => new List<Object>(),
        'places' => 0,
        'page_count' => 1
      };
      Test.startTest();
      List<Object> imported = post(new AgentImportSpecialSchedule(), file);
      Test.stopTest();
      Assert.areEqual(400, imported[0], String.valueOf(imported[1]));
      Assert.areEqual(
        'Nothing was imported. This schedule could not be read: it is not in the grid format.',
        imported[1]
      );
      Assert.areEqual(
        'not a grid',
        [SELECT Plan__c FROM PlanPart__c WHERE Id = :part.Id WITH USER_MODE]
        .Plan__c
      );
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM Activity__c
          WHERE Name = 'Sack race (made up)'
          WITH USER_MODE
        ]
      );
    }
  }

  // API-1.106, API-1.85: a file that would replace stations the person made asks first. Without
  // replace_edited it is the page's question; with it, nothing is done until the person's yes.
  @IsTest
  static void replacingWhatThePersonMadeIsDoneOnlyWithTheirYes() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SpecialScheduleTestData.campWithFieldDay();
      Id eventId = SpecialScheduleTestData.colorWar(ids);
      Integer revision = SpecialPlans.read(eventId).revision;
      Map<String, Object> file = new Map<String, Object>{
        'season' => [
          SELECT Name
          FROM Season__c
          WHERE Id = :ids.get('Season')
          WITH SYSTEM_MODE
        ]
        .Name,
        'special' => 'Color War',
        'seen' => String.valueOf(revision),
        'file_name' => 'color-war.csv',
        'blocks' => new List<Object>{
          new Map<String, Object>{
            'name' => '',
            'startTime' => '09:00',
            'endTime' => '09:45'
          },
          new Map<String, Object>{
            'name' => 'Relays',
            'startTime' => '09:50',
            'endTime' => '11:20'
          }
        },
        // Gold, a station the person added, is not in the file.
        'columns' => new List<Object>{
          new Map<String, Object>{
            'name' => 'Blue',
            'cells' => new List<Object>{ 'Tug of war', 'Relay race' }
          }
        }
      };
      List<Object> asked = post(new AgentImportSpecialSchedule(), file);
      Map<String, Object> replacing = file.clone();
      replacing.put('replace_edited', true);
      String confirm = AgentAskFirstTestCalls.confirmFor(
        new AgentImportSpecialSchedule(),
        replacing
      );
      String preview = (String) ((Map<String, Object>) JSON.deserializeUntyped(
          RestContext.response.responseBody.toString()
        ))
        .get('preview');
      Integer afterAsking = SpecialPlans.read(eventId).revision;
      Map<String, Object> yes = replacing.clone();
      yes.put(AgentAskFirst.FIELD, confirm);
      Test.startTest();
      List<Object> done = post(new AgentImportSpecialSchedule(), yes);
      Test.stopTest();
      Assert.areEqual(200, asked[0], String.valueOf(asked[1]));
      Assert.isTrue(
        ((String) asked[1])
          .startsWith('Nothing was imported yet. The page asks: Replace'),
        String.valueOf(asked[1])
      );
      Assert.isNotNull(confirm, 'replace_edited asks first');
      Assert.isTrue(preview.contains('Stations removed: Gold.'), preview);
      Assert.isTrue(preview.endsWith('This can\'t be undone.'), preview);
      Assert.areEqual(revision, afterAsking, 'nothing saved before the yes');
      Assert.areEqual(200, done[0], String.valueOf(done[1]));
      Assert.isTrue(
        ((String) done[1]).startsWith('Imported color-war.csv:'),
        String.valueOf(done[1])
      );
      Assert.isTrue(
        ((String) done[1]).contains('Stations removed by the file: Gold.'),
        String.valueOf(done[1])
      );
    }
  }
}
