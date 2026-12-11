/**
 * ELECT-2.12: what Publish and Unpublish hold first (PublishedRuns.hold), and the elective seats
 * left on a schedule the week had published before: what an AI and Clear make of them. Every test
 * acts as a scheduler and makes its records inside the same runAs. Names are made up.
 */
@IsTest
private class SeatsLeftBehindTest {
  /** What an AI names its week by, with more of its own. */
  private static Map<String, Object> asked(
    ElectiveSeatsCamp camp,
    Map<String, Object> more
  ) {
    Map<String, Object> body = new Map<String, Object>{
      'season' => seasonOf(camp).Name,
      'week' => 'Week 1'
    };
    body.putAll(more);
    return body;
  }

  private static Season__c seasonOf(ElectiveSeatsCamp camp) {
    return [
      SELECT Id, Name
      FROM Season__c
      WHERE Id = :camp.ids.get('Season')
      WITH SYSTEM_MODE
    ];
  }

  /**
   * A week unpublished while its draft had seats of the same set: the camp's run stayed on what
   * was published; answers the draft's own run, made after it.
   */
  private static Id leftBehind(ElectiveSeatsCamp camp) {
    Id own = PublishedSeats.anotherRun(camp, camp.scheduleId);
    SchedulePublish.unpublish(
      ManualDrafts.locked(camp.scheduleId),
      PublishedSeats.first
    );
    Assert.areEqual(
      'Version',
      PublishedSeats.runNow(camp.runId).Schedule__r.Status__c
    );
    return own;
  }

  // ELECT-2.12: each screen's Publish and Unpublish hold the seats first, before anything is read
  // or locked (a Publish that held its draft first could meet an import the other way round).
  @IsTest
  static void bothScreensHoldTheSeatsFirst() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      Id generated = PublishedSeats.generatedDraft(camp);
      String manualSeen = WeekTickets.stamp(ScheduleDays.read(camp.scheduleId));
      String generatedSeen = WeekTickets.stamp(ScheduleDays.read(generated));

      Test.startTest();
      List<Integer> began = new List<Integer>{ Limits.getQueries() };
      PublishedSeats.first = ManualBuildController.publish(
          camp.scheduleId,
          manualSeen,
          null
        )
        .published.id;
      began.add(Limits.getQueries());
      ManualBuildController.unpublish(camp.scheduleId, PublishedSeats.first);
      began.add(Limits.getQueries());
      Id second = GeneratedScheduleController.publish(
          generated,
          generatedSeen,
          null
        )
        .published.id;
      began.add(Limits.getQueries());
      GeneratedScheduleController.unpublish(generated, second);
      Test.stopTest();

