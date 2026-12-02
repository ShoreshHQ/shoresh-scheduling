/**
 * Special days and events through an agent or the command line (docs/protocol/api.md API-1.73 to
 * API-1.75): read as the Special events screen lists them, put on and taken off a day by the
 * screen's own actions only while the day has what the AI read, and a special event over cells as
 * the week editor places it, keeping no version (API-1.148), and undone. On synthetic camps
 * (SpecialScheduleTestData, GeneratedTestData), records made inside the scheduler's runAs.
 */
@IsTest
private class AgentSpecialDaysTest {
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

  private static String seasonName(Id seasonId) {
    return [SELECT Name FROM Season__c WHERE Id = :seasonId WITH SYSTEM_MODE]
    .Name;
  }

  /** Tuesday of Week 1, as an agent that saw seen asks. */
  private static Map<String, Object> tuesday(
    String season,
    String specialDay,
    String seen
  ) {
    return new Map<String, Object>{
      'season' => season,
      'special_day' => specialDay,
      'week' => 'Week 1',
      'day' => 'tuesday',
      'seen' => seen
    };
  }

  /** The special days on Week 1's Tuesday now, by name. */
  private static List<String> onTuesday(Id weekId) {
    List<String> names = new List<String>();
    for (SpecialDate__c row : [
      SELECT SpecialDay__r.Name
      FROM SpecialDate__c
      WHERE Week__c = :weekId AND Day__c = 'Tuesday'
      WITH SYSTEM_MODE
    ]) {
      names.add(row.SpecialDay__r.Name);
    }
    return names;
  }

