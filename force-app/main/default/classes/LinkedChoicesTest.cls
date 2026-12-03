/**
 * The linked choices editor's server side (electives slice E8; repo ADR 0018 choices 38 to 44):
 * where the set sits in the week, each gesture saved, what is refused, and deleting one. Every
 * test acts as a scheduler with only the Shoresh Scheduler permission set and makes its records
 * inside the same runAs; each request is bounded in queries. Names are made up.
 */
@IsTest
private class LinkedChoicesTest {
  private static final Date MONDAY = Date.newInstance(2026, 6, 29);
  private static final String NOT_ON_TUESDAY_LUNCH = 'Chugim isn\'t at Tuesday Lunch on any schedule. Nothing was changed.';

  private static Id save(LinkedChoiceSaves.Edit edit) {
    return LinkedChoicesController.saveLinkedChoice(JSON.serialize(edit));
  }

  /** What the editor showed of a linked choice just made, as its gesture sends it (CORE-6.26). */
  private static void seenAsMade(LinkedChoiceSaves.Edit edit) {
    edit.seenName = 'Drama double';
    edit.seenAppliesTo = 'All';
  }

  private static String refusalOf(LinkedChoiceSaves.Edit edit) {
    try {
      save(edit);
    } catch (AuraHandledException e) {
      return e.getMessage();
    }
    Assert.fail('Refused');
    return null;
  }

  private static LinkedChoice__c saved(Id choiceId) {
    return [
      SELECT
        Name,
        AppliesTo__c,
        SortOrder__c,
        Offering__c,
        ElectiveSet__c,
        (SELECT Weekday__c, TimeBlock__c FROM Times__r ORDER BY Weekday__c),
        (SELECT Division__c, Season__c FROM Coverages__r)
      FROM LinkedChoice__c
      WHERE Id = :choiceId
    ];
  }

  // ---------------------------------------------------------------- where the set sits

  @IsTest
  static void theWeekShowsWhereTheSetSitsOnWorkingSchedules() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();

      Test.startTest();
      Integer before = Limits.getQueries();
      LinkedChoicePlaces.Places places = LinkedChoicesController.linkedChoicePlaces(
        menu.setId
      );
      Integer used = Limits.getQueries() - before;
      Test.stopTest();

