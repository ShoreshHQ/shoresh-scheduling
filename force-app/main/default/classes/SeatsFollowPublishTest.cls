/**
 * ELECT-2.12: elective seats worked against a week's published schedule go where it goes
 * (PublishedRuns, SchedulePublish; repo ADR 0018 choice 64): to the one published in its place,
 * and back to its draft on Unpublish, with nothing in them changed. Every test acts as a scheduler
 * and makes its records inside the same runAs. Names are made up.
 */
@IsTest
private class SeatsFollowPublishTest {
  private static final Date MONDAY = Date.newInstance(2026, 6, 29);

  /** The draft changed at Monday's Lunch: Chugim stays where it was. */
  private static void changeLunch(ElectiveSeatsCamp camp) {
    ScheduleGrid grid = camp.grid(new List<String>{ '1,2', '1,' });
    grid.items.add(
      new ScheduleGrid.Item('A', camp.ids.get('Archery'), 'Archery')
    );
    saveMonday(camp, grid);
  }

  /** The draft changed so Group B has no Chugim on Monday. */
  private static void takeChugimOffGroupB(ElectiveSeatsCamp camp) {
    saveMonday(camp, camp.grid(new List<String>{ '1,', ',' }));
  }

  private static void saveMonday(ElectiveSeatsCamp camp, ScheduleGrid grid) {
    ScheduleDaySaves.write(
      camp.scheduleId,
      new List<ScheduleDaySaves.DaySave>{
        new ScheduleDaySaves.DaySave(MONDAY, grid, 1)
      }
    );
  }

  /** Monday's Lunch Open again, as it was before changeLunch. */
  private static void openLunch(ElectiveSeatsCamp camp) {
    ScheduleDaySaves.write(
      camp.scheduleId,
      new List<ScheduleDaySaves.DaySave>{
        new ScheduleDaySaves.DaySave(
          MONDAY,
          camp.grid(new List<String>{ '1,', '1,' }),
          2
        )
      }
    );
  }

  /** The first published schedule, as if published from this draft (null: one since deleted). */
  private static void publishedFrom(Id draftId) {
    PublishedGuard.allow();
    Database.update(
      new Schedule__c(Id = PublishedSeats.first, SourceSchedule__c = draftId),
      AccessLevel.SYSTEM_MODE
    );
    PublishedGuard.done();
  }

  private static Integer seatsOf(Id runId) {
    return [SELECT COUNT() FROM Assignment__c WHERE ElectiveRun__c = :runId];
  }

  // ELECT-2.12: published again with Chugim where it was, the seats are on the new published
  // schedule with every choice, seat, lock and hand move, and Finalize goes through.
  @IsTest
  static void seatsMoveToTheScheduleThatReplacesTheirs() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      Assignment__c held = camp.mondaySeat(0);
      held.Locked__c = true;
      held.ByHand__c = true;
      Database.update(held, AccessLevel.USER_MODE);

      Test.startTest();
      changeLunch(camp);
      Integer before = Limits.getQueries();
      Id second = PublishedSeats.publish(camp.scheduleId, PublishedSeats.first);
      Integer used = Limits.getQueries() - before;
      ElectiveRun__c run = PublishedSeats.runNow(camp.runId);
      Assignment__c after = camp.mondaySeat(0);
      Integer seats = seatsOf(camp.runId);
      ElectiveSeats.RunView done = ElectiveSeatsController.finalizeRun(
        camp.runId,
        run.Revision__c
      );
      Test.stopTest();

