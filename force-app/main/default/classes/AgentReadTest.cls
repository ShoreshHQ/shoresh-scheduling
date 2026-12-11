/**
 * Reading Shoresh from an AI chat in plain words (docs/protocol/api.md API-1.24 to API-1.26): the
 * season the screens open on, names that exist when one asked for doesn't, the seasons listed, and
 * the week as the Schedules screen shows it. Camp Willow's Summer 2026 (synthetic).
 */
@IsTest
private class AgentReadTest {
  /** Week 1's first day, with Group A at Swim (two blocks) and Group B at Flagpole then Chugim. */
  private static Date firstDay(IncomingTestData camp) {
    Week__c week = [
      SELECT StartDate__c
      FROM Week__c
      WHERE Id = :camp.ids.get('Week 1')
      WITH SYSTEM_MODE
    ];
    return week.StartDate__c;
  }

  private static ScheduleGrid grid(IncomingTestData camp) {
    return TestData.grid(
      [
        SELECT Id, Name
        FROM TimeBlock__c
        WHERE Program__c = :camp.ids.get('Main')
        WITH SYSTEM_MODE
        ORDER BY SortOrder__c
      ],
      [
        SELECT Id, Name
        FROM Group__c
        WHERE Division__c = :camp.ids.get('Juniors')
        WITH SYSTEM_MODE
        ORDER BY Name
      ],
      // Made-up records for the items: what goes out is the names Publish kept.
      new Map<String, Id>{
        'Swim' => camp.ids.get('Main'),
        'Flagpole' => camp.ids.get('Juniors')
      }
    );
  }

  /** A schedule of Week 1 with this one day, Published or a draft, written as Publish would. */
  private static Schedule__c schedule(
    IncomingTestData camp,
    String status,
    ScheduleGrid day
  ) {
    Schedule__c schedule = new Schedule__c(
      Program__c = camp.ids.get('Main'),
      Week__c = camp.ids.get('Week 1'),
      Name = status,
      Status__c = status,
      Origin__c = 'Manual'
    );
    PublishedGuard.allow();
    Database.insert(schedule, AccessLevel.SYSTEM_MODE);
    Database.insert(
      new ScheduleDay__c(
        Schedule__c = schedule.Id,
        Date__c = firstDay(camp),
        Part__c = 1,
        Revision__c = 1,
        GridFormatVersion__c = ScheduleGrid.FORMAT_VERSION,
        Grid__c = day.toText()
      ),
      AccessLevel.SYSTEM_MODE
    );
    PublishedGuard.done();
    return schedule;
  }

  /** The web address's answer: status, then the body (JSON parsed, CSV as text). */
  private static Map<String, Object> get(
    OutgoingDoors.Capability capability,
    Map<String, String> params
  ) {
    RestRequest request = new RestRequest();
    request.requestURI = '/services/apexrest/v1/' + capability.name();
    request.httpMethod = 'GET';
    request.params.putAll(params);
    RestContext.request = request;
    RestContext.response = new RestResponse();
    OutgoingDoors.byWeb(capability);
    String body = RestContext.response.responseBody.toString();
    Map<String, Object> answer = body.startsWith('{')
      ? (Map<String, Object>) JSON.deserializeUntyped(body)
      : new Map<String, Object>{ 'csv' => body };
    answer.put('status', RestContext.response.statusCode);
    return answer;
  }

