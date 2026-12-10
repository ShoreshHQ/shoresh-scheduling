/**
 * The shared same-name examples (staticresources/SameNameExamples.json), which the connector must
 * also pass (connect/__tests__/scheduleViewsNamed.test.js): for a published week with two groups
 * of one name, Shoresh sends exactly the group and activity schedules written there, JSON and
 * CSV, and its week view draws the week as written there. The connector names each row's groups
 * from those (DIV-1.4), so a change to their shape here fails this test, never quietly leaves the
 * AI's twins unnamed. Camp Willow's Summer 2026 (synthetic). The week view is checked only on the
 * fields scheduleViewsNamed.js reads (block names and times, item kind and name, group name, row,
 * division, problem): a week-view field it starts reading must be added to these checks. A special
 * day (OutgoingSpecialDay's rows) is not in the examples yet.
 */
@IsTest
private class SameNameExamplesTest {
  private static Map<String, Object> examples() {
    String ours = PackageSchema.namespace();
    StaticResource read = [
      SELECT Body
      FROM StaticResource
      WHERE Name = 'SameNameExamples' AND NamespacePrefix = :ours
      LIMIT 1
    ];
    return (Map<String, Object>) JSON.deserializeUntyped(read.Body.toString());
  }

  // DIV-1.4, API-6.6
  @IsTest
  static void theGroupScheduleGoesOutAsTheExamplesSay() {
    Map<String, Object> example = (Map<String, Object>) examples()
      .get('group_schedule');
    List<String> answers = sentFor(
      new OutgoingGroupSchedule(),
      'Read_Group_Schedules'
    );
    Assert.areEqual((String) example.get('csv'), answers[1]);
    sameAnswer((Map<String, Object>) example.get('json'), answers[0]);
  }

  // DIV-1.4
  @IsTest
  static void theActivityScheduleGoesOutAsTheExamplesSay() {
    Map<String, Object> example = (Map<String, Object>) examples()
      .get('activity_schedule');
    List<String> answers = sentFor(
      new OutgoingActivitySchedule(),
      'Read_Activity_Schedules'
    );
    Assert.areEqual((String) example.get('csv'), answers[1]);
    sameAnswer((Map<String, Object>) example.get('json'), answers[0]);
  }

  // DIV-1.4: the week view the connector names the rows on draws the published day as written.
  @IsTest
  static void theWeekViewDrawsThePublishedDayAsTheExamplesSay() {
    Map<String, Object> all = examples();
    Map<String, Object> published = (Map<String, Object>) all.get('published');
    IncomingTestData camp = new IncomingTestData();
    publish(camp, published);
    User scheduler = camp.sender('Scheduler');
    Map<String, Object> answer;
    System.runAs(scheduler) {
      answer = (Map<String, Object>) JSON.deserializeUntyped(
        JSON.serialize(
          AgentWeekView.answer('Summer 2026', (String) published.get('week'))
        )
      );
    }
    List<Object> programs = (List<Object>) answer.get('programs');
    Assert.areEqual(1, programs.size(), String.valueOf(programs));
    Map<String, Object> program = (Map<String, Object>) programs[0];
    Assert.areEqual(published.get('program'), program.get('program'));
    List<Object> days = (List<Object>) ((Map<String, Object>) program.get(
        'view'
      ))
      .get('days');
    Map<String, Object> day;
    for (Object each : days) {
      if (
        ((Map<String, Object>) each).get('dateValue') == published.get('date')
      ) {
        day = (Map<String, Object>) each;
      }
    }
    Assert.isNotNull(day, String.valueOf(days));
    Assert.isNull(day.get('problem'));

    drawsTheBlocks(day, (List<Object>) published.get('blocks'));
    drawsTheItems(day, (List<Object>) published.get('items'));
    drawsTheGroups(
      day,
      (Map<String, Object>) answer.get('groupDivisions'),
      (List<Object>) published.get('groups')
    );
  }

  private static void drawsTheBlocks(
    Map<String, Object> day,
    List<Object> want
  ) {
    List<Object> blocks = (List<Object>) day.get('blocks');
    Assert.areEqual(want.size(), blocks.size());
    for (Integer b = 0; b < blocks.size(); b++) {
      Map<String, Object> got = (Map<String, Object>) blocks[b];
      Map<String, Object> block = (Map<String, Object>) want[b];
      Assert.areEqual(block.get('name'), got.get('name'));
      Assert.areEqual(block.get('start'), got.get('startTime'));
      Assert.areEqual(block.get('end'), got.get('endTime'));
    }
  }

