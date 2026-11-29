/**
 * What goes out names each group's division, so two groups of one name are told apart (API-6.6):
 * added after every field the group schedule had. The activity schedule and the AI's week view
 * tell them apart too (DIV-1.4). Camp Willow's Summer 2026 (synthetic).
 */
@IsTest
private class OutgoingDivisionTest {
  // API-6.6: two groups called "Group A", one in Juniors and one in Seniors, go out told apart.
  @IsTest
  static void twoGroupsOfOneNameGoOutWithTheirDivisions() {
    IncomingTestData camp = new IncomingTestData();
    Date day = publishTwins(camp);
    RestRequest request = new RestRequest();
    request.httpMethod = 'GET';
    request.params.put('season', 'Summer 2026');
    request.params.put('week', 'Week 1');
    request.params.put('format', 'csv');
    String file;
    System.runAs(camp.sender('Read_Group_Schedules')) {
      RestContext.request = request;
      RestContext.response = new RestResponse();
      OutgoingDoors.byWeb(new OutgoingGroupSchedule());
      file = RestContext.response.responseBody.toString();
    }
    String at =
      'Week 1,' +
      String.valueOf(day) +
      ',Group A,Period 1,09:00,09:45,';
    Assert.isTrue(
      file.startsWith(
        'week,date,group,time_block,start_time,end_time,activity,division\n'
      ),
      file
    );
    Assert.isTrue(file.contains(at + 'Swim,Juniors\n'), file);
    Assert.isTrue(file.contains(at + 'Flagpole,Seniors\n'), file);
  }

  // DIV-1.4: an activity's groups name each of two groups of one name with its division.
  @IsTest
  static void anActivitysGroupsTellTwoGroupsOfOneNameApart() {
    IncomingTestData camp = new IncomingTestData();
    publishTwins(camp);
    RestRequest request = new RestRequest();
    request.httpMethod = 'GET';
    request.params.put('season', 'Summer 2026');
    request.params.put('week', 'Week 1');
    String body;
    System.runAs(camp.sender('Read_Activity_Schedules')) {
      RestContext.request = request;
      RestContext.response = new RestResponse();
      OutgoingDoors.byWeb(new OutgoingActivitySchedule());
      body = RestContext.response.responseBody.toString();
    }
    Assert.areEqual(200, RestContext.response.statusCode, body);
    List<Object> rows = (List<Object>) ((Map<String, Object>) JSON.deserializeUntyped(
        body
      ))
      .get('records');
    Map<String, String> groupsOf = new Map<String, String>();
    for (Object each : rows) {
      Map<String, Object> row = (Map<String, Object>) each;
      groupsOf.put((String) row.get('activity'), (String) row.get('groups'));
    }
    Assert.areEqual(
      'Group A (Juniors)',
      groupsOf.get('Swim'),
      String.valueOf(rows)
    );
    Assert.areEqual(
      'Group A (Seniors)',
      groupsOf.get('Flagpole'),
      String.valueOf(rows)
    );
  }

  // DIV-1.4: the AI's week view carries each group's division, as the screens read it; a group
  // in no division (DIV-1.1) has none.
  @IsTest
  static void theWeekViewCarriesEachGroupsDivision() {
    IncomingTestData camp = new IncomingTestData();
    publishTwins(camp);
    // A group in no division: held alone in a record of its own (DIV-1.1).
    Division__c none = new Division__c(
      Program__c = camp.ids.get('Main'),
      Name = 'Group L',
      NoDivision__c = true
    );
    Database.insert(none, AccessLevel.SYSTEM_MODE);
    Group__c loose = ShoreshTestData.groupIn(none.Id, 'Group L');
    Group__c seniorA = [
      SELECT Id
      FROM Group__c
      WHERE Division__r.Name = 'Seniors'
      WITH SYSTEM_MODE
      LIMIT 1
    ];
    Map<String, Object> answer;
    System.runAs(camp.sender('Shoresh_Scheduler')) {
      answer = AgentWeekView.answer('Summer 2026', 'Week 1');
    }
    Map<String, Object> divisions = (Map<String, Object>) answer.get(
      'groupDivisions'
    );
    Assert.areEqual(
      'Juniors',
      divisions.get(String.valueOf(camp.ids.get('Group A'))),
      String.valueOf(divisions)
    );
    Assert.areEqual(
      'Seniors',
      divisions.get(String.valueOf(seniorA.Id)),
      String.valueOf(divisions)
    );
    Assert.isFalse(
      divisions.containsKey(String.valueOf(loose.Id)),
      String.valueOf(divisions)
    );
  }

  /**
   * Week 1 published with two groups called "Group A": Juniors' (Swim) and Seniors' (Flagpole).
   * Answers the day published.
   */
  private static Date publishTwins(IncomingTestData camp) {
    Division__c seniors = ShoreshTestData.division(
      camp.ids.get('Main'),
      'Seniors'
    );
    Group__c seniorA = ShoreshTestData.groupIn(seniors.Id, 'Group A');
    Date day = [
      SELECT StartDate__c
      FROM Week__c
      WHERE Id = :camp.ids.get('Week 1')
      WITH SYSTEM_MODE
    ]
    .StartDate__c;
    ScheduleGrid grid = ShoreshTestData.grid(
      [
        SELECT Id, Name
        FROM TimeBlock__c
        WHERE Program__c = :camp.ids.get('Main')
        WITH SYSTEM_MODE
        ORDER BY SortOrder__c
      ],
      new List<Group__c>{
        new Group__c(Id = camp.ids.get('Group A'), Name = 'Group A'),
        seniorA
      },
      new Map<String, Id>{
        'Swim' => camp.ids.get('Main'),
        'Flagpole' => camp.ids.get('Juniors')
      }
    );
    Schedule__c schedule = new Schedule__c(
      Program__c = camp.ids.get('Main'),
      Week__c = camp.ids.get('Week 1'),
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
    return day;
  }
}