  // API-1.73
  @IsTest
  static void specialDaysAndEventsAreReadAsTheScreenListsThem() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SpecialScheduleTestData.campWithFieldDay();
      SpecialScheduleTestData.addDay(ids.get('Season'), 'Visiting Day');
      SpecialScheduleTestData.addEvent(ids.get('Season'), 'Color War');
      SpecialDates.place(ids.get('Field Day'), ids.get('Week 1'), 'Tuesday');
      String season = seasonName(ids.get('Season'));
      Test.startTest();
      List<Object> read = ask(
        new AgentReadSpecialDays(),
        'GET',
        new Map<String, Object>{ 'season' => season }
      );
      List<Object> unknown = ask(
        new AgentReadSpecialDays(),
        'GET',
        new Map<String, Object>{ 'season' => season, 'week' => 'Week 1' }
      );
      List<Object> noSeen = ask(
        new AgentSpecialDay(),
        'POST',
        tuesday(season, 'Field Day', '')
      );
      Test.stopTest();
      String said = String.valueOf(read[1]);
      Assert.areEqual(200, read[0], said);
      Assert.isTrue(
        said.contains(
          '"Field Day": on Week 1 · Tuesday; "Visiting Day": not on a day.'
        ),
        said
      );
      Assert.isTrue(
        said.contains('with place_special_event): "Color War": not placed.'),
        said
      );
      Assert.isTrue(said.endsWith('its seen is "none".'), said);
      Assert.areEqual(400, unknown[0], String.valueOf(unknown[1]));
      Assert.areEqual(400, noSeen[0], String.valueOf(noSeen[1]));
    }
  }

  /** One POST answered as Shoresh answers it, with no one saying yes: [status, sentence, confirm]. */
  private static List<Object> unanswered(Map<String, Object> body) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();
    AgentRequest.answer(new AgentSpecialDay());
    Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    return new List<Object>{
      RestContext.response.statusCode,
      answer.get('message'),
      answer.get('confirm')
    };
  }

  // API-1.74
  @IsTest
  static void specialDaysArePutOnAndTakenOffOnlyAsTheDayWasSeen() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SpecialScheduleTestData.campWithFieldDay();
      SpecialScheduleTestData.addDay(ids.get('Season'), 'Visiting Day');
      String season = seasonName(ids.get('Season'));
      Id week = ids.get('Week 1');
      Test.startTest();
      Integer queries = Limits.getQueries();
      List<Object> put = ask(
        new AgentSpecialDay(),
        'POST',
        tuesday(season, 'field day', 'none')
      );
      Integer used = Limits.getQueries() - queries;
      // Someone put Field Day there since the AI read "none".
      List<Object> stale = ask(
        new AgentSpecialDay(),
        'POST',
        tuesday(season, 'Visiting Day', 'none')
      );
      // Capitals count: the day has "Field Day".
      List<Object> wrongCase = ask(
        new AgentSpecialDay(AgentSpecialDay.TAKE_OFF),
        'POST',
        tuesday(season, 'Field Day', 'field day')
      );
      List<Object> takenOff = ask(
        new AgentSpecialDay(AgentSpecialDay.TAKE_OFF),
        'POST',
        tuesday(season, 'Field Day', 'Field Day')
      );
      // Not on that day: said, nothing changed, nothing to undo.
      List<Object> notThere = ask(
        new AgentSpecialDay(AgentSpecialDay.TAKE_OFF),
        'POST',
        tuesday(season, 'Visiting Day', 'none')
      );
      Test.stopTest();

      Assert.areEqual(200, put[0], String.valueOf(put[1]));
      Assert.areEqual(
        '"Field Day" is on Week 1 · Tuesday. take_special_day_off_day takes it off again; the day\'s own schedule was kept.',
        put[1]
      );
      Assert.isTrue(used < 30, 'A put used ' + used + ' queries');
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(
        'Someone else changed Week 1 · Tuesday since you read it: it has "Field Day" now. Nothing was changed. Read it again with read_special_days.',
        stale[1]
      );
      Assert.areEqual(409, wrongCase[0], String.valueOf(wrongCase[1]));
      Assert.areEqual(200, takenOff[0], String.valueOf(takenOff[1]));
      Assert.areEqual(
        'Week 1 · Tuesday has its regular schedule again. "Field Day" stays saved. put_special_day_on_day puts it back.',
        takenOff[1]
      );
      Assert.areEqual(
        '"Visiting Day" is not on Week 1 · Tuesday.',
        notThere[1]
      );
      Assert.areEqual(new List<String>(), onTuesday(week));
    }
  }

  // API-1.74, API-1.106: putting a special day where another is asks first, as the screen asks
  // ("Use this one instead?"), and is done only with the confirm of that question; the AI has no
  // field to give the yes itself (replace is gone).
  @IsTest
  static void replacingAnotherSpecialDayAsksThePersonFirst() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SpecialScheduleTestData.campWithFieldDay();
      SpecialScheduleTestData.addDay(ids.get('Season'), 'Visiting Day');
      SpecialDates.place(ids.get('Field Day'), ids.get('Week 1'), 'Tuesday');
      String season = seasonName(ids.get('Season'));
      Id week = ids.get('Week 1');
      Test.startTest();
      Integer before = Limits.getQueries();
      List<Object> asked = unanswered(
        tuesday(season, 'Visiting Day', 'Field Day')
      );
      Integer askedUsed = Limits.getQueries() - before;
      Map<String, Object> aisOwnYes = tuesday(
        season,
        'Visiting Day',
        'Field Day'
      );
      aisOwnYes.put('replace', true);
      List<Object> refused = unanswered(aisOwnYes);
      List<String> afterAsking = onTuesday(week);
      Map<String, Object> yes = tuesday(season, 'Visiting Day', 'Field Day');
      yes.put('confirm', asked[2]);
      before = Limits.getQueries();
      List<Object> replaced = unanswered(yes);
      Integer replacedUsed = Limits.getQueries() - before;
      Test.stopTest();

      Assert.areEqual(200, asked[0], String.valueOf(asked[1]));
      Assert.areEqual(
        'Nothing has been done yet. Week 1 · Tuesday already has the special day "Field Day". Use this one instead? "Field Day" stays saved.',
        asked[1]
      );
      Assert.isNotNull(asked[2], 'The question comes with its confirm');
      // One request each: the question alone, and the yes (its question read again, then the put).
      Assert.isTrue(
        askedUsed < 30,
        'The question used ' + askedUsed + ' queries'
      );
      Assert.isTrue(
        replacedUsed < 30,
        'The yes used ' + replacedUsed + ' queries'
      );
      Assert.areEqual(400, refused[0], String.valueOf(refused[1]));
      Assert.areEqual(
        'Shoresh doesn\'t know the field "replace". The fields are: day, season, seen, special_day, week.',
        refused[1]
      );
      Assert.areEqual(new List<String>{ 'Field Day' }, afterAsking);
      Assert.areEqual(200, replaced[0], String.valueOf(replaced[1]));
      Assert.areEqual(
        '"Visiting Day" is on Week 1 · Tuesday. "Field Day" stays saved: put_special_day_on_day with it puts it back on that day.',
        replaced[1]
      );
      Assert.areEqual(new List<String>{ 'Visiting Day' }, onTuesday(week));
    }
  }

  /** One POST to /v1/take_special_day_off_day itself; answers [status, sentence]. */
  private static List<Object> takeOff(Map<String, Object> body) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();
    AgentTakeOffSpecialDay.post();
    return new List<Object>{
      RestContext.response.statusCode,
      ((Map<String, Object>) JSON.deserializeUntyped(
          RestContext.response.responseBody.toString()
        ))
        .get('message')
    };
  }

  // API-1.74: the take off web address itself. Field Day is on Tuesday; a take off with replace,
  // or from a read that is out of date, changes nothing; one as the day was read takes it off and
  // keeps it saved.
  @IsTest
  static void takeSpecialDayOffDayIsItsOwnWebAddress() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SpecialScheduleTestData.campWithFieldDay();
      SpecialDates.place(ids.get('Field Day'), ids.get('Week 1'), 'Tuesday');
      String season = seasonName(ids.get('Season'));
      Id week = ids.get('Week 1');
      Map<String, Object> withReplace = tuesday(
        season,
        'Field Day',
        'Field Day'
      );
      withReplace.put('replace', true);
      Test.startTest();
      List<Object> replace = takeOff(withReplace);
      List<String> afterReplace = onTuesday(week);
      List<Object> stale = takeOff(tuesday(season, 'Field Day', 'none'));
      List<String> afterStale = onTuesday(week);
      List<Object> takenOff = takeOff(
        tuesday(season, 'Field Day', 'Field Day')
      );
      Test.stopTest();
      Assert.areEqual(400, replace[0], String.valueOf(replace[1]));
      Assert.areEqual(
        'Shoresh doesn\'t know the field "replace". The fields are: day, season, seen, special_day, week.',
        replace[1]
      );
      Assert.areEqual(new List<String>{ 'Field Day' }, afterReplace);
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(
        'Someone else changed Week 1 · Tuesday since you read it: it has "Field Day" now. Nothing was changed. Read it again with read_special_days.',
        stale[1]
      );
      Assert.areEqual(new List<String>{ 'Field Day' }, afterStale);
      Assert.areEqual(200, takenOff[0], String.valueOf(takenOff[1]));
      Assert.areEqual(
        'Week 1 · Tuesday has its regular schedule again. "Field Day" stays saved. put_special_day_on_day puts it back.',
        takenOff[1]
      );
      Assert.areEqual(new List<String>(), onTuesday(week));
      Assert.areEqual(
        1,
        [
          SELECT COUNT()
          FROM SpecialDay__c
          WHERE Id = :ids.get('Field Day')
          WITH SYSTEM_MODE
        ],
        'The special day stays saved'
      );
    }
  }

  // API-1.75
  @IsTest
  static void anEventOverCellsIsTheScreensHandEditKeepsNoVersionAndIsUndone() {
    System.runAs(ShoreshTestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      Id event = SpecialScheduleTestData.addEvent(
        GeneratedTestData.ids.get('Season'),
        'Color War'
      );
      String change = 'Placed Color War · Group A · Monday · Lunch';
      Map<String, Object> body = new Map<String, Object>{
        'season' => seasonName(GeneratedTestData.ids.get('Season')),
        'week' => 'Week 1',
        'program' => 'Main',
        'change' => change,
        'said' => '',
        'runs' => new List<Object>{
          new Map<String, Object>{
            'day' => '2026-06-29',
            'groupId' => GeneratedTestData.ids.get('Group A'),
            'firstBlockId' => GeneratedTestData.ids.get('Lunch'),
            'blockIds' => new List<Object>{
              GeneratedTestData.ids.get('Lunch')
            },
            'before' => new List<Object>{ '' },
            'after' => new List<Object>{ 'S:' + event },
            'locksBefore' => new List<Object>{ '' }
          }
        },
        'revision' => GeneratedTestData.weekNow()
      };
      Test.startTest();
      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'POST';
      RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
      RestContext.response = new RestResponse();
      AgentPlaceSpecialEvent.post();
      Integer status = RestContext.response.statusCode;
      String said = RestContext.response.responseBody.toString();
      List<String> placed = GeneratedTestData.slots(
        draftId,
        GeneratedTestData.at(0, 0)
      );
      Integer kept = GeneratedTestData.versions();
      // What the connector holds for its Undo: the runs back, from what this answer left.
      Map<String, Object> held = AgentUndoTestCalls.editHeld(
        AgentUndoTestCalls.undoIn(RestContext.response),
        (List<Object>) body.get('runs')
      );
      List<Object> undone = ask(
        new AgentUndo(),
        'POST',
        new Map<String, Object>{
          'season' => body.get('season'),
          'week' => 'Week 1',
          'program' => 'Main',
          'held' => AgentUndoTestCalls.held(held)
        }
      );
      Test.stopTest();
      Assert.areEqual(200, status, said);
      Assert.isTrue(said.contains(change + '.'), said);
      Assert.areEqual('S:' + event, placed[GeneratedTestData.LUNCH]);
      Assert.areEqual(0, kept);
      Assert.areEqual(200, undone[0], String.valueOf(undone[1]));
      Assert.areEqual(
        '',
        GeneratedTestData.slots(draftId, GeneratedTestData.at(0, 0))[
          GeneratedTestData.LUNCH
        ]
      );
    }
  }
}