  // API-1.24: with no season named, a read is of the season Shoresh's screens open on (the first
  // camp by name, its season starting latest); when that isn't one season it names the seasons
  // instead of guessing.
  @IsTest
  static void noSeasonNamedReadsTheSeasonTheScreensOpenOn() {
    IncomingTestData camp = new IncomingTestData();
    schedule(camp, 'Published', grid(camp));
    // A scheduler sees every season through the permission set, nothing shared by hand.
    User scheduler = TestData.userWith('Scheduler');
    System.runAs(scheduler) {
      Season__c older = TestData.season(camp.season.Camp__c, 'Summer 2025');
      older.StartDate__c = Date.newInstance(2025, 6, 30);
      Database.update(older, AccessLevel.SYSTEM_MODE);
      Map<String, Object> answer = get(
        new OutgoingGroupSchedule(),
        new Map<String, String>{ 'week' => 'Week 1' }
      );
      Assert.areEqual(200, answer.get('status'), String.valueOf(answer));
      Assert.areEqual('Summer 2026', answer.get('season'));
      Assert.areEqual('Summer 2026', AgentSeasons.answer().get('opens_on'));

      // Camp Aspen comes first by name, as on the screens: its one season.
      Id aspen = TestData.camp('Camp Aspen').Id;
      TestData.season(aspen, 'Aspen 2026');
      Assert.areEqual('Aspen 2026', AgentSeasons.answer().get('opens_on'));
      // Two of its seasons starting the same day: not one season, so it asks.
      TestData.season(aspen, 'Aspen day camp 2026');
      answer = get(
        new OutgoingGroupSchedule(),
        new Map<String, String>{ 'week' => 'Week 1' }
      );
      Assert.areEqual(400, answer.get('status'));
      Assert.areEqual(
        'Say which season (season). Seasons you can see: Aspen 2026 (Camp Aspen), Aspen day camp 2026 (Camp Aspen), Summer 2026 (Camp Willow), Summer 2025 (Camp Willow).',
        answer.get('message')
      );
      Assert.isNull(AgentSeasons.answer().get('opens_on'));
    }
  }

  // API-1.108: a season copied for next summer doesn't become where unnamed requests go. With two
  // seasons not ended yet, a request naming none is refused with the seasons; every answer says
  // which season it used.
  @IsTest
  static void twoSeasonsNotEndedYetAreAskedAboutAndTheSeasonUsedIsSaid() {
    IncomingTestData camp = new IncomingTestData();
    schedule(camp, 'Published', grid(camp));
    // A scheduler sees every season through the permission set, nothing shared by hand.
    User scheduler = TestData.userWith('Scheduler');
    System.runAs(scheduler) {
      Map<String, Object> named = get(
        new OutgoingGroupSchedule(),
        new Map<String, String>{ 'week' => 'Week 1' }
      );
      camp.season.StartDate__c = Date.today().addDays(-3);
      camp.season.EndDate__c = Date.today().addDays(30);
      Database.update(camp.season, AccessLevel.SYSTEM_MODE);
      Season__c copy = TestData.season(camp.season.Camp__c, 'Summer 2027');
      copy.StartDate__c = Date.today().addDays(365);
      copy.EndDate__c = Date.today().addDays(400);
      Database.update(copy, AccessLevel.SYSTEM_MODE);
      Map<String, Object> unnamed = get(
        new OutgoingGroupSchedule(),
        new Map<String, String>{ 'week' => 'Week 1' }
      );
      Assert.areEqual(200, named.get('status'), String.valueOf(named));
      Assert.areEqual('Summer 2026', named.get('season'));
      Assert.areEqual(400, unnamed.get('status'), String.valueOf(unnamed));
      Assert.areEqual(
        'Say which season (season): more than one hasn\'t ended yet, so Shoresh doesn\'t pick one. Seasons you can see: Summer 2027, Summer 2026.',
        unnamed.get('message')
      );
      Assert.isNull(AgentSeasons.answer().get('opens_on'));
    }
  }