  private static void drawsTheItems(
    Map<String, Object> day,
    List<Object> want
  ) {
    List<Object> items = (List<Object>) day.get('items');
    Assert.areEqual(want.size(), items.size());
    for (Integer i = 0; i < items.size(); i++) {
      Map<String, Object> got = (Map<String, Object>) items[i];
      Map<String, Object> item = (Map<String, Object>) want[i];
      Assert.areEqual(item.get('kind'), got.get('kind'));
      Assert.areEqual(item.get('name'), got.get('name'));
    }
  }

  /** Each group by name, with its division (groupDivisions, by its id) and its row of cells. */
  private static void drawsTheGroups(
    Map<String, Object> day,
    Map<String, Object> divisions,
    List<Object> want
  ) {
    List<Object> groups = (List<Object>) day.get('groups');
    List<Object> rows = (List<Object>) day.get('rows');
    Assert.areEqual(want.size(), groups.size());
    Assert.areEqual(want.size(), rows.size());
    for (Integer g = 0; g < groups.size(); g++) {
      Map<String, Object> got = (Map<String, Object>) groups[g];
      Map<String, Object> grp = (Map<String, Object>) want[g];
      Assert.areEqual(grp.get('name'), got.get('name'));
      Assert.areEqual(grp.get('row'), rows[g]);
      Assert.areEqual(
        grp.get('division'),
        divisions.get((String) got.get('id')),
        String.valueOf(divisions)
      );
    }
  }

  /**
   * The capability's answer for the examples' published week, as JSON then as CSV, as a sender
   * holding only its permission set.
   */
  private static List<String> sentFor(
    OutgoingDoors.Capability capability,
    String permissionSet
  ) {
    Map<String, Object> published = (Map<String, Object>) examples()
      .get('published');
    IncomingTestData camp = new IncomingTestData();
    publish(camp, published);
    User sender = camp.sender(permissionSet);
    String week = (String) published.get('week');
    List<String> answers = new List<String>();
    System.runAs(sender) {
      answers.add(answerOf(capability, week, false));
      answers.add(answerOf(capability, week, true));
    }
    return answers;
  }

  /** The JSON answer: the same season, week and records as the example's. */
  private static void sameAnswer(Map<String, Object> want, String asJson) {
    Map<String, Object> got = (Map<String, Object>) JSON.deserializeUntyped(
      asJson
    );
    Assert.areEqual(want.keySet(), got.keySet(), asJson);
    Assert.areEqual(want.get('season'), got.get('season'));
    Assert.areEqual(want.get('week'), got.get('week'));
    sameRecords(
      (List<Object>) want.get('records'),
      (List<Object>) got.get('records'),
      asJson
    );
  }

  /** The same records in the same order, each with the same fields and values. */
  private static void sameRecords(
    List<Object> want,
    List<Object> got,
    String sent
  ) {
    Assert.areEqual(want.size(), got.size(), sent);
    for (Integer r = 0; r < got.size(); r++) {
      Map<String, Object> gotRow = (Map<String, Object>) got[r];
      Map<String, Object> wantRow = (Map<String, Object>) want[r];
      Assert.areEqual(wantRow.keySet(), gotRow.keySet(), sent);
      for (String field : wantRow.keySet()) {
        Assert.areEqual(wantRow.get(field), gotRow.get(field), field);
      }
    }
  }

  /** What the door answers for the week, as the connector asks it. */
  private static String answerOf(
    OutgoingDoors.Capability capability,
    String week,
    Boolean asCsv
  ) {
    RestRequest request = new RestRequest();
    request.httpMethod = 'GET';
    request.params.put('season', 'Summer 2026');
    request.params.put('week', week);
    if (asCsv) {
      request.params.put('format', 'csv');
    }
    RestContext.request = request;
    RestContext.response = new RestResponse();
    OutgoingDoors.byWeb(capability);
    Assert.areEqual(
      200,
      RestContext.response.statusCode,
      RestContext.response.responseBody.toString()
    );
    return RestContext.response.responseBody.toString();
  }

