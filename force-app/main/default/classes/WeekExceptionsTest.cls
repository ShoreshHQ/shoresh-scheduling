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
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.fullSeason(camp.Id);
      Map<String, Id> groups = groupIds(season.Id);
      WeekException__c existing = [
        SELECT Id
        FROM WeekException__c
        WITH SYSTEM_MODE
        LIMIT 1
      ];

      ShoreshTestData.saveWeekExceptions(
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
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.fullSeason(camp.Id);
      Season__c other = ShoreshTestData.season(camp.Id, 'Other');
      Week__c otherWeek = ShoreshTestData.weeks(other.Id, 1)[0];
      WeekException__c existing = [
        SELECT Id
        FROM WeekException__c
        WITH SYSTEM_MODE
        LIMIT 1
      ];
      try {
        ShoreshTestData.saveWeekExceptions(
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
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.fullSeason(camp.Id);
      try {
        ShoreshTestData.saveWeekExceptions(null, new List<Id>{ season.Id });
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
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.fullSeason(camp.Id);
      Map<String, Id> groups = groupIds(season.Id);
      ShoreshTestData.saveWeekExceptions(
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
    System.runAs(ShoreshTestData.scheduler()) {
      Season__c first = ShoreshTestData.fullSeason(
        ShoreshTestData.camp('Camp Willow').Id
      );
      Season__c second = ShoreshTestData.fullSeason(
        ShoreshTestData.camp('Camp Birch').Id
      );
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
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.fullSeason(camp.Id);
      // Swim is open only to Group A, which has Week 3 unticked.
      ShoreshTestData.placesAndActivities(season.Id);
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
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.fullSeason(camp.Id);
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
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.fullSeason(camp.Id);
      Id groupA = groupIds(season.Id).get('Group A');
      Id week3 = weekId(season.Id, 3);
      // Group A is already marked for Week 3; mark it again, twice in one save.
      ShoreshTestData.saveWeekExceptions(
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
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      ShoreshTestData.fullSeason(camp.Id);
      WeekException__c existing = [
        SELECT Id
        FROM WeekException__c
        WITH SYSTEM_MODE
        LIMIT 1
      ];
      Database.delete(existing, AccessLevel.SYSTEM_MODE);
      ShoreshTestData.saveWeekExceptions(
        null,
        new List<Id>{ existing.Id, null }
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM WeekException__c WITH SYSTEM_MODE]
      );
    }
  }

  @IsTest
  static void someoneWithoutShoreshAccessCannotMarkWeeks() {
    Camp__c camp = ShoreshTestData.camp('Camp Willow');
    Season__c season = ShoreshTestData.fullSeason(camp.Id);
    Id groupB = groupIds(season.Id).get('Group B');
    Id week1 = weekId(season.Id, 1);
    System.runAs(ShoreshTestData.outsider()) {
      try {
        ShoreshTestData.saveWeekExceptions(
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

  // A delete from a record page, a Flow or Data Loader: the record's own marks go with it.
  @IsTest
  static void marksGoWithARecordDeletedOutsideTheScreens() {
    System.runAs(ShoreshTestData.scheduler()) {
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

  // CLOSE-1.2: a division deleted outside the screens (a record page, a Flow, Data Loader) takes
  // its groups' week-off marks with it; they never refuse the delete.
  @IsTest
  static void aDivisionDeletedOutsideTheScreensTakesItsGroupsMarks() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = new TestCamp().build();
      Assert.areEqual(1, marksLeft(), 'Group A is off in Week 3');
      Test.startTest();
      Database.DeleteResult result = Database.delete(
        ids.get('Juniors'),
        false,
        AccessLevel.USER_MODE
      );
      Test.stopTest();
      Assert.isTrue(result.isSuccess(), String.valueOf(result.getErrors()));
      Assert.areEqual(0, marksLeft());
      Assert.areEqual(0, [SELECT COUNT() FROM Group__c WITH SYSTEM_MODE]);
    }
  }

  // CLOSE-1.2: a program deleted outside the screens takes its groups' week-off marks with it.
  @IsTest
  static void aProgramDeletedOutsideTheScreensTakesItsGroupsMarks() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = new TestCamp().build();
      Database.insert(
        new WeekException__c(
          Week__c = ids.get('Week 2'),
          Group__c = ids.get('Group B')
        ),
        AccessLevel.USER_MODE
      );
      Assert.areEqual(2, marksLeft());
      Test.startTest();
      Database.DeleteResult result = Database.delete(
        ids.get('Main'),
        false,
        AccessLevel.USER_MODE
      );
      Test.stopTest();
      Assert.isTrue(result.isSuccess(), String.valueOf(result.getErrors()));
      Assert.areEqual(0, marksLeft());
      Assert.areEqual(0, [SELECT COUNT() FROM Group__c WITH SYSTEM_MODE]);
    }
  }

  // CLOSE-1.2: a week deleted outside the screens takes its drafts with it, as the screens' delete
  // does; one with published history is still refused.
  @IsTest
  static void aWeekDeletedOutsideTheScreensTakesItsDrafts() {
    System.runAs(ShoreshTestData.scheduler()) {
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
      PublishedTestData.schedule(ids.get('Main'), ids.get('Week 4'));
      Test.startTest();
      Database.DeleteResult drafted = Database.delete(
        ids.get('Week 2'),
        false,
        AccessLevel.USER_MODE
      );
      Database.DeleteResult published = Database.delete(
        ids.get('Week 4'),
        false,
        AccessLevel.USER_MODE
      );
      Test.stopTest();
      Assert.isTrue(drafted.isSuccess(), String.valueOf(drafted.getErrors()));
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM Schedule__c
          WHERE Week__c = :ids.get('Week 2')
          WITH SYSTEM_MODE
        ]
      );
      Assert.isFalse(published.isSuccess(), 'Published history is kept');
    }
  }

  // CLOSE-1.2, WEEK-1.10: a division in an archived season keeps its marks, and its delete is
  // refused with the archived season's words alone.
  @IsTest
  static void anArchivedDivisionsDeleteSaysOnlyThatItIsArchived() {
    System.runAs(ShoreshTestData.scheduler()) {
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
}
