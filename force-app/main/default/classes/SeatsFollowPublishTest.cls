/**
 * ELECT-2.12: elective seats worked against a week's published schedule go where it goes
 * (PublishedRuns, SchedulePublish; repo ADR 0018 choice 64): to the one published in its place,
 * and back to its draft on Unpublish, with nothing in them changed. Every test acts as a scheduler
 * and makes its records inside the same runAs. Names are made up.
 */
@IsTest
private class SeatsFollowPublishTest {
  private static final Date MONDAY = Date.newInstance(2026, 6, 29);
  // The week's first published schedule, the one onPublished's run is worked against.
  private static Id first;

  /** The Manual Build draft published, over the one seen (null: none); the new one's Id. */
  private static Id publish(Id draftId, Id seenId) {
    return published(ManualDrafts.locked(draftId), seenId);
  }

  private static Id published(Schedule__c draft, Id seenId) {
    SchedulePublish.Result result = SchedulePublish.publish(
      draft,
      WeekTickets.stamp(ScheduleDays.read(draft.Id)),
      seenId
    );
    Assert.isFalse(result.draftChanged || result.publishedChanged);
    Assert.isFalse(result.unchanged, 'Something to publish');
    return result.published.id;
  }

  /** The camp, its week published and its run worked against the published schedule. */
  private static ElectiveSeatsCamp onPublished(Integer campers) {
    ElectiveSeatsCamp camp = new ElectiveSeatsCamp(campers);
    first = publish(camp.scheduleId, null);
    Database.update(
      new ElectiveRun__c(Id = camp.runId, Schedule__c = first),
      AccessLevel.USER_MODE
    );
    return camp;
  }

  /** Another committed run of the camp's elective set and week, on this schedule. */
  private static Id anotherRun(ElectiveSeatsCamp camp, Id scheduleId) {
    ElectiveRun__c run = new ElectiveRun__c(
      Season__c = camp.ids.get('Season'),
      Name = 'Chugim · Week 1',
      ElectiveSet__c = camp.setId,
      Week__c = camp.ids.get('Week 1'),
      Schedule__c = scheduleId,
      Status__c = 'Committed',
      Revision__c = 1
    );
    Database.insert(run, AccessLevel.USER_MODE);
    return run.Id;
  }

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

  private static ElectiveRun__c runNow(Id runId) {
    return [
      SELECT
        Name,
        Status__c,
        Revision__c,
        Schedule__c,
        Schedule__r.Status__c,
        FinalSchedule__c,
        SaveTotal__c
      FROM ElectiveRun__c
      WHERE Id = :runId
    ];
  }

  private static Integer seatsOf(Id runId) {
    return [SELECT COUNT() FROM Assignment__c WHERE ElectiveRun__c = :runId];
  }

