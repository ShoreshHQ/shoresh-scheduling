/**
 * Apply to other weeks in a season with named days (WEEK-6.19) and Generated Schedule's Copy from
 * another week (WEEK-6.20), both Greg 2026-12-05 ("copy a previous week for a camp that doesn't
 * add groups ... so that if they want the exact same week they can have it"), as a scheduler with
 * the Shoresh Scheduler permission set. WeekApplyTestData's synthetic camp with its days named,
 * not numbered: Group A and Group B (Juniors), Group C (Seniors); Period 1, Period 2, Lunch; Main
 * runs Monday to Thursday.
 */
@IsTest
private class WeekApplyWeeklyTest {
  private static final Date W3 = WeekApplyTestData.W2 + 7;

  /** The camp, its days named (an ordinary weekly season). */
  private static void weeklyCamp() {
    WeekApplyTestData.camp();
    Database.update(
      new Season__c(
        Id = WeekApplyTestData.ids.get('Season'),
        NumberedDays__c = false
      ),
      AccessLevel.SYSTEM_MODE
    );
    DayWords.forgetSeasons();
  }

  /** Week 1's Generated Schedule: Swim for Group A Monday Period 2, Soccer for Group B Wednesday Period 1. */
  private static Id weekOne() {
    Id source = WeekApplyTestData.generatedDraft('Week 1');
    WeekApplyTestData.put(
      source,
      WeekApplyTestData.W1,
      new List<String>{ 'Swim', 'Group A', 'Period 2' }
    );
    WeekApplyTestData.put(
      source,
      WeekApplyTestData.W1 + 2,
      new List<String>{ 'Soccer', 'Group B', 'Period 1' }
    );
    return source;
  }

  /** The preview, then the copy, as the screen's Copy from another week makes them. */
  private static WeekApply.Outcome copied(Id sourceId, String week) {
    WeekApply.Outcome preview = WeekApplyController.previewApply(
      sourceId,
      WeekApplyTestData.ids.get(week),
      null
    );
    return WeekApplyController.applyToWeek(
      sourceId,
      WeekApplyTestData.ids.get(week),
      preview.seen
    );
  }

  private static Id generatedOf(String week) {
    return WeekApplyTestData.drafts(week, 'Generated')[0].Id;
  }

  // WEEK-6.19 (Greg 2026-12-05): in a season with named days, Generated Schedule's Apply goes by
  // weekday, Monday onto Monday, and what it fills is locked so a Rebuild keeps it.
  @IsTest
  static void aNamedDaysSeasonsGeneratedWeekGoesOnByWeekdayLocked() {
    System.runAs(ShoreshTestData.scheduler()) {
      weeklyCamp();
      Id source = weekOne();
      Test.startTest();
      WeekApply.Outcome done = WeekApplyTestData.applied(source, 'Week 2');
      Test.stopTest();
      Assert.isTrue(done.applied);
      Assert.isTrue(done.startsDraft);
      Assert.areEqual(2, done.cellsChanging);
      Id target = generatedOf('Week 2');
      List<String> monday = new List<String>{ 'Group A', 'Period 2' };
      List<String> wednesday = new List<String>{ 'Group B', 'Period 1' };
      Assert.areEqual(
        WeekApplyTestData.a('Swim'),
        WeekApplyTestData.slot(target, WeekApplyTestData.W2, monday)
      );
      Assert.areEqual(
        WeekApplyTestData.a('Soccer'),
        WeekApplyTestData.slot(target, WeekApplyTestData.W2 + 2, wednesday)
      );
      Assert.isTrue(
        WeekApplyTestData.isLocked(target, WeekApplyTestData.W2, monday)
      );
      Assert.isTrue(
        WeekApplyTestData.isLocked(target, WeekApplyTestData.W2 + 2, wednesday)
      );
    }
  }

  // WEEK-6.19: Manual Build's Apply stays a numbered-days season's (WEEK-6.2), refused with
  // nothing changed.
  @IsTest
  static void aNamedDaysSeasonsManualBuildIsStillRefused() {
    System.runAs(ShoreshTestData.scheduler()) {
      weeklyCamp();
      Id source = WeekApplyTestData.manualDraft('Week 1');
      Test.startTest();
      try {
        WeekApplyController.previewApply(
          source,
          WeekApplyTestData.ids.get('Week 2'),
          null
        );
        Assert.fail('Expected a refusal');
      } catch (AuraHandledException e) {
        Assert.isTrue(e.getMessage().contains('numbered days'), e.getMessage());
      }
      Test.stopTest();
      Assert.isTrue(WeekApplyTestData.drafts('Week 2', 'Manual').isEmpty());
    }
  }