      Assert.areEqual(began, PublishedRuns.heldAt, 'The first read of each');
    }
  }

  // ELECT-2.12: an AI's Publish and Unpublish hold the seats themselves, as well as the screen's
  // own that they call. That theirs comes before the draft's lock is not proved here.
  @IsTest
  static void anAisPublishAndUnpublishHoldTheSeatsThemselves() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      Map<String, Object> week = asked(
        camp,
        new Map<String, Object>{
          'program' => 'Main',
          'schedule' => ManualDrafts.NAME
        }
      );

      Test.startTest();
      new AgentPublish().run(week);
      Integer publishHolds = PublishedRuns.heldAt.size();
      new AgentUnpublish().run(week);
      Integer unpublishHolds = PublishedRuns.heldAt.size() - publishHolds;
      Test.stopTest();

      Assert.areEqual(2, publishHolds);
      Assert.areEqual(2, unpublishHolds);
    }
  }

  // ELECT-2.12: what is held: the seats on the published schedule and their set, never the draft's.
  @IsTest
  static void thePublishedSeatsAndTheirSetAreHeld() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      PublishedSeats.first = PublishedSeats.publish(camp.scheduleId, null);

      Test.startTest();
      Integer drafts = PublishedRuns.hold(camp.scheduleId);
      PublishedSeats.anotherRun(camp, PublishedSeats.first);
      Integer withPublished = PublishedRuns.hold(camp.scheduleId);
      Test.stopTest();

      Assert.areEqual(0, drafts);
      Assert.areEqual(2, withPublished, 'The run and its set');
    }
  }

  // ELECT-2.5, API-1.66: seats left on a saved version, older or newer than the draft's: an AI
  // works on the draft's, as the screen opens on them.
  @IsTest
  static void anAiWorksOnTheWeeksSeatsNotThoseOnASavedVersion() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(2);
      Id newer = leftBehind(camp);
      Map<String, Object> body = asked(
        camp,
        new Map<String, Object>{ 'elective_set' => 'Chugim' }
      );

      Test.startTest();
      Id found = AgentElectives.committed(body).id;
      Id toFinalize = toFinalize(camp);
      // The other way round: the newer on the version.
      Database.update(
        new List<ElectiveRun__c>{
          new ElectiveRun__c(Id = newer, Schedule__c = PublishedSeats.first),
          new ElectiveRun__c(Id = camp.runId, Schedule__c = camp.scheduleId)
        },
        AccessLevel.SYSTEM_MODE
      );
      Id foundOlder = AgentElectives.committed(body).id;
      Id olderToFinalize = toFinalize(camp);
      // With none but the version's, that one.
      Database.delete(camp.runId, AccessLevel.USER_MODE);
      Id onlyOne = AgentElectives.committed(body).id;
      Test.stopTest();

      Assert.areEqual(newer, found);
      Assert.areEqual(newer, toFinalize);
      Assert.areEqual(camp.runId, foundOlder);
      Assert.areEqual(camp.runId, olderToFinalize);
      Assert.areEqual(newer, onlyOne);
    }
  }

  private static Id toFinalize(ElectiveSeatsCamp camp) {
    return AgentFinalize.committedRun(
      seasonOf(camp),
      new ElectiveSet__c(Id = camp.setId, Name = 'Chugim'),
      new Week__c(Id = camp.ids.get('Week 1'), Name = 'Week 1')
    );
  }

  // ELECT-2.12, CORE-6.1: seats no screen opens, left on an earlier published schedule, keep Clear
  // from going, and it says which and how to get to them.
  @IsTest
  static void clearSaysWhichSeatsAreOnAnEarlierPublishedSchedule() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(2);
      Id own = leftBehind(camp);

      Test.startTest();
      String bothSaid = clearRefused(camp);
      String anAiReads = new AgentElectivesToClear()
        .run(new Map<String, Object>{ 'season' => seasonOf(camp).Name });
      Database.update(
        new ElectiveRun__c(Id = own, Status__c = 'Final'),
        AccessLevel.USER_MODE
      );
      String leftSaid = clearRefused(camp);
      Test.stopTest();

      String earlier = '"Chugim · Week 1" is still being worked on, on an earlier published schedule. Publish Week 1, then finalize, then clear.';
      Assert.areEqual(
        '"Chugim · Week 1" is still being worked on. Finalize first, then clear. ' +
        earlier,
        bothSaid
      );
      Assert.areEqual(earlier, leftSaid);
      Assert.isTrue(
        anAiReads.contains(
          'still being worked on: Chugim · Week 1, Chugim · Week 1 (on an earlier published schedule)'
        ),
        anAiReads
      );
      Assert.areEqual(
        2,
        [
          SELECT COUNT()
          FROM ElectiveRun__c
          WHERE Week__c = :camp.ids.get('Week 1')
        ],
        'Nothing cleared'
      );
    }
  }

  // ELECT-2.12: with the week published and its draft unchanged, publishing again would do nothing:
  // Clear says to unpublish first, and doing so brings the seats where they can be finalized.
  @IsTest
  static void whatClearSaysToDoReachesTheSeats() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(2);
      Id own = leftBehind(camp);
      Id second = PublishedSeats.publish(camp.scheduleId, null);
      Database.update(
        new List<ElectiveRun__c>{
          new ElectiveRun__c(Id = own, Status__c = 'Final'),
          new ElectiveRun__c(
            Id = camp.runId,
            Schedule__c = PublishedSeats.first
          )
        },
        AccessLevel.SYSTEM_MODE
      );

      Test.startTest();
      String said = clearRefused(camp);
      ManualBuildController.unpublish(camp.scheduleId, second);
      Id third = PublishedSeats.publish(camp.scheduleId, null);
      Test.stopTest();

      Assert.areEqual(
        '"Chugim · Week 1" is still being worked on, on an earlier published schedule. Unpublish Week 1 and publish it again, then finalize, then clear.',
        said
      );
      Assert.areEqual(third, PublishedSeats.runNow(camp.runId).Schedule__c);
    }
  }

  // ELECT-2.12: on a week no longer built there is nothing to publish yet: Clear says to build it.
  @IsTest
  static void aWeekNoLongerBuiltIsToBeBuiltFirst() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(2);
      ManualBuildController.unpublish(camp.scheduleId, PublishedSeats.first);
      Database.update(
        new ElectiveRun__c(Id = camp.runId, Schedule__c = PublishedSeats.first),
        AccessLevel.SYSTEM_MODE
      );
      Database.delete(camp.scheduleId, AccessLevel.SYSTEM_MODE);

      Test.startTest();
      String said = clearRefused(camp);
      Test.stopTest();

      Assert.areEqual(
        '"Chugim · Week 1" is still being worked on, on an earlier published schedule. Build Week 1, then publish it, then finalize, then clear.',
        said
      );
    }
  }

  // ELECT-2.12: each program publishes its own Week 1, so in a season of two each program's seats
  // are said with their own: Main's, published and then unpublished, and Teens' (the program after
  // it, by sort order and by name), on a Week 1 it published once and no longer builds.
  @IsTest
  static void inASeasonOfTwoProgramsEachWeekIsSaidWithItsOwnProgram() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(2);
      Program__c teens = TestData.program(camp.ids.get('Season'), 'Teens');
      teens.SortOrder__c = 2;
      Database.update(teens, AccessLevel.SYSTEM_MODE);
      ManualBuildController.unpublish(camp.scheduleId, PublishedSeats.first);
      Database.update(
        new ElectiveRun__c(Id = camp.runId, Schedule__c = PublishedSeats.first),
        AccessLevel.SYSTEM_MODE
      );
      // Teens' Week 1 as a replaced publish leaves it (written directly, as Publish would).
      Datetime publishedAt = Datetime.now().addDays(-1);
      Schedule__c teensEarlier = new Schedule__c(
        Program__c = teens.Id,
        Week__c = camp.ids.get('Week 1'),
        Name = PublishedRows.historyName(publishedAt, null),
        Status__c = ManualVersions.VERSION,
        Origin__c = ManualDrafts.MANUAL,
        PublishedAt__c = publishedAt
      );
      PublishedGuard.allow();
      Database.insert(teensEarlier, AccessLevel.SYSTEM_MODE);
      PublishedGuard.done();
      PublishedSeats.anotherRun(camp, teensEarlier.Id);

      Test.startTest();
      Integer before = Limits.getQueries();
      ElectiveSeatsController.clearPicture(camp.ids.get('Season'));
      Integer used = Limits.getQueries() - before;
      String said = clearRefused(camp);
      String anAiReads = new AgentElectivesToClear()
        .run(new Map<String, Object>{ 'season' => seasonOf(camp).Name });
      Test.stopTest();

      // Eight, and two for the seats on an earlier published schedule (their weeks' schedules and
      // the season's programs).
      Assert.areEqual(10, used, 'The picture with seats left behind');
      Assert.areEqual(
        '"Chugim · Week 1" is still being worked on, on an earlier published schedule. Publish Week 1 (Main), then finalize, then clear. ' +
        '"Chugim · Week 1" is still being worked on, on an earlier published schedule. Build Week 1 (Teens), then publish it, then finalize, then clear.',
        said
      );
      Assert.isTrue(
        anAiReads.contains(
          'still being worked on: Chugim · Week 1 (Main, on an earlier published schedule), Chugim · Week 1 (Teens, on an earlier published schedule)'
        ),
        anAiReads
      );
    }
  }

  private static String clearRefused(ElectiveSeatsCamp camp) {
    ElectiveClear.ClearRequest request = new ElectiveClear.ClearRequest();
    request.seasonId = camp.ids.get('Season');
    request.stamp = ElectiveSeatsController.clearPicture(request.seasonId)
      .stamp;
    try {
      ElectiveSeatsController.clearElectives(JSON.serialize(request));
    } catch (AuraHandledException e) {
      return e.getMessage();
    }
    return null;
  }

  // ELECT-2.12: the sets whose seats stayed, listed as a person would.
  @IsTest
  static void threeSetsAreListedWithAnAnd() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(1);
      List<ElectiveSet__c> sets = new List<ElectiveSet__c>();
      for (String name : new List<String>{ 'A', 'B', 'C' }) {
        sets.add(
          new ElectiveSet__c(Season__c = camp.ids.get('Season'), Name = name)
        );
      }
      Database.insert(sets, AccessLevel.USER_MODE);
      Id campId = [
        SELECT Camp__c
        FROM Season__c
        WHERE Id = :camp.ids.get('Season')
      ]
      .Camp__c;

      Test.startTest();
      String three = PublishedRuns.leftWords(
        new Map<Id, ElectiveSet__c>(sets).keySet(),
        campId
      );
      String two = PublishedRuns.leftWords(
        new Set<Id>{ sets[0].Id, sets[1].Id },
        campId
      );
      Test.stopTest();

      Assert.areEqual(
        'Published seats for A, B and C come back when you publish again.',
        three
      );
      Assert.areEqual(
        'Published seats for A and B come back when you publish again.',
        two
      );
    }
  }
}