      Assert.areNotEqual(PublishedSeats.first, second);
      Assert.areEqual(second, run.Schedule__c);
      Assert.areEqual('Published', run.Schedule__r.Status__c);
      Assert.areEqual('Chugim · Week 1', run.Name);
      Assert.areEqual(view.revision + 1, run.Revision__c);
      Assert.areEqual(4, seats);
      Assert.isTrue(after.Locked__c && after.ByHand__c, 'Lock and hand move');
      Assert.areEqual(held.Offering__c, after.Offering__c);
      Assert.areEqual('Final', done.run.status);
      Assert.areEqual(2, done.campers.size(), 'Every camper\'s choices');
      Assert.isTrue(used <= 30, 'Publish stays bounded: ' + used);
    }
  }

  // ELECT-2.12: Chugim moved on the schedule published again: the seats stay as they are, Finalize
  // says to assign again, and a screen still showing the old week's seats can't save over them.
  @IsTest
  static void seatsAtOtherTimesSayTheScheduleChanged() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));

      Test.startTest();
      takeChugimOffGroupB(camp);
      Id second = PublishedSeats.publish(camp.scheduleId, PublishedSeats.first);
      String stale;
      try {
        camp.move(view.revision, 0, 'Archery');
      } catch (AuraHandledException e) {
        stale = e.getMessage();
      }
      ElectiveRun__c run = PublishedSeats.runNow(camp.runId);
      String refusal;
      try {
        ElectiveSeatsController.finalizeRun(camp.runId, run.Revision__c);
      } catch (AuraHandledException e) {
        refusal = e.getMessage();
      }
      Test.stopTest();

      Assert.areEqual(second, run.Schedule__c);
      Assert.isTrue(
        stale != null &&
        stale.startsWith('These seats have changed since you opened them.'),
        stale
      );
      Assert.areEqual(
        'Schedule changed since seats were assigned. Assign again first.',
        refusal
      );
      Assert.areEqual(4, seatsOf(camp.runId), 'No seat taken away');
    }
  }

  // ELECT-2.12, ADR 0018 choice 34: final seats go too, still final and shown as finalized, now out
  // of date; and the draft seats started from them with them.
  @IsTest
  static void finalSeatsMoveStayFinalAndReadOutOfDate() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));

      Test.startTest();
      ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      Id keptVersion = PublishedSeats.runNow(camp.runId).FinalSchedule__c;
      Id working = PublishedSeats.anotherRun(camp, PublishedSeats.first);
      takeChugimOffGroupB(camp);
      Id second = PublishedSeats.publish(camp.scheduleId, PublishedSeats.first);
      ElectiveRun__c run = PublishedSeats.runNow(camp.runId);
      ElectiveSeats.RunView shown = ElectiveSeatsController.openRun(camp.runId);
      Test.stopTest();

      Assert.areEqual(second, run.Schedule__c);
      Assert.areEqual('Final', run.Status__c);
      Assert.areEqual(keptVersion, run.FinalSchedule__c);
      Assert.isTrue(shown.scheduleChanged, 'Out of date');
      Assert.areEqual(
        2,
        shown.times[0].groupIds.size(),
        'Its times as it was finalized'
      );
      Assert.areEqual(4, shown.seats.size());
      Assert.areEqual(second, PublishedSeats.runNow(working).Schedule__c);
    }
  }

  // ELECT-2.12: unpublished, the seats are on the draft it was published from; published again,
  // they are still there.
  @IsTest
  static void unpublishTakesTheSeatsBackToTheDraft() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(2);
      camp.assign(camp.everyoneInDrama(1));

      Test.startTest();
      Integer before = Limits.getQueries();
      SchedulePublish.Result said = ManualBuildController.unpublish(
        camp.scheduleId,
        PublishedSeats.first
      );
      Integer used = Limits.getQueries() - before;
      ElectiveRun__c unpublished = PublishedSeats.runNow(camp.runId);
      PublishedSeats.publish(camp.scheduleId, null);
      ElectiveSeats.RunView shown = ElectiveSeatsController.openRun(camp.runId);
      Test.stopTest();

      Assert.areEqual(camp.scheduleId, unpublished.Schedule__c);
      Assert.isNull(said.seatsLeft, 'None stayed behind');
      Assert.isTrue(used <= 16, 'Unpublish stays bounded: ' + used);
      Assert.areEqual(camp.scheduleId, shown.run.scheduleId);
      Assert.isFalse(shown.scheduleChanged);
      Assert.areEqual(4, shown.seats.size());
    }
  }

  // ELECT-2.12, ELECT-2.8, CORE-6.1: the draft has seats of its own for that elective set: Unpublish mixes
  // neither and says so, and the next Publish takes the published ones along. The draft's own never move.
  @IsTest
  static void seatsTheDraftAlreadyHasAreNeverMixedWithThePublishedOnes() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      PublishedSeats.first = PublishedSeats.publish(camp.scheduleId, null);
      Id onPublished = PublishedSeats.anotherRun(camp, PublishedSeats.first);

      Test.startTest();
      SchedulePublish.Result said = SchedulePublish.unpublish(
        ManualDrafts.locked(camp.scheduleId),
        PublishedSeats.first
      );
      Id leftOn = PublishedSeats.runNow(onPublished).Schedule__c;
      Id second = PublishedSeats.publish(camp.scheduleId, null);
      Test.stopTest();

      Assert.areEqual(
        'Published seats for Chugim come back when you publish again.',
        said.seatsLeft
      );
      Assert.areEqual(PublishedSeats.first, leftOn);
      Assert.areEqual(second, PublishedSeats.runNow(onPublished).Schedule__c);
      ElectiveRun__c own = PublishedSeats.runNow(camp.runId);
      Assert.areEqual(camp.scheduleId, own.Schedule__c);
      Assert.areEqual(1, own.Revision__c.intValue(), 'Not touched');
    }
  }

  // ELECT-2.12: a week published from Manual Build, then from Generated Schedule: the seats' name
  // says the one they are on; unpublished on Manual Build, they go to the Generated draft.
  @IsTest
  static void seatsFollowAWeekPublishedFromTheOtherScreen() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(2);
      Database.update(
        new ElectiveRun__c(
          Id = camp.runId,
          Name = 'Chugim · Week 1 · Manual Build'
        ),
        AccessLevel.USER_MODE
      );
      Id generated = PublishedSeats.generatedDraft(camp);

      Test.startTest();
      Id second = PublishedSeats.published(
        GeneratedDrafts.lockedToEdit(generated),
        PublishedSeats.first
      );
      ElectiveRun__c run = PublishedSeats.runNow(camp.runId);
      SchedulePublish.unpublish(ManualDrafts.locked(camp.scheduleId), second);
      Test.stopTest();

      Assert.areEqual(second, run.Schedule__c);
      Assert.areEqual('Chugim · Week 1 · Generated Schedule', run.Name);
      Assert.areEqual(generated, PublishedSeats.runNow(camp.runId).Schedule__c);
    }
  }

  // ELECT-2.12: another program's published week, and its seats, are its own.
  @IsTest
  static void anotherProgramsSeatsStayWhereTheyAre() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(2);
      Id teens = TestData.program(camp.ids.get('Season'), 'Teens').Id;
      Id teensWeek = PublishedTestData.schedule(teens, camp.ids.get('Week 1'))
        .Id;
      Id theirs = PublishedSeats.anotherRun(camp, teensWeek);

      Test.startTest();
      changeLunch(camp);
      Id second = PublishedSeats.publish(camp.scheduleId, PublishedSeats.first);
      Test.stopTest();

      Assert.areEqual(second, PublishedSeats.runNow(camp.runId).Schedule__c);
      Assert.areEqual(teensWeek, PublishedSeats.runNow(theirs).Schedule__c);
    }
  }

  // ELECT-2.12, ELECT-5.8: a large camp's save of seats goes on while the week is published again:
  // every seat is written, and the seats say the schedule changed.
  @IsTest
  static void aLargeSaveUnderWayGoesOnToItsEnd() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(4);
      ElectiveSeatSaves.rowBound = 5;
      ElectiveBigSave.part = 3;
      ElectiveBigSave.holdInTest = true;
      camp.assign(camp.everyoneInDrama(1));
      ElectiveBigSave save = ElectiveBigSave.held;

      Test.startTest();
      save.execute(null, new List<Object>{ 0 });
      takeChugimOffGroupB(camp);
      Id second = PublishedSeats.publish(camp.scheduleId, PublishedSeats.first);
      Decimal saving = PublishedSeats.runNow(camp.runId).SaveTotal__c;
      save.execute(null, new List<Object>{ 1 });
      save.execute(null, new List<Object>{ 2 });
      save.finish(null);
      ElectiveSeats.RunView shown = ElectiveSeatsController.openRun(camp.runId);
      Test.stopTest();

      Assert.areEqual(8, saving.intValue(), 'Still saving');
      Assert.isNull(shown.save, 'The save is over');
      Assert.areEqual(second, shown.run.scheduleId);
      Assert.areEqual(8, shown.seats.size());
      Assert.isTrue(shown.assigned && shown.scheduleChanged);
    }
  }

  // ELECT-2.12: someone who can publish but can't see elective seats publishes, and they follow.
  @IsTest
  static void seatsFollowWhoeverPublishes() {
    User scheduler = TestData.scheduler();
    User narrowed = NarrowedScheduler.schedulerWithoutElectiveRuns();
    ElectiveSeatsCamp camp;
    System.runAs(scheduler) {
      camp = PublishedSeats.onPublished(2);
      changeLunch(camp);
    }
    Id second;
    System.runAs(narrowed) {
      Assert.isFalse(Schema.sObjectType.ElectiveRun__c.isAccessible());
      Test.startTest();
      second = PublishedSeats.publish(camp.scheduleId, PublishedSeats.first);
      Test.stopTest();
    }
    System.runAs(scheduler) {
      Assert.areEqual(second, PublishedSeats.runNow(camp.runId).Schedule__c);
    }
  }

  // ELECT-2.12: the agent's answer says it as the screens do.
  @IsTest
  static void anAgentIsToldWhichSeatsStayedOnWhatWasPublished() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      PublishedSeats.first = PublishedSeats.publish(camp.scheduleId, null);
      PublishedSeats.anotherRun(camp, PublishedSeats.first);

      Test.startTest();
      String said = new AgentUnpublish()
        .run(
          new Map<String, Object>{
            'season' => [
              SELECT Name
              FROM Season__c
              WHERE Id = :camp.ids.get('Season')
              WITH SYSTEM_MODE
            ]
            .Name,
            'week' => 'Week 1',
            'program' => 'Main',
            'schedule' => ManualDrafts.NAME
          }
        );
      Test.stopTest();

      Assert.areEqual(
        'Unpublished Week 1. Published seats for Chugim come back when you publish again.',
        said
      );
    }
  }

  // ELECT-2.12: the seats can't be moved: nothing is unpublished.
  @IsTest
  static void seatsThatCannotMoveLeaveTheWeekPublished() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(2);
      Schedule__c otherWeeks = new Schedule__c(
        Program__c = camp.ids.get('Main'),
        Week__c = camp.ids.get('Week 2'),
        Name = 'Week 2',
        Status__c = 'Draft',
        Origin__c = 'Manual'
      );
      Database.insert(otherWeeks, AccessLevel.USER_MODE);
      // Seats are never on another week's schedule (ElectiveRunTriggers), so this move is refused.
      publishedFrom(otherWeeks.Id);

      Test.startTest();
      String refused;
      try {
        SchedulePublish.unpublish(
          ManualDrafts.locked(camp.scheduleId),
          PublishedSeats.first
        );
      } catch (DmlException e) {
        refused = e.getMessage();
      }
      Test.stopTest();

      Assert.isNotNull(refused);
      ElectiveRun__c run = PublishedSeats.runNow(camp.runId);
      Assert.areEqual(PublishedSeats.first, run.Schedule__c);
      Assert.areEqual('Published', run.Schedule__r.Status__c);
    }
  }

  // ELECT-2.12: the draft the week was published from is gone: the one on screen has the seats.
  @IsTest
  static void withItsDraftGoneTheSeatsGoToTheOneOnScreen() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(2);
      // As Salesforce leaves it when that draft is deleted.
      publishedFrom(null);

      Test.startTest();
      SchedulePublish.unpublish(
        ManualDrafts.locked(camp.scheduleId),
        PublishedSeats.first
      );
      Test.stopTest();

      Assert.areEqual(
        camp.scheduleId,
        PublishedSeats.runNow(camp.runId).Schedule__c
      );
    }
  }

  // ELECT-2.12: a Change made of final seats as the week was published again is left a schedule
  // behind them: the next Publish brings it.
  @IsTest
  static void seatsLeftOnAnEarlierScheduleComeBackWithTheirFinalOnes() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(2);
      Database.update(
        new ElectiveRun__c(Id = camp.runId, Status__c = 'Final'),
        AccessLevel.USER_MODE
      );

      Test.startTest();
      changeLunch(camp);
      Id second = PublishedSeats.publish(camp.scheduleId, PublishedSeats.first);
      Id change = PublishedSeats.anotherRun(camp, PublishedSeats.first);
      openLunch(camp);
      Id third = PublishedSeats.publish(camp.scheduleId, second);
      Test.stopTest();

      Assert.areEqual(
        third,
        PublishedSeats.runNow(camp.runId).Schedule__c,
        'The final seats'
      );
      Assert.areEqual(
        third,
        PublishedSeats.runNow(change).Schedule__c,
        'The change of them'
      );
    }
  }

  // ELECT-2.12, ELECT-2.8: one set's draft seats on two earlier schedules: the newer go, and the
  // older stay, never two drafts of one set on a schedule.
  @IsTest
  static void ofOneSetsDraftSeatsOnTwoSchedulesOnlyTheNewerGo() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      PublishedSeats.first = PublishedSeats.publish(camp.scheduleId, null);

      Test.startTest();
      changeLunch(camp);
      Id second = PublishedSeats.publish(camp.scheduleId, PublishedSeats.first);
      Id older = PublishedSeats.anotherRun(camp, PublishedSeats.first);
      Id newer = PublishedSeats.anotherRun(camp, second);
      openLunch(camp);
      Id third = PublishedSeats.publish(camp.scheduleId, second);
      Test.stopTest();

      // The two schedules may be made in the same second; the higher Id is then the newer.
      Assert.areEqual(third, PublishedSeats.runNow(newer).Schedule__c);
      Assert.areEqual(
        PublishedSeats.first,
        PublishedSeats.runNow(older).Schedule__c
      );
    }
  }

  // ELECT-2.12: seats made on the published schedule while a publish of it waited go too.
  @IsTest
  static void seatsMadeWhileThePublishWaitedGoToo() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      PublishedSeats.first = PublishedSeats.publish(camp.scheduleId, null);
      changeLunch(camp);

      Test.startTest();
      PublishedRuns.hold(camp.scheduleId);
      Id made = PublishedSeats.anotherRun(camp, PublishedSeats.first);
      Id second = PublishedSeats.publish(camp.scheduleId, PublishedSeats.first);
      Test.stopTest();

      Assert.areEqual(second, PublishedSeats.runNow(made).Schedule__c);
    }
  }

  // ELECT-2.12: seats an AI read before the week was published again are not saved over.
  @IsTest
  static void anAiSaveOfSeatsReadBeforeThePublishIsRefused() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = PublishedSeats.onPublished(2);
      // Only the published week's seats, so the AI finds one set of them.
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));

      Test.startTest();
      changeLunch(camp);
      PublishedSeats.publish(camp.scheduleId, PublishedSeats.first);
      String refused;
      try {
        new AgentMoveElectiveSeat()
          .run(
            new Map<String, Object>{
              'season' => [
                SELECT Name
                FROM Season__c
                WHERE Id = :camp.ids.get('Season')
                WITH SYSTEM_MODE
              ]
              .Name,
              'week' => 'Week 1',
              'elective_set' => 'Chugim',
              'camper' => 'Synthetic Camper 1',
              'day' => 'Monday',
              'time' => 'Period 1',
              'elective' => 'Archery',
              'seen' => camp.runId +
              ':' +
              view.revision.intValue()
            }
          );
      } catch (AgentWeeks.ConflictException e) {
        refused = e.getMessage();
      }
      Test.stopTest();

      Assert.isTrue(
        refused != null && refused.contains('so nothing was changed'),
        refused
      );
      Assert.areEqual(camp.ids.get('o:Drama'), camp.mondaySeat(0).Offering__c);
    }
  }
}