  // ELECT-2.12: published again with Chugim where it was, the seats are on the new published
  // schedule with every choice, seat, lock and hand move, and Finalize goes through.
  @IsTest
  static void seatsMoveToTheScheduleThatReplacesTheirs() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = onPublished(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));
      Assignment__c held = camp.mondaySeat(0);
      held.Locked__c = true;
      held.ByHand__c = true;
      Database.update(held, AccessLevel.USER_MODE);

      Test.startTest();
      changeLunch(camp);
      Integer before = Limits.getQueries();
      Id second = publish(camp.scheduleId, first);
      Integer used = Limits.getQueries() - before;
      ElectiveRun__c run = runNow(camp.runId);
      Assignment__c after = camp.mondaySeat(0);
      Integer seats = seatsOf(camp.runId);
      ElectiveSeats.RunView done = ElectiveSeatsController.finalizeRun(
        camp.runId,
        run.Revision__c
      );
      Test.stopTest();

      Assert.areNotEqual(first, second);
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
      ElectiveSeatsCamp camp = onPublished(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));

      Test.startTest();
      takeChugimOffGroupB(camp);
      Id second = publish(camp.scheduleId, first);
      String stale;
      try {
        camp.move(view.revision, 0, 'Archery');
      } catch (AuraHandledException e) {
        stale = e.getMessage();
      }
      ElectiveRun__c run = runNow(camp.runId);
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
        stale.startsWith(
          'Someone else changed these seats since you opened them.'
        ),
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
      ElectiveSeatsCamp camp = onPublished(2);
      ElectiveSeats.RunView view = camp.assign(camp.everyoneInDrama(1));

      Test.startTest();
      ElectiveSeatsController.finalizeRun(camp.runId, view.revision);
      Id keptVersion = runNow(camp.runId).FinalSchedule__c;
      Id working = anotherRun(camp, first);
      takeChugimOffGroupB(camp);
      Id second = publish(camp.scheduleId, first);
      ElectiveRun__c run = runNow(camp.runId);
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
      Assert.areEqual(second, runNow(working).Schedule__c);
    }
  }

  // ELECT-2.12: unpublished, the seats are on the draft it was published from; published again,
  // they are still there.
  @IsTest
  static void unpublishTakesTheSeatsBackToTheDraft() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = onPublished(2);
      camp.assign(camp.everyoneInDrama(1));

      Test.startTest();
      SchedulePublish.unpublish(ManualDrafts.locked(camp.scheduleId), first);
      ElectiveRun__c unpublished = runNow(camp.runId);
      publish(camp.scheduleId, null);
      ElectiveSeats.RunView shown = ElectiveSeatsController.openRun(camp.runId);
      Test.stopTest();

      Assert.areEqual(camp.scheduleId, unpublished.Schedule__c);
      Assert.areEqual(camp.scheduleId, shown.run.scheduleId);
      Assert.isFalse(shown.scheduleChanged);
      Assert.areEqual(4, shown.seats.size());
    }
  }

  // ELECT-2.12, ELECT-2.8: the draft has seats of its own for that elective set: Unpublish mixes
  // neither, and the next Publish takes the published ones along. The draft's own never move.
  @IsTest
  static void seatsTheDraftAlreadyHasAreNeverMixedWithThePublishedOnes() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);
      first = publish(camp.scheduleId, null);
      Id onPublished = anotherRun(camp, first);

      Test.startTest();
      SchedulePublish.unpublish(ManualDrafts.locked(camp.scheduleId), first);
      Id leftOn = runNow(onPublished).Schedule__c;
      Id second = publish(camp.scheduleId, null);
      Test.stopTest();

      Assert.areEqual(first, leftOn);
      Assert.areEqual(second, runNow(onPublished).Schedule__c);
      ElectiveRun__c own = runNow(camp.runId);
      Assert.areEqual(camp.scheduleId, own.Schedule__c);
      Assert.areEqual(1, own.Revision__c.intValue(), 'Not touched');
    }
  }

  // ELECT-2.12: a week published from Manual Build, then from Generated Schedule: the seats' name
  // says the one they are on; unpublished on Manual Build, they go to the Generated draft.
  @IsTest
  static void seatsFollowAWeekPublishedFromTheOtherScreen() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = onPublished(2);
      Database.update(
        new ElectiveRun__c(
          Id = camp.runId,
          Name = 'Chugim · Week 1 · Manual Build'
        ),
        AccessLevel.USER_MODE
      );
      Schedule__c generated = new Schedule__c(
        Program__c = camp.ids.get('Main'),
        Week__c = camp.ids.get('Week 1'),
        Name = 'Generated Schedule',
        Status__c = 'Draft',
        Origin__c = 'Generated'
      );
      Database.insert(generated, AccessLevel.USER_MODE);
      ScheduleDaySaves.write(
        generated.Id,
        new List<ScheduleDaySaves.DaySave>{
          new ScheduleDaySaves.DaySave(
            MONDAY,
            camp.grid(new List<String>{ '1,', '1,' }),
            null
          )
        }
      );

      Test.startTest();
      Id second = published(GeneratedDrafts.lockedToEdit(generated.Id), first);
      ElectiveRun__c run = runNow(camp.runId);
      SchedulePublish.unpublish(ManualDrafts.locked(camp.scheduleId), second);
      Test.stopTest();

      Assert.areEqual(second, run.Schedule__c);
      Assert.areEqual('Chugim · Week 1 · Generated Schedule', run.Name);
      Assert.areEqual(generated.Id, runNow(camp.runId).Schedule__c);
    }
  }

  // ELECT-2.12: another program's published week, and its seats, are its own.
  @IsTest
  static void anotherProgramsSeatsStayWhereTheyAre() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = onPublished(2);
      Id teens = TestData.program(camp.ids.get('Season'), 'Teens').Id;
      Id teensWeek = PublishedTestData.schedule(teens, camp.ids.get('Week 1'))
        .Id;
      Id theirs = anotherRun(camp, teensWeek);

      Test.startTest();
      changeLunch(camp);
      Id second = publish(camp.scheduleId, first);
      Test.stopTest();

      Assert.areEqual(second, runNow(camp.runId).Schedule__c);
      Assert.areEqual(teensWeek, runNow(theirs).Schedule__c);
    }
  }

  // ELECT-2.12, ELECT-5.8: a large camp's save of seats goes on while the week is published again:
  // every seat is written, and the seats say the schedule changed.
  @IsTest
  static void aLargeSaveUnderWayGoesOnToItsEnd() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = onPublished(4);
      ElectiveSeatSaves.rowBound = 5;
      ElectiveBigSave.part = 3;
      ElectiveBigSave.holdInTest = true;
      camp.assign(camp.everyoneInDrama(1));
      ElectiveBigSave save = ElectiveBigSave.held;

      Test.startTest();
      save.execute(null, new List<Object>{ 0 });
      takeChugimOffGroupB(camp);
      Id second = publish(camp.scheduleId, first);
      Decimal saving = runNow(camp.runId).SaveTotal__c;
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
      camp = onPublished(2);
      changeLunch(camp);
    }
    Id second;
    System.runAs(narrowed) {
      Assert.isFalse(Schema.sObjectType.ElectiveRun__c.isAccessible());
      Test.startTest();
      second = publish(camp.scheduleId, first);
      Test.stopTest();
    }
    System.runAs(scheduler) {
      Assert.areEqual(second, runNow(camp.runId).Schedule__c);
    }
  }
}
