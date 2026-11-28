/**
 * The week after a save (SlotSaves.weekAfter), on Generated Schedule, as a scheduler with the
 * Shoresh Scheduler permission set: a Lock and a hand edit answer with the week exactly as the
 * Schedules page and opening the week show it, names as saved (an activity renamed since keeps
 * its saved name, as on opening; an activity deleted since is marked so, as on opening), and
 * working it out reads no setup. Camp and helpers:
 * GeneratedTestData (Group A, Group B, Group C; Period 1 with Flagpole, Period 2 with Gym games
 * after the first Generate, Lunch with Rest for Group C on Mondays). Synthetic camp.
 */
@IsTest
private class SlotSavesWeekAfterTest {
  /** The first Generate of Week 1, then Gym games renamed in setup. */
  private static Id generatedThenRenamed(Map<String, Id> ids) {
    Id draftId = GeneratedTestData.generated();
    Database.update(
      new Activity__c(Id = ids.get('Gym games'), Name = 'Court games'),
      AccessLevel.SYSTEM_MODE
    );
    return draftId;
  }

  private static String revisionNow(Id draftId) {
    return WeekTickets.stamp(ScheduleDays.read(draftId));
  }

  /** What the week's Monday shows for an activity, or null when it shows none. */
  private static ScheduleViews.Ref mondayRef(
    ScheduleViews.ScheduleView week,
    Id activityId
  ) {
    for (ScheduleViews.Ref ref : week.days[0].items) {
      if (ManualBuildNamesNow.idOf(ref.id) == activityId) {
        return ref;
      }
    }
    return null;
  }

  /** The name the week's Monday shows for Gym games. */
  private static String mondayName(
    ScheduleViews.ScheduleView week,
    Id activityId
  ) {
    ScheduleViews.Ref ref = mondayRef(week, activityId);
    return ref == null ? null : ref.name;
  }

  /** Swim by hand in Group A's Monday Lunch (Open after the first Generate). */
  private static SlotEdits.Edit swimInGroupALunch(Map<String, Id> ids) {
    SlotRunsTestData.useBlocks(
      new List<Id>{ ids.get('Period 1'), ids.get('Period 2'), ids.get('Lunch') }
    );
    return SlotRunsTestData.edit(
      SlotRunsTestData.at(
        GeneratedTestData.MONDAY,
        ids.get('Group A'),
        ids.get('Lunch')
      ),
      new List<String>{ '' },
      new List<String>{ GeneratedTestData.a('Swim') }
    );
  }

  /** How many kinds of record the week's days point at: each is looked up with one query. */
  private static Integer kindsIn(ScheduleViews.ScheduleView week) {
    Set<Schema.SObjectType> kinds = new Set<Schema.SObjectType>();
    for (ScheduleViews.DayView day : week.days) {
      List<ScheduleViews.Ref> refs = new List<ScheduleViews.Ref>(day.blocks);
      refs.addAll(day.groups);
      refs.addAll(day.items);
      for (ScheduleViews.Ref ref : refs) {
        Id recordId = ManualBuildNamesNow.idOf(ref.id);
        if (recordId != null) {
          kinds.add(recordId.getSObjectType());
        }
      }
    }
    return kinds.size();
  }

  @IsTest
  static void aLockAnswersWithTheWeekAsOpeningAndTheSchedulesPageShowIt() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id draftId = generatedThenRenamed(ids);
      GeneratedWeek.LockChange cell = new GeneratedWeek.LockChange();
      cell.action = GeneratedWeek.LOCK;
      cell.dateValue = GeneratedTestData.MONDAY;
      cell.groupId = ids.get('Group A');
      cell.blockId = ids.get('Period 2');
      String seen = revisionNow(draftId);
      Test.startTest();
      GeneratedWeek.Locked locked = GeneratedScheduleController.setLocks(
        draftId,
        new List<GeneratedWeek.LockChange>{ cell },
        seen
      );
      Integer before = Limits.getQueries();
      ScheduleViews.ScheduleView week = SlotSaves.weekAfter(draftId, null);
      Integer weekQueries = Limits.getQueries() - before;
      ScheduleViews.ScheduleView page = ScheduleViews.open(draftId);
      GeneratedInputs.Inputs opened = GeneratedTestData.inputs();
      Test.stopTest();
      Assert.isFalse(locked.conflict);
      Assert.areEqual(JSON.serialize(page), JSON.serialize(locked.schedule));
      Assert.areEqual(
        JSON.serialize(opened.days),
        JSON.serialize(locked.schedule.days)
      );
      Assert.areEqual(opened.revision, locked.revision);
      Assert.areEqual(
        'Gym games',
        mondayName(locked.schedule, ids.get('Gym games'))
      );
      // Reads no setup: the schedule, its days, and one look-up per kind of record they name.
      Integer most = 2 + kindsIn(week);
      Assert.isTrue(
        weekQueries <= most,
        'The week after a Lock used ' +
          weekQueries +
          ' queries (at most ' +
          most +
          ')'
      );
    }
  }

  @IsTest
  static void aHandEditAnswersWithTheWeekAsOpeningAndTheSchedulesPageShowIt() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id draftId = generatedThenRenamed(ids);
      SlotEdits.Edit swim = swimInGroupALunch(ids);
      String seen = revisionNow(draftId);
      Test.startTest();
      SlotEdits.Result edited = GeneratedTestData.handEdits(
        draftId,
        new List<SlotEdits.Edit>{ swim },
        seen
      );
      ScheduleViews.ScheduleView page = ScheduleViews.open(draftId);
      GeneratedInputs.Inputs opened = GeneratedTestData.inputs();
      Test.stopTest();
      Assert.isTrue(edited.conflicts.isEmpty());
      Assert.areEqual(JSON.serialize(page), JSON.serialize(edited.schedule));
      Assert.areEqual(
        JSON.serialize(opened.days),
        JSON.serialize(edited.schedule.days)
      );
      Assert.areEqual(opened.revision, edited.revision);
      Assert.areEqual(
        'Gym games',
        mondayName(edited.schedule, ids.get('Gym games'))
      );
    }
  }

  @IsTest
  static void aHandEditShowsDeletedSinceAsOpeningTheWeekAndTheSchedulesPageDo() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      // Gym games (in every group's Monday Period 2 after the first Generate) is deleted.
      Database.delete(
        new Activity__c(Id = ids.get('Gym games')),
        AccessLevel.SYSTEM_MODE
      );
      SlotEdits.Edit swim = swimInGroupALunch(ids);
      String seen = revisionNow(draftId);
      Test.startTest();
      SlotEdits.Result edited = GeneratedTestData.handEdits(
        draftId,
        new List<SlotEdits.Edit>{ swim },
        seen
      );
      ScheduleViews.ScheduleView page = ScheduleViews.open(draftId);
      GeneratedInputs.Inputs opened = GeneratedTestData.inputs();
      Test.stopTest();
      Assert.isTrue(edited.conflicts.isEmpty());
      // Marked deleted since, under the name it was saved with, as on opening the week...
      ScheduleViews.Ref gym = mondayRef(edited.schedule, ids.get('Gym games'));
      Assert.isTrue(gym.gone);
      Assert.areEqual('Gym games', gym.name);
      Assert.isFalse(mondayRef(edited.schedule, ids.get('Swim')).gone);
      Assert.areEqual(
        JSON.serialize(opened.days),
        JSON.serialize(edited.schedule.days)
      );
      // ...and on the Schedules page.
      Assert.areEqual(JSON.serialize(page), JSON.serialize(edited.schedule));
    }
  }
}