  // API-1.108: a refusal made before the season is looked up still says the season asked for.
  @IsTest
  static void aRefusalBeforeTheSeasonIsFoundStillSaysIt() {
    new IncomingTestData();
    // A scheduler sees every season through the permission set, nothing shared by hand.
    User scheduler = TestData.userWith('Scheduler');
    System.runAs(scheduler) {
      RestRequest request = new RestRequest();
      request.requestURI = '/services/apexrest/v1/update_to_match_setup';
      request.httpMethod = 'POST';
      request.requestBody = Blob.valueOf(
        JSON.serialize(
          new Map<String, Object>{
            'season' => 'Summer 2026',
            'week' => 'Week 1',
            'changes' => new List<Object>()
          }
        )
      );
      RestContext.request = request;
      RestContext.response = new RestResponse();
      AgentUpdateToMatch.post();
      Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
        RestContext.response.responseBody.toString()
      );
      Assert.areNotEqual(200, RestContext.response.statusCode);
      Assert.areEqual(
        'Summer 2026',
        answer.get('season'),
        String.valueOf(answer)
      );
    }
  }

  // API-1.108: a read's refusal says the season it used too (here a season with no electives).
  @IsTest
  static void aReadsRefusalSaysTheSeasonItUsed() {
    new IncomingTestData();
    // A scheduler sees every season through the permission set, nothing shared by hand.
    User scheduler = TestData.userWith('Scheduler');
    System.runAs(scheduler) {
      RestRequest request = new RestRequest();
      request.requestURI = '/services/apexrest/v1/elective_seats_now';
      request.httpMethod = 'GET';
      request.params.putAll(
        new Map<String, String>{ 'season' => 'Summer 2026', 'week' => 'Week 1' }
      );
      RestContext.request = request;
      RestContext.response = new RestResponse();
      AgentElectiveSeatsNow.get();
      Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
        RestContext.response.responseBody.toString()
      );
      Assert.areEqual(
        400,
        RestContext.response.statusCode,
        String.valueOf(answer)
      );
      Assert.areEqual('Summer 2026', answer.get('season'));
    }
  }

  // API-1.25: a season or week name that isn't there comes back with the names that are.
  @IsTest
  static void anUnknownNameComesBackWithTheNamesThatExist() {
    IncomingTestData camp = new IncomingTestData();
    schedule(camp, 'Published', grid(camp));
    Map<String, Object> noWeek = get(
      new OutgoingGroupSchedule(),
      new Map<String, String>{ 'season' => 'Summer 2026', 'week' => 'Week 9' }
    );
    Assert.areEqual(
      'There is no week called "Week 9" in Summer 2026. Its weeks: Week 1, Week 2, Week 3, Week 4, Week 5, Week 6.',
      noWeek.get('message')
    );
    // API-1.105: a key or Flow is "this connection"; a person's AI is "you".
    Map<String, String> noSuchSeason = new Map<String, String>{
      'season' => 'Summer 2027',
      'week' => 'Week 1'
    };
    Map<String, Object> noSeason;
    System.runAs(camp.sender('Read_Group_Schedules')) {
      noSeason = get(new OutgoingGroupSchedule(), noSuchSeason);
    }
    Assert.areEqual(
      'There is no season called "Summer 2027" that this connection can see. Seasons this connection can see: Summer 2026.',
      noSeason.get('message')
    );
    System.runAs(camp.sender('Scheduler')) {
      noSeason = get(new OutgoingGroupSchedule(), noSuchSeason);
    }
    Assert.areEqual(
      'There is no season called "Summer 2027" that you can see. Seasons you can see: Summer 2026.',
      noSeason.get('message')
    );
    // A week not published in the season asked for names the seasons where it is.
    Season__c older = TestData.season(camp.season.Camp__c, 'Summer 2025');
    TestData.weeks(older.Id, 1);
    Map<String, Object> notThere = get(
      new OutgoingGroupSchedule(),
      new Map<String, String>{ 'season' => 'Summer 2025', 'week' => 'Week 1' }
    );
    Assert.areEqual(
      'Nothing in Week 1 of Summer 2025 is published yet. Week 1 is published in: Summer 2026. Schedules go out once a week is published.',
      notThere.get('message')
    );
    // Never another camp's season, nor an archived one of this camp (AI test 2026-11-17 item 37).
    publishedWeekOne(
      TestData.season(TestData.camp('Camp Birch').Id, 'Birch Summer 2026').Id
    );
    Season__c archived = TestData.season(camp.season.Camp__c, 'Summer 2024');
    publishedWeekOne(archived.Id);
    archived.Archived__c = true;
    Database.update(archived, AccessLevel.SYSTEM_MODE);
    notThere = get(
      new OutgoingGroupSchedule(),
      new Map<String, String>{ 'season' => 'Summer 2025', 'week' => 'Week 1' }
    );
    Assert.areEqual(
      'Nothing in Week 1 of Summer 2025 is published yet. Week 1 is published in: Summer 2026. Schedules go out once a week is published.',
      notThere.get('message')
    );
  }

  // API-1.175, WEEK-1.8: a season's name is its camp's own, capitals aside. One two camps share
  // (Birch's in other capitals) is asked about naming each with its camp, never one picked by its
  // capitals nor another camp's in place of the one meant; said with its camp, as the question
  // writes it, it is found, capitals and all aside.
  @IsTest
  static void aSeasonNameTwoCampsShareIsAskedAboutThenFoundWithItsCamp() {
    IncomingTestData camp = new IncomingTestData();
    schedule(camp, 'Published', grid(camp));
    publishedWeekOne(
      TestData.season(TestData.camp('Camp Birch').Id, 'summer 2026').Id
    );
    Map<String, Object> both;
    Map<String, Object> willow;
    Map<String, Object> birch;
    System.runAs(camp.sender('Scheduler')) {
      both = get(
        new OutgoingGroupSchedule(),
        new Map<String, String>{ 'season' => 'Summer 2026', 'week' => 'Week 1' }
      );
      willow = get(
        new OutgoingGroupSchedule(),
        new Map<String, String>{
          'season' => 'Summer 2026 (Camp Willow)',
          'week' => 'Week 1'
        }
      );
      birch = get(
        new OutgoingGroupSchedule(),
        new Map<String, String>{
          'season' => 'summer 2026 (camp birch)',
          'week' => 'Week 1'
        }
      );
    }
    Assert.areEqual(400, both.get('status'), String.valueOf(both));
    Assert.areEqual(
      '"Summer 2026 (Camp Willow)" and "summer 2026 (Camp Birch)" are both seasons with that name, so Shoresh can\'t tell which you mean. Say which, as written here.',
      both.get('message')
    );
    Assert.areEqual(200, willow.get('status'), String.valueOf(willow));
    Assert.areEqual(200, birch.get('status'), String.valueOf(birch));
    Assert.areNotEqual(
      String.valueOf(willow),
      String.valueOf(birch),
      'Each camp\'s own Week 1'
    );
  }

  // API-1.175, WEEK-1.8: in one camp a season's name in other capitals is that season.
  @IsTest
  static void aSeasonsNameInOtherCapitalsIsThatSeason() {
    IncomingTestData camp = new IncomingTestData();
    schedule(camp, 'Published', grid(camp));
    Map<String, Object> read;
    System.runAs(camp.sender('Scheduler')) {
      read = get(
        new OutgoingGroupSchedule(),
        new Map<String, String>{ 'season' => 'SUMMER 2026', 'week' => 'Week 1' }
      );
    }
    Assert.areEqual(200, read.get('status'), String.valueOf(read));
  }

  // API-1.175, CORE-1.0: two look-alike seasons of one camp are asked about by name, in the camp's
  // own word for season (review of #645).
  @IsTest
  static void twoLookAlikeSeasonsOfOneCampAreAskedInTheCampsWord() {
    IncomingTestData camp = new IncomingTestData();
    TestData.season(camp.season.Camp__c, 'Summer-2026');
    Database.insert(
      new CampLabel__c(
        Camp__c = camp.season.Camp__c,
        ModelTerm__c = 'Season',
        Singular__c = 'Session',
        Plural__c = 'Sessions'
      ),
      AccessLevel.SYSTEM_MODE
    );
    Map<String, Object> asked;
    System.runAs(camp.sender('Scheduler')) {
      asked = get(
        new OutgoingGroupSchedule(),
        new Map<String, String>{ 'season' => 'SUMMER_2026', 'week' => 'Week 1' }
      );
    }
    Assert.areEqual(400, asked.get('status'), String.valueOf(asked));
    Assert.areEqual(
      '"Summer 2026" and "Summer-2026" are both Sessions with that name, so Shoresh can\'t tell which you mean. Say which, as written here.',
      asked.get('message')
    );
  }

  /** A season's Week 1, published in a program of its own. */
  private static void publishedWeekOne(Id seasonId) {
    Program__c program = TestData.program(seasonId, 'Main');
    Week__c week = TestData.weeks(seasonId, 1)[0];
    PublishedGuard.allow();
    Database.insert(
      new Schedule__c(
        Program__c = program.Id,
        Week__c = week.Id,
        Name = 'Published',
        Status__c = 'Published',
        Origin__c = 'Manual'
      ),
      AccessLevel.SYSTEM_MODE
    );
    PublishedGuard.done();
  }

  // API-1.24: the seasons the person can see, each with its weeks and programs.
  @IsTest
  static void listSeasonsGivesEachSeasonWithItsWeeks() {
    IncomingTestData camp = new IncomingTestData();
    Map<String, Object> answer;
    System.runAs(camp.sender('Scheduler')) {
      answer = AgentSeasons.answer();
    }
    Map<String, Object> season = (Map<String, Object>) ((List<Object>) answer.get(
      'seasons'
    ))[0];
    Assert.areEqual('Summer 2026', season.get('season'));
    Assert.areEqual('Camp Willow', season.get('camp'));
    Assert.areEqual(6, ((List<Object>) season.get('weeks')).size());
    Assert.areEqual('Week 1', ((List<Object>) season.get('weeks'))[0]);
    Assert.areEqual(new List<Object>{ 'Main' }, season.get('programs'));
    Assert.areEqual('Summer 2026', answer.get('opens_on'));
  }

  // The list is read as the person: a scheduler whose admin hid the season's "In a short week"
  // choice is refused, never told it.
  @IsTest
  static void listSeasonsNeverSaysAFieldThePersonCantRead() {
    IncomingTestData camp = new IncomingTestData();
    User hidden = FieldAccessTestData.schedulerWithout(
      Season__c.ShrinkShortWeek__c
    );
    System.runAs(new User(Id = UserInfo.getUserId())) {
      Database.insert(
        new Season__Share(
          ParentId = camp.season.Id,
          UserOrGroupId = hidden.Id,
          AccessLevel = 'Read'
        ),
        AccessLevel.SYSTEM_MODE
      );
    }
    Map<String, Object> answer;
    Exception refused;
    System.runAs(hidden) {
      try {
        answer = AgentSeasons.answer();
      } catch (QueryException e) {
        refused = e;
      }
    }
    Assert.isNotNull(refused, 'the list was given: ' + JSON.serialize(answer));
    // Salesforce names the field as the query wrote it, without the package's namespace
    // ("No such column 'ShrinkShortWeek__c' on entity 'HereComesThe__Season__c'").
    Assert.isTrue(
      refused.getMessage()
        .contains(PackageSchema.localName(Season__c.ShrinkShortWeek__c)),
      refused.getMessage()
    );
  }

  // API-1.26: the week's view is exactly what the Schedules screen opens for its published week.
  @IsTest
  static void theWeekViewIsTheSchedulesScreensOwn() {
    IncomingTestData camp = new IncomingTestData();
    Schedule__c published = schedule(camp, 'Published', grid(camp));
    schedule(camp, 'Draft', grid(camp));
    Map<String, Object> answer;
    System.runAs(camp.sender('Scheduler')) {
      answer = AgentWeekView.answer(null, 'week 1');
      List<Object> programs = (List<Object>) answer.get('programs');
      Assert.areEqual(1, programs.size());
      Map<String, Object> program = (Map<String, Object>) programs[0];
      Assert.areEqual('Main', program.get('program'));
      Assert.areEqual(
        JSON.serialize(SchedulesController.openSchedule(published.Id)),
        JSON.serialize(program.get('view'))
      );
    }
    Assert.areEqual('Week 1', answer.get('week'));
  }

  // API-1.108: a read's answer says the season it used first, once: a season inside it (a
  // setup's) is not the answer's, and one the read says itself is kept as it is.
  @IsTest
  static void aReadsSeasonIsSaidOnce() {
    OutgoingRows.usedIs(new Season__c(Name = 'Summer 2026'));
    Assert.areEqual(
      '{"season":"Summer 2026","week":"Week 1","setup":{"season":"Other"}}',
      AgentRequest.said('{"week":"Week 1","setup":{"season":"Other"}}')
    );
    Assert.areEqual('{"season":"Summer 2026"}', AgentRequest.said('{}'));
    Assert.areEqual(
      '{"week":"Week 1","season":"Own"}',
      AgentRequest.said('{"week":"Week 1","season":"Own"}')
    );
  }

  // API-1.108: the week view's read says the season it used, as every read does.
  @IsTest
  static void theWeekViewSaysItsSeason() {
    IncomingTestData camp = new IncomingTestData();
    schedule(camp, 'Published', grid(camp));
    System.runAs(camp.sender('Scheduler')) {
      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'GET';
      RestContext.request.params.put('week', 'Week 1');
      RestContext.response = new RestResponse();
      AgentWeekView.get();
    }
    String body = RestContext.response.responseBody.toString();
    Assert.areEqual(200, RestContext.response.statusCode, body);
    Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
      body
    );
    Assert.areEqual('Summer 2026', answer.get('season'));
    Assert.areEqual('Week 1', answer.get('week'));
  }

  // API-1.28: a schedule read's answer opens the week on the Schedules screen in the camp's own
  // Salesforce: the Shoresh page at its published schedule, never a sign-in address.
  @IsTest
  static void aScheduleReadOpensTheWeekOnTheSchedulesScreen() {
    IncomingTestData camp = new IncomingTestData();
    Schedule__c published = schedule(camp, 'Published', grid(camp));
    schedule(camp, 'Draft', grid(camp));
    Map<String, Object> answer;
    System.runAs(camp.sender('Scheduler')) {
      answer = AgentWeekView.answer(null, 'week 1');
    }
    published = [
      SELECT
        Id,
        Program__c,
        Week__c,
        Program__r.Season__c,
        Program__r.Season__r.Camp__c
      FROM Schedule__c
      WHERE Id = :published.Id
    ];
    String opens = (String) answer.get('opens');
    Assert.isTrue(
      opens.startsWith(
        URL.getOrgDomainUrl().toExternalForm() + '/lightning/n/'
      ),
      opens
    );
    Assert.areEqual(
      expectedOpens(
        PackageSchema.prefix(),
        String.isBlank(PackageSchema.prefix()) ? 'c__' : PackageSchema.prefix(),
        published
      ),
      opens
    );
    Assert.isFalse(opens.containsIgnoreCase('frontdoor'), opens);
    Assert.isFalse(opens.containsIgnoreCase('sid='), opens);
  }

  // API-1.28: installed, the link's fields carry the package's namespace, as Salesforce asks of a
  // managed package's page-address fields ("Add Query Parameters", LWC guide), and so does the tab.
  @IsTest
  static void aScheduleLinkCarriesTheNamespaceOnceInstalled() {
    IncomingTestData camp = new IncomingTestData();
    Schedule__c published = schedule(camp, 'Published', grid(camp));
    published = [
      SELECT
        Id,
        Program__c,
        Week__c,
        Program__r.Season__c,
        Program__r.Season__r.Camp__c
      FROM Schedule__c
      WHERE Id = :published.Id
    ];
    PackageSchema.simulatedPrefix = 'HereComesThe__';
    String opens = AgentWeekView.opens(
      published.Program__r.Season__r.Camp__c,
      published.Program__r.Season__c,
      published
    );
    Assert.areEqual(
      expectedOpens('HereComesThe__', 'HereComesThe__', published),
      opens
    );
    Assert.isFalse(opens.contains('c__'), opens);
  }

  /** The Schedules link API-1.28 expects: the tab's prefix and the address fields' prefix. */
  private static String expectedOpens(
    String tabPrefix,
    String fieldPrefix,
    Schedule__c published
  ) {
    return URL.getOrgDomainUrl().toExternalForm() +
      '/lightning/n/' +
      tabPrefix +
      'Camp_Setup?' +
      fieldPrefix +
      'preview=schedules&' +
      fieldPrefix +
      'camp=' +
      published.Program__r.Season__r.Camp__c +
      '&' +
      fieldPrefix +
      'season=' +
      published.Program__r.Season__c +
      '&' +
      fieldPrefix +
      'program=' +
      published.Program__c +
      '&' +
      fieldPrefix +
      'week=' +
      published.Week__c +
      '&' +
      fieldPrefix +
      'schedule=' +
      published.Id;
  }
}
