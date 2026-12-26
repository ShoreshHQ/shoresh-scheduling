@IsTest
private class WeekExceptionsTest {
  private static Map<String, Id> groupIds(Id seasonId) {
    Map<String, Id> result = new Map<String, Id>();
    for (Group__c grp : [
      SELECT Id, Name
      FROM Group__c
      WHERE Division__r.Program__r.Season__c = :seasonId
      WITH SYSTEM_MODE
    ]) {
      result.put(grp.Name, grp.Id);
    }
    return result;
  }

  private static Id weekId(Id seasonId, Integer position) {
    return [
      SELECT Id
      FROM Week__c
      WHERE Season__c = :seasonId AND SortOrder__c = :position
      WITH SYSTEM_MODE
    ]
    .Id;
  }

  // CLOSE-1.1
  @IsTest
  static void marksAreAddedAndClearedTogether() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow');
      Season__c season = TestData.fullSeason(camp.Id);
      Map<String, Id> groups = groupIds(season.Id);
      WeekException__c existing = [
        SELECT Id
        FROM WeekException__c
        WITH SYSTEM_MODE
        LIMIT 1
      ];

      TestData.saveWeekExceptions(
        new List<WeekException__c>{
          new WeekException__c(
            Week__c = weekId(season.Id, 1),
            Group__c = groups.get('Group B')
          ),
          new WeekException__c(
            Week__c = weekId(season.Id, 2),
            Group__c = groups.get('Group B')
          )
        },
        new List<Id>{ existing.Id }
      );