  /**
   * The examples' published day, as the program's published schedule of the week: its time
   * blocks, its activities, and each group, made in its division when the camp hasn't one of that
   * name there yet.
   */
  private static void publish(
    IncomingTestData camp,
    Map<String, Object> published
  ) {
    Id programId = camp.ids.get((String) published.get('program'));
    Id weekId = camp.ids.get((String) published.get('week'));
    Date day = Date.valueOf((String) published.get('date'));
    Assert.areEqual(
      day,
      [SELECT StartDate__c FROM Week__c WHERE Id = :weekId WITH SYSTEM_MODE]
      .StartDate__c,
      'The examples\' day is the first of their week.'
    );
    ScheduleGrid grid = gridOf(camp, published);
    placeGroups(grid, programId, (List<Object>) published.get('groups'));
    Schedule__c schedule = new Schedule__c(
      Program__c = programId,
      Week__c = weekId,
      Name = 'Published',
      Status__c = 'Published',
      Origin__c = 'Manual'
    );
    PublishedGuard.allow();
    Database.insert(schedule, AccessLevel.SYSTEM_MODE);
    Database.insert(
      new ScheduleDay__c(
        Schedule__c = schedule.Id,
        Date__c = day,
        Part__c = 1,
        Revision__c = 1,
        GridFormatVersion__c = ScheduleGrid.FORMAT_VERSION,
        Grid__c = grid.toText()
      ),
      AccessLevel.SYSTEM_MODE
    );
    PublishedGuard.done();
  }

  /** The day's time blocks and what is placed, each activity made in the season. */
  private static ScheduleGrid gridOf(
    IncomingTestData camp,
    Map<String, Object> published
  ) {
    ScheduleGrid grid = new ScheduleGrid();
    for (Object each : (List<Object>) published.get('blocks')) {
      Map<String, Object> block = (Map<String, Object>) each;
      String name = (String) block.get('name');
      grid.blocks.add(
        new ScheduleGrid.Block(camp.ids.get(name), name)
          .at((String) block.get('start'), (String) block.get('end'))
      );
    }
    List<Map<String, Object>> placed = new List<Map<String, Object>>();
    List<Activity__c> activities = new List<Activity__c>();
    for (Object each : (List<Object>) published.get('items')) {
      Map<String, Object> item = (Map<String, Object>) each;
      placed.add(item);
      activities.add(
        TestData.activity(camp.season.Id, (String) item.get('name'), null)
      );
    }
    Database.insert(activities, AccessLevel.SYSTEM_MODE);
    for (Integer i = 0; i < placed.size(); i++) {
      grid.items.add(
        new ScheduleGrid.Item(
          (String) placed[i].get('kind'),
          activities[i].Id,
          activities[i].Name
        )
      );
    }
    return grid;
  }

  /**
   * Each group with its row of cells, made in its division (made too) when the program hasn't
   * one of that name there yet.
   */
  private static void placeGroups(
    ScheduleGrid grid,
    Id programId,
    List<Object> placed
  ) {
    Map<String, Id> divisions = new Map<String, Id>();
    Map<String, Id> groups = new Map<String, Id>();
    for (Group__c grp : [
      SELECT Id, Name, Division__c, Division__r.Name
      FROM Group__c
      WHERE Division__r.Program__c = :programId
      WITH SYSTEM_MODE
    ]) {
      divisions.put(grp.Division__r.Name, grp.Division__c);
      groups.put(grp.Division__r.Name + '|' + grp.Name, grp.Id);
    }
    for (Object each : placed) {
      Map<String, Object> grp = (Map<String, Object>) each;
      String name = (String) grp.get('name');
      String division = (String) grp.get('division');
      if (!divisions.containsKey(division)) {
        divisions.put(division, TestData.division(programId, division).Id);
      }
      String key = division + '|' + name;
      if (!groups.containsKey(key)) {
        groups.put(key, TestData.groupIn(divisions.get(division), name).Id);
      }
      grid.groups.add(new ScheduleGrid.GroupRef(groups.get(key), name));
      grid.rows.add(((String) grp.get('row')).split(',', -1));
    }
  }
}