  // WEEK-6.20 (Greg 2026-12-05): another week's published schedule copied onto the week shown:
  // nothing changes until the copy, then that week is the same, its cells locked, and the
  // published week stays as published.
  @IsTest
  static void aPublishedScheduleIsCopiedOntoTheWeekShownOnlyOnceAsked() {
    System.runAs(ShoreshTestData.scheduler()) {
      weeklyCamp();
      Id source = weekOne();
      SchedulePublish.Result published = GeneratedScheduleController.publish(
        source,
        WeekTickets.stamp(ScheduleDays.read(source)),
        null
      );
      // Week 1's draft changes after it was published: the copy is of what was published.
      WeekApplyTestData.put(
        source,
        WeekApplyTestData.W1,
        new List<String>{ 'Soccer', 'Group C', 'Period 1' }
      );
      Id target = WeekApplyTestData.generatedDraft('Week 2');
      WeekApplyTestData.put(
        target,
        WeekApplyTestData.W2,
        new List<String>{ 'Soccer', 'Group A', 'Period 1' }
      );
      Test.startTest();
      WeekApply.Outcome preview = WeekApplyController.previewApply(
        published.published.id,
        WeekApplyTestData.ids.get('Week 2'),
        null
      );
      Assert.areEqual(3, preview.cellsChanging);
      Assert.areEqual(
        WeekApplyTestData.a('Soccer'),
        WeekApplyTestData.slot(
          target,
          WeekApplyTestData.W2,
          new List<String>{ 'Group A', 'Period 1' }
        ),
        'Nothing changes before the copy'
      );
      WeekApply.Outcome done = WeekApplyController.applyToWeek(
        published.published.id,
        WeekApplyTestData.ids.get('Week 2'),
        preview.seen
      );
      Test.stopTest();
      Assert.isTrue(done.applied);
      Assert.areEqual(
        '',
        WeekApplyTestData.slot(
          target,
          WeekApplyTestData.W2,
          new List<String>{ 'Group A', 'Period 1' }
        ),
        'What the published week lacks comes off'
      );
      Assert.areEqual(
        WeekApplyTestData.a('Swim'),
        WeekApplyTestData.slot(
          target,
          WeekApplyTestData.W2,
          new List<String>{ 'Group A', 'Period 2' }
        )
      );
      Assert.areEqual(
        '',
        WeekApplyTestData.slot(
          target,
          WeekApplyTestData.W2,
          new List<String>{ 'Group C', 'Period 1' }
        ),
        'Only what was published is copied'
      );
      Assert.isTrue(
        WeekApplyTestData.isLocked(
          target,
          WeekApplyTestData.W2 + 2,
          new List<String>{ 'Group B', 'Period 1' }
        )
      );
      Assert.areEqual(
        published.published.id,
        SchedulePublish.publishedOf(
            WeekApplyTestData.ids.get('Main'),
            WeekApplyTestData.ids.get('Week 1')
          )
          .Id,
        'Week 1 stays published'
      );
    }
  }

  // WEEK-6.20: a version copied: a locked cell of the week shown is never overwritten (listed),
  // and the week's draft is kept in its Versions first.
  @IsTest
  static void aVersionIsCopiedKeepingLocksAndTheWeekFirst() {
    System.runAs(ShoreshTestData.scheduler()) {
      weeklyCamp();
      Id source = weekOne();
      Id version = GeneratedScheduleController.saveVersion(source, 'Week one');
      Id target = WeekApplyTestData.generatedDraft('Week 2');
      WeekApplyTestData.put(
        target,
        WeekApplyTestData.W2,
        new List<String>{ 'Soccer', 'Group A', 'Period 2', 'lock' }
      );
      Test.startTest();
      WeekApply.Outcome done = copied(version, 'Week 2');
      Test.stopTest();
      Assert.isTrue(done.applied);
      Assert.areEqual(1, done.keptLocked.size(), String.valueOf(done));
      Assert.isTrue(done.keptLocked[0].startsWith('Soccer · Group A · Monday'));
      Assert.areEqual(
        WeekApplyTestData.a('Soccer'),
        WeekApplyTestData.slot(
          target,
          WeekApplyTestData.W2,
          new List<String>{ 'Group A', 'Period 2' }
        )
      );
      Assert.areEqual(
        WeekApplyTestData.a('Soccer'),
        WeekApplyTestData.slot(
          target,
          WeekApplyTestData.W2 + 2,
          new List<String>{ 'Group B', 'Period 1' }
        )
      );
      Assert.areEqual(
        1,
        [
          SELECT COUNT()
          FROM Schedule__c
          WHERE
            Status__c = 'Version'
            AND Week__c = :WeekApplyTestData.ids.get('Week 2')
            AND Name = :WeekApply.versionName('Week 1')
          WITH SYSTEM_MODE
        ]
      );
    }
  }