      List<WeekException__c> now = [
        SELECT Group__r.Name, Week__r.SortOrder__c
        FROM WeekException__c
        WITH SYSTEM_MODE
        ORDER BY Week__r.SortOrder__c
      ];
      Assert.areEqual(2, now.size());
      Assert.areEqual('Group B', now[0].Group__r.Name);
      Assert.areEqual(1, now[0].Week__r.SortOrder__c);
      Assert.areEqual(2, now[1].Week__r.SortOrder__c);
    }
  }

  @IsTest
  static void aRefusedMarkLeavesEverythingAsItWas() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow');
      Season__c season = TestData.fullSeason(camp.Id);
      Season__c other = TestData.season(camp.Id, 'Other');
      Week__c otherWeek = TestData.weeks(other.Id, 1)[0];
      WeekException__c existing = [
        SELECT Id
        FROM WeekException__c
        WITH SYSTEM_MODE
        LIMIT 1
      ];
      try {
        TestData.saveWeekExceptions(
          new List<WeekException__c>{
            new WeekException__c(
              Week__c = otherWeek.Id,
              Group__c = groupIds(season.Id).get('Group A')
            )
          },
          new List<Id>{ existing.Id }
        );
        Assert.fail('A group from another season is refused');
      } catch (AuraHandledException e) {
        Assert.areEqual(
          'This group belongs to a different season than the week.',
          e.getMessage()
        );
      }
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM WeekException__c WITH SYSTEM_MODE],
        'The mark that was to be cleared is still there'
      );
    }
  }

  @IsTest
  static void onlyWeekExceptionsCanBeCleared() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow');
      Season__c season = TestData.fullSeason(camp.Id);
      try {
        TestData.saveWeekExceptions(null, new List<Id>{ season.Id });
        Assert.fail('A season is not a week exception');
      } catch (AuraHandledException e) {
        Assert.areEqual('These screens can\'t delete that.', e.getMessage());
      }
      Assert.areEqual(1, [SELECT COUNT() FROM Season__c WITH SYSTEM_MODE]);
    }
  }

  private static Integer marksLeft() {
    return [SELECT COUNT() FROM WeekException__c WITH SYSTEM_MODE];
  }

  @IsTest
  static void deletingAGroupClearsItsOwnUntickedWeeks() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow');
      Season__c season = TestData.fullSeason(camp.Id);
      Map<String, Id> groups = groupIds(season.Id);
      TestData.saveWeekExceptions(
        new List<WeekException__c>{
          new WeekException__c(
            Week__c = weekId(season.Id, 1),
            Group__c = groups.get('Group A')
          ),
          new WeekException__c(
            Week__c = weekId(season.Id, 2),
            Group__c = groups.get('Group B')
          )
        },
        null
      );
      SeasonSetupController.deleteRecord(groups.get('Group A'));
      Assert.isFalse(groupIds(season.Id).containsKey('Group A'));
      Assert.areEqual(1, marksLeft(), 'Only Group B\'s week is left');
    }
  }

  @IsTest
  static void deletingADivisionOrProgramClearsItsGroupsUntickedWeeks() {
    System.runAs(TestData.scheduler()) {
      Season__c first = TestData.fullSeason(TestData.camp('Camp Willow').Id);
      Season__c second = TestData.fullSeason(TestData.camp('Camp Birch').Id);
      Assert.areEqual(2, marksLeft());
      Division__c division = [
        SELECT Id
        FROM Division__c
        WHERE Program__r.Season__c = :first.Id
        WITH SYSTEM_MODE
      ];
      SeasonSetupController.deleteRecord(division.Id);
      Assert.areEqual(1, marksLeft());
      Program__c program = [
        SELECT Id
        FROM Program__c
        WHERE Season__c = :second.Id
        WITH SYSTEM_MODE
      ];
      SeasonSetupController.deleteRecord(program.Id);
      Assert.areEqual(0, marksLeft());
      Assert.areEqual(0, [SELECT COUNT() FROM Group__c WITH SYSTEM_MODE]);
    }
  }

  @IsTest
  static void aRefusedDeleteKeepsTheUntickedWeeks() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow');
      Season__c season = TestData.fullSeason(camp.Id);
      // Swim is open only to Group A, which has Week 3 unticked.
      TestData.placesAndActivities(season.Id);
      try {
        SeasonSetupController.deleteRecord(groupIds(season.Id).get('Group A'));
        Assert.fail('A group in who can do it is kept');
      } catch (AuraHandledException e) {
        Assert.isTrue(e.getMessage().contains('"Who can do it" for "Swim"'));
      }
      Assert.isTrue(groupIds(season.Id).containsKey('Group A'));
      Assert.areEqual(1, marksLeft());
    }
  }

  @IsTest
  static void theScreenGetsTheSeasonsMarks() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow');
      Season__c season = TestData.fullSeason(camp.Id);
      SeasonSetupReader.SeasonSetup setup = SeasonSetupController.getSeasonSetup(
        season.Id
      );
      Assert.areEqual(1, setup.weekExceptions.size());
      Assert.areEqual(
        groupIds(season.Id).get('Group A'),
        setup.weekExceptions[0].Group__c
      );
    }
  }

  // CLOSE-1.1
  @IsTest
  static void markingTheSameGroupAndWeekTwiceKeepsOneMark() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow');
      Season__c season = TestData.fullSeason(camp.Id);
      Id groupA = groupIds(season.Id).get('Group A');
      Id week3 = weekId(season.Id, 3);
      // Group A is already marked for Week 3; mark it again, twice in one save.
      TestData.saveWeekExceptions(
        new List<WeekException__c>{
          new WeekException__c(Week__c = week3, Group__c = groupA),
          new WeekException__c(Week__c = week3, Group__c = groupA)
        },
        null
      );
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM WeekException__c WITH SYSTEM_MODE]
      );
    }
  }

  @IsTest
  static void clearingAMarkAlreadyClearedElsewhereIsFine() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow');
      TestData.fullSeason(camp.Id);
      WeekException__c existing = [
        SELECT Id
        FROM WeekException__c
        WITH SYSTEM_MODE
        LIMIT 1
      ];
      Database.delete(existing, AccessLevel.SYSTEM_MODE);
      TestData.saveWeekExceptions(null, new List<Id>{ existing.Id, null });
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM WeekException__c WITH SYSTEM_MODE]
      );
    }
  }

  @IsTest
  static void someoneWithoutAccessCannotMarkWeeks() {
    Camp__c camp = TestData.camp('Camp Willow');
    Season__c season = TestData.fullSeason(camp.Id);
    Id groupB = groupIds(season.Id).get('Group B');
    Id week1 = weekId(season.Id, 1);
    System.runAs(TestData.outsider()) {
      try {
        TestData.saveWeekExceptions(
          new List<WeekException__c>{
            new WeekException__c(Week__c = week1, Group__c = groupB)
          },
          null
        );
        Assert.fail('No access, no marks');
      } catch (AuraHandledException e) {
        Assert.isNotNull(e.getMessage());
      }
    }
    Assert.areEqual(1, [SELECT COUNT() FROM WeekException__c WITH SYSTEM_MODE]);
  }

  // CLOSE-1.2: a delete from a record page, a Flow or Data Loader: the record's own marks go
  // with it (ADR 0004 §16).
  @IsTest
  static void marksGoWithARecordDeletedOutsideTheScreens() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id week = weekId(ids.get('Season'), 2);
      Database.insert(
        new List<WeekException__c>{
          new WeekException__c(Week__c = week, Group__c = ids.get('Group B')),
          new WeekException__c(
            Week__c = week,
            RecurringActivity__c = ids.get('Rest')
          )
        },
        AccessLevel.USER_MODE
      );
      Test.startTest();
      Database.delete(
        new List<Id>{ ids.get('Group B'), ids.get('Rest') },
        true,
        AccessLevel.USER_MODE
      );
      Test.stopTest();
      // The delete went through: the marks neither blocked it nor stayed behind.
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM WeekException__c
          WHERE Week__c = :week
          WITH SYSTEM_MODE
        ]
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM RecurringActivity__c WITH SYSTEM_MODE],
        'Rest went, its who-it-covers rows with it'
      );
    }
  }

  // CLOSE-1.2: a division deleted outside the screens while its groups have weeks off is refused,
  // as it always was (ADR 0004 §16 takes only a record's own marks), now in words that say why and
  // where; nothing is deleted.
  @IsTest
  static void aDivisionDeletedOutsideTheScreensIsRefusedInPlainWords() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = new TestCamp().build();
      CampLabels.TermLabel bunk = new CampLabels.TermLabel();
      bunk.term = 'Group';
      bunk.singular = 'Bunk';
      bunk.plural = 'Bunks';
      bunk.seen = 'Group / Groups';
      SeasonSetupController.saveCampLabels(
        ids.get('Camp'),
        new List<CampLabels.TermLabel>{ bunk }
      );
      Test.startTest();
      Database.DeleteResult result = Database.delete(
        ids.get('Juniors'),
        false,
        AccessLevel.USER_MODE
      );
      Test.stopTest();
      Assert.isFalse(result.isSuccess());
      Assert.areEqual(
        '"Juniors" can\'t be deleted here: some of its Bunks have weeks off. Delete it on Camp Setup, which deletes those with it.',
        result.getErrors()[0].getMessage()
      );
      Assert.areEqual(1, marksLeft(), 'Group A is still off in Week 3');
      Assert.areEqual(2, [SELECT COUNT() FROM Group__c WITH SYSTEM_MODE]);
    }
  }

  // CLOSE-1.2: a week deleted outside the screens while it has schedules saved for it is refused,
  // as it always was (ADR 0005: only the screens' Delete takes them), now in words that say why
  // and where; the schedule is kept.
  @IsTest
  static void aWeekWithSchedulesDeletedOutsideTheScreensIsRefusedInPlainWords() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = new TestCamp().build();
      Database.insert(
        new Schedule__c(
          Program__c = ids.get('Main'),
          Week__c = ids.get('Week 2'),
          Name = 'Week 2',
          Status__c = 'Draft',
          Origin__c = 'Manual'
        ),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      Database.DeleteResult result = Database.delete(
        ids.get('Week 2'),
        false,
        AccessLevel.USER_MODE
      );
      Test.stopTest();
      Assert.isFalse(result.isSuccess());
      Assert.areEqual(
        '"Week 2" can\'t be deleted here: it has schedules saved for it. Delete it on Camp Setup, which deletes them with it.',
        result.getErrors()[0].getMessage()
      );
      Assert.areEqual(
        1,
        [
          SELECT COUNT()
          FROM Schedule__c
          WHERE Week__c = :ids.get('Week 2')
          WITH SYSTEM_MODE
        ]
      );
    }
  }

  // CLOSE-1.2, WEEK-1.10: a division in an archived season keeps its marks, and its delete is
  // refused with the archived season's words alone.
  @IsTest
  static void anArchivedDivisionsDeleteSaysOnlyThatItIsArchived() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = new TestCamp().build();
      SeasonArchive.archive(ids.get('Season'));
      Test.startTest();
      Database.DeleteResult result = Database.delete(
        ids.get('Juniors'),
        false,
        AccessLevel.USER_MODE
      );
      Test.stopTest();
      Assert.isFalse(result.isSuccess());
      Assert.areEqual(1, result.getErrors().size(), String.valueOf(result));
      Assert.areEqual(
        '"Summer 2026" is archived, so it can\'t be changed. Bring it back first.',
        result.getErrors()[0].getMessage()
      );
      Assert.areEqual(1, marksLeft(), 'Group A is still off in Week 3');
    }
  }

  /**
   * The sentence a row naming other-season targets is refused with: the first target in the order
   * group, activity, location, fixed, recurring (register 154), never a Map's order.
   */
  private static String refusalFor(Season__c season, WeekException__c row) {
    row.Week__c = weekId(season.Id, 1);
    Database.SaveResult result = Database.insert(
      row,
      false,
      AccessLevel.SYSTEM_MODE
    );
    Assert.isFalse(result.isSuccess());
    return result.getErrors()[0].getMessage();
  }

  @IsTest
  static void twoTargetsOfAnotherSeasonAreRefusedForTheGroupFirst() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow');
      Season__c season = TestData.fullSeason(camp.Id);
      Season__c other = TestData.fullSeason(camp.Id);
      Map<String, Id> theirs = TestData.placesAndActivities(other.Id);
      String message = refusalFor(
        season,
        new WeekException__c(
          Group__c = groupIds(other.Id).get('Group A'),
          Activity__c = theirs.get('Swim')
        )
      );
      Assert.areEqual(
        'This ' +
          CampLabels.forCamp(camp.Id).singularInSentence('Group') +
          ' belongs to a different season than the week.',
        message
      );
    }
  }

  @IsTest
  static void anActivityAndAPlaceOfAnotherSeasonAreRefusedForTheActivityFirst() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow');
      Season__c season = TestData.fullSeason(camp.Id);
      Season__c other = TestData.fullSeason(camp.Id);
      Map<String, Id> theirs = TestData.placesAndActivities(other.Id);
      String message = refusalFor(
        season,
        new WeekException__c(
          Location__c = theirs.get('Gym'),
          Activity__c = theirs.get('Swim')
        )
      );
      Assert.areEqual(
        'This ' +
          CampLabels.forCamp(camp.Id).singularInSentence('Activity') +
          ' belongs to a different season than the week.',
        message
      );
    }
  }

  /** The sentence for a target of another season, in this camp's words. */
  private static String sentenceFor(Id campId, String term) {
    return 'This ' +
      CampLabels.forCamp(campId).singularInSentence(term) +
      ' belongs to a different season than the week.';
  }

  @IsTest
  static void aPlaceAndAFixedActivityOfAnotherSeasonAreRefusedForThePlaceFirst() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow');
      Season__c season = TestData.fullSeason(camp.Id);
      Map<String, Id> theirs = GeneratedTestData.camp();
      String message = refusalFor(
        season,
        new WeekException__c(
          FixedActivity__c = theirs.get('Flagpole'),
          Location__c = theirs.get('Pool')
        )
      );
      Assert.areEqual(sentenceFor(camp.Id, 'Location'), message);
    }
  }

  @IsTest
  static void aFixedAndARecurringActivityOfAnotherSeasonAreRefusedForTheFixedFirst() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Camp Willow');
      Season__c season = TestData.fullSeason(camp.Id);
      Map<String, Id> theirs = GeneratedTestData.camp();
      String message = refusalFor(
        season,
        new WeekException__c(
          RecurringActivity__c = theirs.get('Rest'),
          FixedActivity__c = theirs.get('Flagpole')
        )
      );
      Assert.areEqual(sentenceFor(camp.Id, 'FixedActivity'), message);
    }
  }
}