      Assert.isTrue(used <= 6, 'The read is bounded: ' + used);
      Assert.isTrue(places.complete);
      List<String> cells = new List<String>();
      for (LinkedChoicePlaces.Cell cell : places.cells) {
        cells.add(
          cell.weekday +
            ' ' +
            (cell.blockId == menu.ids.get('Lunch') ? 'Lunch' : 'Period 1') +
            ' ' +
            cell.divisionIds.size()
        );
        Assert.areEqual(menu.ids.get('Juniors'), cell.divisionIds[0]);
      }
      cells.sort();
      // Not Wednesday: a saved version is not where the set sits now.
      Assert.areEqual(
        new List<String>{
          'Monday Period 1 1',
          'Tuesday Lunch 1',
          'Tuesday Period 1 1'
        },
        cells
      );
    }
  }

  @IsTest
  static void aSeasonTooBigToReadSaysTheWeekIsNotComplete() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      ScheduleDayTexts.partsAtOnce = 1;
      ScheduleDayTexts.queryBudget = 1;

      LinkedChoicePlaces.Places places = LinkedChoicesController.linkedChoicePlaces(
        menu.setId
      );

      Assert.isFalse(places.complete);
      Assert.areEqual(1, places.cells.size(), 'Monday only was read');
      Assert.areEqual(
        'Tuesday',
        LinkedChoicePlaces.weekdayOf(MONDAY.addDays(1))
      );
    }
  }

  // CORE-6.19: a day naming the set that can't be read (here saved by a newer Shoresh) makes the
  // week say it is not complete. Before the shared reader (ScheduleDayTexts) it was left out
  // without a word.
  @IsTest
  static void aDayThatCantBeReadSaysTheWeekIsNotComplete() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      ScheduleDay__c tuesday = [
        SELECT Id
        FROM ScheduleDay__c
        WHERE Date__c = :MONDAY.addDays(1)
        WITH USER_MODE
        LIMIT 1
      ];
      Database.update(
        new ScheduleDay__c(Id = tuesday.Id, GridFormatVersion__c = 99),
        AccessLevel.SYSTEM_MODE
      );
      Test.startTest();
      LinkedChoicePlaces.Places places = LinkedChoicesController.linkedChoicePlaces(
        menu.setId
      );
      Test.stopTest();
      Assert.isFalse(places.complete);
      Assert.areEqual(1, places.cells.size(), 'Monday only was read');
    }
  }

  // ---------------------------------------------------------------- each gesture

  @IsTest
  static void aLinkedChoiceIsMadeByItsFirstPeriodThenChangedGestureByGesture() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      LinkedChoiceSaves.Edit first = new LinkedChoiceSaves.Edit();
      first.offeringId = menu.dramaId;
      first.name = ' Drama double ';
      first.periodsOn.add(menu.period('Monday', 'Period 1'));

      Test.startTest();
      Integer before = Limits.getQueries();
      Id choiceId = save(first);
      Integer madeQueries = Limits.getQueries() - before;

      LinkedChoiceSaves.Edit more = new LinkedChoiceSaves.Edit();
      more.id = choiceId;
      more.periodsOn.add(menu.period('Tuesday', 'Period 1'));
      // Ticked twice is the same as once.
      more.periodsOn.add(menu.period('Monday', 'Period 1'));
      before = Limits.getQueries();
      save(more);
      Integer tickQueries = Limits.getQueries() - before;

      LinkedChoiceSaves.Edit scope = new LinkedChoiceSaves.Edit();
      scope.id = choiceId;
      scope.name = 'Drama twice';
      scope.appliesTo = 'OnlyThese';
      seenAsMade(scope);
      scope.divisionsOn.add(menu.ids.get('Juniors'));
      scope.divisionsOn.add(menu.ids.get('Juniors'));
      save(scope);
      Test.stopTest();

      Assert.isTrue(madeQueries <= 15, 'Made, bounded: ' + madeQueries);
      Assert.isTrue(tickQueries <= 12, 'A tick, bounded: ' + tickQueries);
      LinkedChoice__c choice = saved(choiceId);
      Assert.areEqual('Drama twice', choice.Name);
      Assert.areEqual('OnlyThese', choice.AppliesTo__c);
      Assert.areEqual(1, choice.SortOrder__c);
      Assert.areEqual(menu.setId, choice.ElectiveSet__c);
      Assert.areEqual(menu.dramaId, choice.Offering__c);
      Assert.areEqual(2, choice.Times__r.size());
      Assert.areEqual('Monday', choice.Times__r[0].Weekday__c);
      Assert.areEqual('Tuesday', choice.Times__r[1].Weekday__c);
      Assert.areEqual(1, choice.Coverages__r.size());
      Assert.areEqual(menu.ids.get('Season'), choice.Coverages__r[0].Season__c);
    }
  }

  @IsTest
  static void unTickingRemovesAPeriodOrADivisionAndANewOneGoesAfterTheOthers() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      LinkedChoiceSaves.Edit first = new LinkedChoiceSaves.Edit();
      first.offeringId = menu.dramaId;
      first.name = 'Drama';
      first.appliesTo = 'AllExcept';
      first.periodsOn.add(menu.period('Monday', 'Period 1'));
      first.periodsOn.add(menu.period('Tuesday', 'Lunch'));
      first.divisionsOn.add(menu.ids.get('Juniors'));
      Id choiceId = save(first);

      Test.startTest();
      LinkedChoiceSaves.Edit off = new LinkedChoiceSaves.Edit();
      off.id = choiceId;
      off.periodsOff.add(menu.period('Tuesday', 'Lunch'));
      off.divisionsOff.add(menu.ids.get('Juniors'));
      save(off);
      LinkedChoiceSaves.Edit second = new LinkedChoiceSaves.Edit();
      second.offeringId = menu.dramaId;
      second.name = 'Drama · Tue 9:00';
      second.periodsOn.add(menu.period('Tuesday', 'Period 1'));
      Id secondId = save(second);
      Test.stopTest();

      LinkedChoice__c choice = saved(choiceId);
      Assert.areEqual('AllExcept', choice.AppliesTo__c);
      Assert.areEqual(1, choice.Times__r.size());
      Assert.areEqual(0, choice.Coverages__r.size());
      Assert.areEqual(2, saved(secondId).SortOrder__c);
      Assert.areEqual('All', saved(secondId).AppliesTo__c);
    }
  }

  @IsTest
  static void aLinkedChoiceCanSpanTheWeekend() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      // Week 1 runs to Sunday, with Chugim on Saturday and Sunday (ELECT-4.12: a period ticked is
      // one where the set sits).
      menu.onTheWeekend();
      LinkedChoiceSaves.Edit edit = new LinkedChoiceSaves.Edit();
      edit.offeringId = menu.dramaId;
      edit.name = 'Drama weekend';
      edit.periodsOn.add(menu.period('Saturday', 'Period 1'));
      edit.periodsOn.add(menu.period('Sunday', 'Period 1'));
      Test.startTest();
      Id choiceId = save(edit);
      Test.stopTest();
      List<String> days = new List<String>();
      for (LinkedChoiceTime__c at : saved(choiceId).Times__r) {
        days.add(at.Weekday__c);
      }
      Assert.areEqual(new List<String>{ 'Saturday', 'Sunday' }, days);
    }
  }

  @IsTest
  static void whatCantBeSavedIsRefusedAndNothingIsWritten() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      // Another season's time block, for the last refusal below.
      Camp__c other = ShoreshTestData.camp('Camp Birch');
      ShoreshTestData.fullSeason(other.Id);
      Id elsewhereBlock = ShoreshTestData.lastSeasonIds.get('Period 1');
      Test.startTest();
      LinkedChoiceSaves.Edit blank = new LinkedChoiceSaves.Edit();
      blank.offeringId = menu.dramaId;
      blank.name = '  ';
      blank.periodsOn.add(menu.period('Monday', 'Period 1'));
      Assert.areEqual(
        'Give the linked choice a name: it is what a sheet says to choose it.',
        refusalOf(blank)
      );

      // Saturday is a day like any other (ADR 0022); a day that isn't one is refused.
      LinkedChoiceSaves.Edit funday = new LinkedChoiceSaves.Edit();
      funday.offeringId = menu.dramaId;
      funday.name = 'Drama';
      funday.periodsOn.add(menu.period('Funday', 'Period 1'));
      Assert.areEqual(
        'That time could not be sent. Try again.',
        refusalOf(funday)
          .replaceAll(' For support: [A-Z0-9]{3}-[A-Z0-9]{3}\\.$', '')
      );

      LinkedChoiceSaves.Edit nothing = new LinkedChoiceSaves.Edit();
      Assert.areEqual(
        'That change could not be sent. Try again.',
        refusalOf(nothing)
          .replaceAll(' For support: [A-Z0-9]{3}-[A-Z0-9]{3}\\.$', '')
      );
      LinkedChoiceSaves.Edit odd = new LinkedChoiceSaves.Edit();
      odd.offeringId = menu.dramaId;
      odd.name = 'Drama';
      odd.appliesTo = 'Sometimes';
      Assert.areEqual(
        'That change could not be sent. Try again.',
        refusalOf(odd)
          .replaceAll(' For support: [A-Z0-9]{3}-[A-Z0-9]{3}\\.$', '')
      );

      // Another season's time block: refused (where the set sits, ELECT-4.12; the trigger keeps
      // rows inside the season too), and the linked choice is not made.
      LinkedChoiceSaves.Edit elsewhere = new LinkedChoiceSaves.Edit();
      elsewhere.offeringId = menu.dramaId;
      elsewhere.name = 'Drama';
      LinkedChoiceSaves.Period away = new LinkedChoiceSaves.Period();
      away.weekday = 'Monday';
      away.blockId = elsewhereBlock;
      elsewhere.periodsOn.add(away);
      Assert.isNotNull(refusalOf(elsewhere));

      String garbled;
      try {
        LinkedChoicesController.saveLinkedChoice('{not json');
      } catch (AuraHandledException e) {
        garbled = e.getMessage();
      }
      Test.stopTest();

      Assert.areEqual(
        'That change could not be sent. Try again.',
        garbled.replaceAll(' For support: [A-Z0-9]{3}-[A-Z0-9]{3}\\.$', '')
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM LinkedChoice__c WHERE ElectiveSet__c = :menu.setId]
      );
    }
  }

  // CORE-1.0: a change to a linked choice deleted since is refused in the camp's word for one.
  @IsTest
  static void aLinkedChoiceGoneSinceIsSaidInTheCampsWord() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      CampLabels.TermLabel word = new CampLabels.TermLabel();
      word.term = 'LinkedChoice';
      word.singular = 'Double';
      word.plural = 'Doubles';
      word.seen = 'Linked choice / Linked choices';
      SeasonSetupController.saveCampLabels(
        [SELECT Camp__c FROM Season__c WHERE Id = :menu.ids.get('Season')]
        .Camp__c,
        new List<CampLabels.TermLabel>{ word }
      );
      LinkedChoiceSaves.Edit first = new LinkedChoiceSaves.Edit();
      first.offeringId = menu.dramaId;
      first.name = 'Drama';
      first.periodsOn.add(menu.period('Monday', 'Period 1'));
      Id choiceId = save(first);
      SeasonSetupController.deleteRecord(choiceId);
      LinkedChoiceSaves.Edit rename = new LinkedChoiceSaves.Edit();
      rename.id = choiceId;
      rename.name = 'Drama double';
      Test.startTest();
      String said = refusalOf(rename);
      Test.stopTest();
      Assert.areEqual('That Double is no longer there. Reload the page.', said);
    }
  }

  @IsTest
  static void aLinkedChoiceIsDeletedWithItsPeriodsAndDivisions() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      LinkedChoiceSaves.Edit first = new LinkedChoiceSaves.Edit();
      first.offeringId = menu.dramaId;
      first.name = 'Drama';
      first.appliesTo = 'OnlyThese';
      first.periodsOn.add(menu.period('Monday', 'Period 1'));
      first.divisionsOn.add(menu.ids.get('Juniors'));
      Id choiceId = save(first);

      Test.startTest();
      SeasonSetupController.deleteRecord(choiceId);
      Test.stopTest();

      Assert.areEqual(
        0,
        [SELECT COUNT() FROM LinkedChoice__c WHERE Id = :choiceId]
      );
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM LinkedChoiceTime__c
          WHERE LinkedChoice__c = :choiceId
        ]
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Coverage__c WHERE LinkedChoice__c = :choiceId]
      );
    }
  }

  // ---------------------------------------------------------------- one check for every door

  // ELECT-4.12: the screen's save refuses what the editor doesn't offer, as an AI's does: a
  // period where the set isn't, a division it isn't placed for, divisions while it applies to
  // All, and a name longer than the field. Before, only the AI refused them: the screen saved a
  // period or division the set has nowhere, and a long name ended in "Something typed is too
  // long" instead of the AI's words.
  @IsTest
  static void theScreensSaveRefusesWhatTheEditorDoesntOfferInTheAisWords() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Division__c seniors = ShoreshTestData.division(
        menu.ids.get('Main'),
        'Seniors'
      );
      Test.startTest();
      LinkedChoiceSaves.Edit friday = new LinkedChoiceSaves.Edit();
      friday.offeringId = menu.dramaId;
      friday.name = 'Drama';
      friday.periodsOn.add(menu.period('Friday', 'Period 1'));
      String fridaySaid = refusalOf(friday);

      LinkedChoiceSaves.Edit notPlaced = new LinkedChoiceSaves.Edit();
      notPlaced.offeringId = menu.dramaId;
      notPlaced.name = 'Drama';
      notPlaced.appliesTo = 'OnlyThese';
      notPlaced.periodsOn.add(menu.period('Monday', 'Period 1'));
      notPlaced.divisionsOn.add(seniors.Id);
      String seniorsSaid = refusalOf(notPlaced);

      LinkedChoiceSaves.Edit whileAll = new LinkedChoiceSaves.Edit();
      whileAll.offeringId = menu.dramaId;
      whileAll.name = 'Drama';
      whileAll.periodsOn.add(menu.period('Monday', 'Period 1'));
      whileAll.divisionsOn.add(menu.ids.get('Juniors'));
      String allSaid = refusalOf(whileAll);

      LinkedChoiceSaves.Edit tooLong = new LinkedChoiceSaves.Edit();
      tooLong.offeringId = menu.dramaId;
      tooLong.name = 'x'.repeat(81);
      tooLong.periodsOn.add(menu.period('Monday', 'Period 1'));
      String longSaid = refusalOf(tooLong);
      List<Object> aiLong = LinkedChoicesMenu.sent(
        new AgentMakeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'activity' => 'Drama',
            'name' => 'x'.repeat(81),
            'times' => LinkedChoicesMenu.periods('Monday', 'Period 1')
          }
        )
      );
      Test.stopTest();

      Assert.areEqual(
        'Chugim isn\'t at Friday Period 1 on any schedule. Nothing was changed.',
        fridaySaid
      );
      Assert.areEqual(
        'Chugim has no division "Seniors" to choose here. Nothing was changed.',
        seniorsSaid
      );
      Assert.areEqual(
        'It applies to All, so it names no divisions. Nothing was changed.',
        allSaid
      );
      Assert.areEqual(
        '"' +
          'x'.repeat(80) +
          '…" is longer than 80 characters. Nothing was changed.',
        longSaid
      );
      // The same words through an AI's make_linked_choice.
      Assert.areEqual(400, aiLong[0]);
      Assert.areEqual(longSaid, aiLong[1]);
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM LinkedChoice__c WHERE ElectiveSet__c = :menu.setId]
      );
    }
  }

  /**
   * "Drama", Only these, Juniors, with Tuesday's Lunch, then Chugim taken off Tuesday's Lunch: the
   * linked choice still has the period where the set no longer sits.
   */
  private static Id dramaLeftOnTuesdayLunch(LinkedChoicesMenu menu) {
    LinkedChoiceSaves.Edit first = new LinkedChoiceSaves.Edit();
    first.offeringId = menu.dramaId;
    first.name = 'Drama';
    first.appliesTo = 'OnlyThese';
    first.periodsOn.add(menu.period('Tuesday', 'Lunch'));
    first.divisionsOn.add(menu.ids.get('Juniors'));
    Id choiceId = save(first);
    ScheduleDaySaves.write(
      menu.manualId,
      new List<ScheduleDaySaves.DaySave>{
        new ScheduleDaySaves.DaySave(
          Date.newInstance(2026, 6, 30),
          menu.grid(new List<String>{ '1,', ',' }),
          1
        )
      }
    );
    return choiceId;
  }

  // ELECT-4.12: a period or division the linked choice already has is never refused, though the
  // set has gone from it, and unticking is never refused. Once unticked and saved, a period where
  // the set no longer sits may be ticked back only when the editor sends it as seen held (ADR
  // 0018 choice 42: a mis-clicked untick stays fixable while the details are open).
  @IsTest
  static void onTheScreenAPeriodSeenHeldMayBeTickedBackAndOnlyThen() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Id choiceId = dramaLeftOnTuesdayLunch(menu);
      Test.startTest();
      LinkedChoiceSaves.Edit again = new LinkedChoiceSaves.Edit();
      again.id = choiceId;
      again.periodsOn.add(menu.period('Tuesday', 'Lunch'));
      again.periodsOn.add(menu.period('Monday', 'Period 1'));
      again.divisionsOn.add(menu.ids.get('Juniors'));
      save(again);
      LinkedChoiceSaves.Edit off = new LinkedChoiceSaves.Edit();
      off.id = choiceId;
      off.periodsOff.add(menu.period('Tuesday', 'Lunch'));
      off.periodsOff.add(menu.period('Friday', 'Period 1'));
      save(off);
      LinkedChoiceSaves.Edit unseen = new LinkedChoiceSaves.Edit();
      unseen.id = choiceId;
      unseen.periodsOn.add(menu.period('Tuesday', 'Lunch'));
      String unseenSaid = refusalOf(unseen);
      Integer afterUnseen = saved(choiceId).Times__r.size();
      LinkedChoiceSaves.Edit back = new LinkedChoiceSaves.Edit();
      back.id = choiceId;
      back.periodsOn.add(menu.period('Tuesday', 'Lunch'));
      back.seenPeriods.add(menu.period('Tuesday', 'Lunch'));
      save(back);
      Test.stopTest();

      Assert.areEqual(NOT_ON_TUESDAY_LUNCH, unseenSaid);
      Assert.areEqual(1, afterUnseen, 'Monday only, once unticked');
      LinkedChoice__c choice = saved(choiceId);
      Assert.areEqual(2, choice.Times__r.size(), 'Ticked back');
      Assert.areEqual(1, choice.Coverages__r.size());
    }
  }

  // ELECT-4.12: the same rule through an AI's change_linked_choice: a period where the set no
  // longer sits is ticked back only with the times it read it holding (seen.times).
  @IsTest
  static void throughAnAiAPeriodSeenHeldMayBeTickedBackAndOnlyThen() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      Id choiceId = dramaLeftOnTuesdayLunch(menu);
      Test.startTest();
      List<Object> untick = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'name' => 'Drama',
            'times_off' => LinkedChoicesMenu.periods('Tuesday', 'Lunch')
          }
        )
      );
      List<Object> unseen = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'name' => 'Drama',
            'times_on' => LinkedChoicesMenu.periods('Tuesday', 'Lunch')
          }
        )
      );
      List<Object> seen = LinkedChoicesMenu.sent(
        new AgentChangeLinkedChoice(),
        menu.at(
          new Map<String, Object>{
            'name' => 'Drama',
            'times_on' => LinkedChoicesMenu.periods('Tuesday', 'Lunch'),
            'seen' => new Map<String, Object>{
              'times' => LinkedChoicesMenu.periods('Tuesday', 'Lunch')
            }
          }
        )
      );
      Test.stopTest();

      Assert.areEqual(200, untick[0], String.valueOf(untick[1]));
      Assert.areEqual(400, unseen[0]);
      Assert.areEqual(NOT_ON_TUESDAY_LUNCH, unseen[1]);
      Assert.areEqual(200, seen[0], String.valueOf(seen[1]));
      Assert.areEqual(1, saved(choiceId).Times__r.size(), 'Ticked back');
    }
  }
}