  // WEEK-6.20: a cell the week already had the same as the source is locked too, without counting
  // as a change, so a Rebuild keeps the whole repeated week, not only what the copy changed.
  @IsTest
  static void aCellAlreadyTheSameIsLockedTooWithoutCountingAsAChange() {
    System.runAs(ShoreshTestData.scheduler()) {
      weeklyCamp();
      Id source = weekOne();
      Id target = WeekApplyTestData.generatedDraft('Week 2');
      List<String> same = new List<String>{ 'Group A', 'Period 2' };
      WeekApplyTestData.put(
        target,
        WeekApplyTestData.W2,
        new List<String>{ 'Swim', 'Group A', 'Period 2' }
      );
      Assert.isFalse(
        WeekApplyTestData.isLocked(target, WeekApplyTestData.W2, same)
      );
      Test.startTest();
      WeekApply.Outcome done = copied(source, 'Week 2');
      Test.stopTest();
      Assert.areEqual(1, done.cellsChanging, 'Only Soccer on Wednesday');
      Assert.areEqual(
        WeekApplyTestData.a('Swim'),
        WeekApplyTestData.slot(target, WeekApplyTestData.W2, same)
      );
      Assert.isTrue(
        WeekApplyTestData.isLocked(target, WeekApplyTestData.W2, same)
      );
    }
  }

  // WEEK-6.20: an activity not running that week stays Open and is listed in the camp's words,
  // never guessed into another cell; copying a week again changes nothing.
  @IsTest
  static void anActivityNotRunningThatWeekStaysOpenAndIsListed() {
    System.runAs(ShoreshTestData.scheduler()) {
      weeklyCamp();
      Id source = weekOne();
      Database.insert(
        new WeekException__c(
          Week__c = WeekApplyTestData.ids.get('Week 2'),
          Activity__c = WeekApplyTestData.ids.get('Swim')
        ),
        AccessLevel.SYSTEM_MODE
      );
      Test.startTest();
      WeekApply.Outcome done = copied(source, 'Week 2');
      WeekApply.Outcome again = WeekApplyController.previewApply(
        source,
        WeekApplyTestData.ids.get('Week 2'),
        null
      );
      Test.stopTest();
      Assert.isTrue(
        done.leftOut.contains('Swim · Group A · Monday: not running this week'),
        String.valueOf(done.leftOut)
      );
      Id target = generatedOf('Week 2');
      Assert.areEqual(
        '',
        WeekApplyTestData.slot(
          target,
          WeekApplyTestData.W2,
          new List<String>{ 'Group A', 'Period 2' }
        )
      );
      Assert.areEqual(0, again.cellsChanging, 'Same inputs, same result');
    }
  }

  // WEEK-6.20: the list offers the other weeks' Generated Schedule, each published schedule and
  // the versions, none of the week's own (bringing one back is Restore); a version of the week
  // itself is refused.
  @IsTest
  static void theListOffersOtherWeeksOnlyAndTheWeeksOwnIsRefused() {
    System.runAs(ShoreshTestData.scheduler()) {
      weeklyCamp();
      Id source = weekOne();
      Id target = WeekApplyTestData.generatedDraft('Week 2');
      Id own = GeneratedScheduleController.saveVersion(target, 'Mine');
      Id other = GeneratedScheduleController.saveVersion(source, 'Theirs');
      WeekApplyTestData.manualDraft('Week 3');
      Test.startTest();
      Integer before = Limits.getQueries();
      List<ManualBuildViews.WeekSource> sources = WeekApplyController.getWeekSources(
        WeekApplyTestData.ids.get('Main'),
        WeekApplyTestData.ids.get('Week 2')
      );
      Integer used = Limits.getQueries() - before;
      Set<Id> listed = new Set<Id>();
      for (ManualBuildViews.WeekSource s : sources) {
        listed.add(s.id);
      }
      try {
        WeekApplyController.previewApply(
          own,
          WeekApplyTestData.ids.get('Week 2'),
          null
        );
        Assert.fail('Expected a refusal');
      } catch (AuraHandledException e) {
        Assert.isTrue(e.getMessage().contains('itself'), e.getMessage());
      }
      Test.stopTest();
      Assert.areEqual(new Set<Id>{ source, other }, listed);
      Assert.isTrue(used <= 3, 'Listed in ' + used + ' queries');
    }
  }

  // WEEK-6.20: someone without access to schedules is told the list couldn't be read, never
  // shown an empty one.
  @IsTest
  static void anOutsiderIsRefusedTheList() {
    User outsider = ShoreshTestData.outsider();
    System.runAs(ShoreshTestData.scheduler()) {
      weeklyCamp();
      weekOne();
    }
    System.runAs(outsider) {
      Test.startTest();
      try {
        WeekApplyController.getWeekSources(
          WeekApplyTestData.ids.get('Main'),
          WeekApplyTestData.ids.get('Week 2')
        );
        Assert.fail('Expected a refusal');
      } catch (AuraHandledException e) {
        Assert.isNotNull(e.getMessage());
      }
      Test.stopTest();
    }
  }
}
