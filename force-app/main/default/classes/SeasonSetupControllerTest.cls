@IsTest
private class SeasonSetupControllerTest {
  private static String errorOf(Exception e) {
    return e.getMessage();
  }

  @IsTest
  static void loadsTheWholeSeasonForTheScreen() {
    Camp__c camp = ShoreshTestData.camp('Camp Willow');
    Database.insert(
      new CampLabel__c(
        Camp__c = camp.Id,
        ModelTerm__c = 'Group',
        Singular__c = 'Bunk',
        Plural__c = 'Bunks'
      ),
      AccessLevel.SYSTEM_MODE
    );
    Season__c season = ShoreshTestData.fullSeason(camp.Id);
    User scheduler = ShoreshTestData.scheduler();
    // The camp admin shares the season with the scheduler, as a sharing rule would.
    Database.insert(
      new Season__Share(
        ParentId = season.Id,
        UserOrGroupId = scheduler.Id,
        AccessLevel = 'Edit'
      ),
      AccessLevel.SYSTEM_MODE
    );

    System.runAs(scheduler) {
      Assert.areEqual(1, SeasonSetupController.getCamps().size());
      Assert.areEqual(1, SeasonSetupController.getSeasons(camp.Id).size());
      SeasonSetupReader.SeasonSetup setup = SeasonSetupController.getSeasonSetup(
        season.Id
      );
      Assert.areEqual('Summer 2026', setup.season.Name);
      Assert.areEqual(6, setup.weeks.size());
      Assert.areEqual(
        Date.newInstance(2026, 6, 29),
        setup.weeks[0].StartDate__c
      );
      Assert.areEqual(1, setup.programs.size());
      Assert.areEqual(2, setup.programs[0].timeBlocks.size());
      Assert.areEqual(
        'Period 1',
        setup.programs[0].timeBlocks[0].Name,
        'Blocks in time order'
      );
      Assert.areEqual(1, setup.programs[0].divisions.size());
      Assert.areEqual(2, setup.programs[0].divisions[0].groups.size());
      Boolean sawBunk = false;
      for (CampLabels.TermLabel label : setup.labels) {
        sawBunk |= label.term == 'Group' && label.singular == 'Bunk';
      }
      Assert.isTrue(sawBunk);
      Assert.isFalse(SeasonSetupController.getLabels(camp.Id).isEmpty());
    }
  }

  // API-4.10: a season shared with no one is every scheduler's, as the camp is one organization.
  @IsTest
  static void aSeasonSharedWithNoOneIsShownToEveryScheduler() {
    Camp__c camp = ShoreshTestData.camp('Camp Willow');
    Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
    System.runAs(ShoreshTestData.scheduler()) {
      Assert.areEqual(1, SeasonSetupController.getSeasons(camp.Id).size());
      Assert.areEqual(
        'Summer 2026',
        SeasonSetupController.getSeasonSetup(season.Id).season.Name
      );
    }
  }

  // WEEK-2.7
  @IsTest
  static void theWeeksFollowAProgramsNewDaysAndGoBackOnUndo() {
    Camp__c camp = ShoreshTestData.camp('Camp Willow');
    User scheduler = ShoreshTestData.scheduler();
    System.runAs(scheduler) {
      // Two weeks, Monday 29 June to Saturday 11 July 2026; Main runs Monday to Friday.
      Id seasonId = SeasonSetupController.saveRecords(
        new List<SObject>{
          new Season__c(
            Name = 'Summer 2026',
            Camp__c = camp.Id,
            StartDate__c = Date.newInstance(2026, 6, 29),
            EndDate__c = Date.newInstance(2026, 7, 11)
          )
        }
      )[0];
      Id programId = SeasonSetupController.saveRecords(
        new List<SObject>{
          new Program__c(
            Season__c = seasonId,
            Name = 'Main',
            Monday__c = true,
            Tuesday__c = true,
            Wednesday__c = true,
            Thursday__c = true,
            Friday__c = true
          )
        }
      )[0];
      SeasonSetupController.addWeeksFromSeasonDates(seasonId);

      Test.startTest();
      ScreenSaves.save(
        new List<SObject>{ new Program__c(Id = programId, Saturday__c = true) },
        null,
        null
      );
      // The weeks followed in the same save (SetupWrite rule 5).
      SeasonWeeksFollow.Followed followed = SetupWrite.weeksFollowed();
      List<Week__c> after = weeksOf(seasonId);
      SeasonSetupController.putWeeksBack(JSON.serialize(followed.moved));
      Test.stopTest();

      Assert.areEqual(
        'Week 1 and Week 2 now run Monday to Saturday.',
        followed.said
      );
      Assert.areEqual(Date.newInstance(2026, 7, 4), after[0].EndDate__c);
      Assert.areEqual(Date.newInstance(2026, 7, 11), after[1].EndDate__c);
      List<Week__c> back = weeksOf(seasonId);
      Assert.areEqual(Date.newInstance(2026, 7, 3), back[0].EndDate__c);
      Assert.areEqual(Date.newInstance(2026, 7, 10), back[1].EndDate__c);
    }
  }

  // WEEK-2.7: the last week, cut short by the season's end, is said to stop there though it
  // didn't move.
  @IsTest
  static void aLastWeekTheSeasonsEndCutsShortIsSaidToStopThere() {
    Camp__c camp = ShoreshTestData.camp('Camp Willow');
    User scheduler = ShoreshTestData.scheduler();
    System.runAs(scheduler) {
      // Two weeks, Monday 29 June to Friday 10 July 2026; Main runs Monday to Friday.
      Id seasonId = SeasonSetupController.saveRecords(
        new List<SObject>{
          new Season__c(
            Name = 'Summer 2026',
            Camp__c = camp.Id,
            StartDate__c = Date.newInstance(2026, 6, 29),
            EndDate__c = Date.newInstance(2026, 7, 10)
          )
        }
      )[0];
      Id programId = SeasonSetupController.saveRecords(
        new List<SObject>{
          new Program__c(
            Season__c = seasonId,
            Name = 'Main',
            Monday__c = true,
            Tuesday__c = true,
            Wednesday__c = true,
            Thursday__c = true,
            Friday__c = true
          )
        }
      )[0];
      SeasonSetupController.addWeeksFromSeasonDates(seasonId);

      Test.startTest();
      ScreenSaves.save(
        new List<SObject>{ new Program__c(Id = programId, Saturday__c = true) },
        null,
        null
      );
      // The weeks followed in the same save (SetupWrite rule 5).
      SeasonWeeksFollow.Followed followed = SetupWrite.weeksFollowed();
      Test.stopTest();

      Assert.areEqual(
        'Week 1 now runs Monday to Saturday. Week 2 stops at the season\'s last day.',
        followed.said
      );
      Assert.areEqual(1, followed.moved.size());
      Assert.areEqual(
        Date.newInstance(2026, 7, 10),
        weeksOf(seasonId)[1].EndDate__c
      );
    }
  }

  // WEEK-2.7
  @IsTest
  static void aWeekWhoseScheduleHoldsADayItWouldLoseIsLeftAsItIs() {
    System.runAs(ShoreshTestData.scheduler()) {
      // Main runs Monday to Thursday; Week 1's Manual Build holds those days.
      Map<String, Id> ids = SetTimeTestData.camp();
      ManualBuildController.startBlankWeek(ids.get('Main'), ids.get('Week 1'));
      Date endBefore = [
        SELECT EndDate__c
        FROM Week__c
        WHERE Id = :ids.get('Week 1')
        WITH USER_MODE
      ]
      .EndDate__c;
      SetTimeGuard.defer();
      try {
        update new Program__c(Id = ids.get('Main'), Thursday__c = false);
      } finally {
        SetTimeGuard.resume();
      }

      Test.startTest();
      SeasonWeeksFollow.Followed followed = SeasonWeeksFollow.followProgramDays(
        ids.get('Season')
      );
      Test.stopTest();

      Assert.isTrue(
        followed.said.contains(
          'has a schedule on a day it would no longer have'
        ),
        followed.said
      );
      Assert.isTrue(followed.moved.isEmpty());
      Assert.areEqual(
        endBefore,
        [
          SELECT EndDate__c
          FROM Week__c
          WHERE Id = :ids.get('Week 1')
          WITH USER_MODE
        ]
        .EndDate__c
      );
    }
  }

  private static List<Week__c> weeksOf(Id seasonId) {
    return [
      SELECT StartDate__c, EndDate__c
      FROM Week__c
      WHERE Season__c = :seasonId
      WITH USER_MODE
      ORDER BY StartDate__c
    ];
  }

  @IsTest
  static void schedulerSetsUpASeasonFromScratch() {
    Camp__c camp = ShoreshTestData.camp('Camp Willow');
    User scheduler = ShoreshTestData.scheduler();
    System.runAs(scheduler) {
      Season__c season = new Season__c(
        Name = 'Summer 2026',
        Camp__c = camp.Id,
        StartDate__c = Date.newInstance(2026, 6, 29),
        EndDate__c = Date.newInstance(2026, 8, 7)
      );
      Id seasonId = SeasonSetupController.saveRecords(
        new List<SObject>{ season }
      )[0];
      SeasonSetupController.addWeeksFromSeasonDates(seasonId);

      Program__c program = new Program__c(
        Season__c = seasonId,
        Name = 'Main',
        SortOrder__c = 1
      );
      Id programId = SeasonSetupController.saveRecords(
        new List<SObject>{ program }
      )[0];
      Id divisionId = SeasonSetupController.saveRecords(
        new List<SObject>{
          new Division__c(Program__c = programId, Name = 'Juniors')
        }
      )[0];
      SeasonSetupController.saveRecords(
        new List<SObject>{
          new Group__c(
            Division__c = divisionId,
            Name = 'Group A',
            Availability__c = 'AllDay'
          ),
          new Group__c(
            Division__c = divisionId,
            Name = 'Group B',
            Availability__c = 'AfternoonOnly'
          )
        }
      );
      SeasonSetupController.saveRecords(
        new List<SObject>{
          new TimeBlock__c(
            Program__c = programId,
            Name = 'Period 1',
            StartTime__c = Time.newInstance(9, 0, 0, 0),
            EndTime__c = Time.newInstance(9, 45, 0, 0),
            PartOfDay__c = 'Morning'
          )
        }
      );

      // Edit an existing record: Main no longer runs on Friday, so the weeks follow its days in
      // the same save, as on Programs (WEEK-2.7, SetupWrite rule 5).
      ScreenSaves.save(
        new List<SObject>{ new Program__c(Id = programId, Friday__c = false) },
        null,
        null
      );

      SeasonSetupReader.SeasonSetup setup = SeasonSetupController.getSeasonSetup(
        seasonId
      );
      Assert.areEqual(6, setup.weeks.size());
      Assert.areEqual('Week 1', setup.weeks[0].Name);
      // Monday 29 June to Thursday 2 July: the week follows the days Main now runs.
      Assert.areEqual(
        Date.newInstance(2026, 6, 29),
        setup.weeks[0].StartDate__c
      );
      Assert.areEqual(Date.newInstance(2026, 7, 2), setup.weeks[0].EndDate__c);
      Assert.areEqual(
        'Week 1, Week 2, Week 3, Week 4, Week 5, Week 6 now run Monday to Thursday.',
        SetupWrite.weeksFollowed().said
      );
      Assert.isFalse(setup.programs[0].program.Friday__c);
      Assert.areEqual(2, setup.programs[0].divisions[0].groups.size());
      Assert.areEqual(1, setup.programs[0].timeBlocks.size());
    }
  }

  // WEEK-2.2
  @IsTest
  static void weeksFromSeasonDatesUseTheCampsWordAndOnlyFillAnEmptySeason() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Database.insert(
        new CampLabel__c(
          Camp__c = camp.Id,
          ModelTerm__c = 'Week',
          Singular__c = 'Session',
          Plural__c = 'Sessions'
        ),
        AccessLevel.SYSTEM_MODE
      );
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      SeasonSetupController.addWeeksFromSeasonDates(season.Id);
      Assert.areEqual(
        'Session 1',
        [SELECT Name FROM Week__c WHERE SortOrder__c = 1 WITH SYSTEM_MODE].Name
      );
      try {
        SeasonSetupController.addWeeksFromSeasonDates(season.Id);
        Assert.fail('Only for an empty season');
      } catch (AuraHandledException e) {
        Assert.areEqual(
          'This season already has Sessions. Add more one at a time.',
          errorOf(e)
        );
      }
    }
  }

  @IsTest
  static void saveErrorsComeBackAsMessagesAndSaveNothing() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      Date monday = Date.newInstance(2026, 6, 29);
      try {
        SeasonSetupController.saveRecords(
          new List<SObject>{
            new Week__c(
              Season__c = season.Id,
              Name = 'A',
              StartDate__c = monday,
              EndDate__c = monday.addDays(4)
            ),
            new Week__c(
              Season__c = season.Id,
              Name = 'B',
              StartDate__c = monday.addDays(7),
              EndDate__c = monday
            )
          }
        );
        Assert.fail('Backwards dates are refused');
      } catch (AuraHandledException e) {
        Assert.areEqual('"B": End date is before Start date.', errorOf(e));
      }
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Week__c WITH SYSTEM_MODE],
        'All or nothing'
      );
    }
  }

  @IsTest
  static void onlyShoreshSetupRecordsCanBeSavedOrDeleted() {
    System.runAs(ShoreshTestData.scheduler()) {
      try {
        SeasonSetupController.saveRecords(
          new List<SObject>{ new Account(Name = 'Not ours') }
        );
        Assert.fail('Other objects are refused');
      } catch (AuraHandledException e) {
        Assert.areEqual('These screens can\'t save that.', errorOf(e));
      }
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      try {
        SeasonSetupController.deleteRecord(camp.Id);
        Assert.fail('Camps are not deleted from these screens');
      } catch (AuraHandledException e) {
        Assert.areEqual('These screens can\'t delete that.', errorOf(e));
      }
    }
  }

  @IsTest
  static void deletingExplainsWhatIsInTheWay() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.fullSeason(camp.Id);
      // Swim is open only to Group A.
      ShoreshTestData.placesAndActivities(season.Id);
      Group__c used = [
        SELECT Id
        FROM Group__c
        WHERE Name = 'Group A'
        WITH SYSTEM_MODE
      ];
      try {
        SeasonSetupController.deleteRecord(used.Id);
        Assert.fail('A group in use is kept');
      } catch (AuraHandledException e) {
        Assert.areEqual(
          'This can\'t be deleted yet: it is in "Who can do it" for "Swim". Change who can do that activity first, then delete it.',
          errorOf(e)
        );
      }
      Group__c unused = [
        SELECT Id
        FROM Group__c
        WHERE Name = 'Group B'
        WITH SYSTEM_MODE
      ];
      SeasonSetupController.deleteRecord(unused.Id);
      SeasonSetupController.deleteRecord(season.Id);
      Assert.areEqual(0, [SELECT COUNT() FROM Season__c WITH SYSTEM_MODE]);
    }
  }

  /** words is "singular/plural", for example "Bunk/Bunks". */
  private static void setWords(
    List<CampLabels.TermLabel> labels,
    String term,
    String words
  ) {
    for (CampLabels.TermLabel row : labels) {
      // Each word is sent with what it showed when read (CORE-6.26).
      if (row.seen == null) {
        row.seen = CampLabelSaves.shown(row);
      }
      if (row.term == term) {
        row.singular = words.substringBefore('/');
        row.plural = words.substringAfter('/');
      }
    }
  }

  @IsTest
  static void campLabelsAreSavedChangedAndCleared() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      List<CampLabels.TermLabel> labels = SeasonSetupController.getLabels(
        camp.Id
      );
      setWords(labels, 'Group', ' Bunk /Bunks');
      setWords(labels, 'Division', 'Unit/Units');
      SeasonSetupController.saveCampLabels(camp.Id, labels);
      Assert.areEqual('Bunk', CampLabels.forCamp(camp.Id).singular('Group'));
      Assert.areEqual('Units', CampLabels.forCamp(camp.Id).plural('Division'));

      labels = SeasonSetupController.getLabels(camp.Id);
      setWords(labels, 'Group', 'Cabin/Cabins');
      setWords(labels, 'Division', '/');
      SeasonSetupController.saveCampLabels(camp.Id, labels);
      Assert.areEqual('Cabin', CampLabels.forCamp(camp.Id).singular('Group'));
      Assert.areEqual(
        'Division',
        CampLabels.forCamp(camp.Id).singular('Division'),
        'Cleared goes back to the model term'
      );
      Assert.areEqual(1, [SELECT COUNT() FROM CampLabel__c WITH SYSTEM_MODE]);
    }
  }

  @IsTest
  static void typingTheStandardWordsIsTheSameAsClearingThem() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      List<CampLabels.TermLabel> labels = SeasonSetupController.getLabels(
        camp.Id
      );
      setWords(labels, 'Group', 'Group/Groups');
      SeasonSetupController.saveCampLabels(camp.Id, labels);
      Assert.areEqual(0, [SELECT COUNT() FROM CampLabel__c WITH SYSTEM_MODE]);
    }
  }

  @IsTest
  static void halfALabelIsRefusedAndNothingIsSaved() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      List<CampLabels.TermLabel> labels = SeasonSetupController.getLabels(
        camp.Id
      );
      setWords(labels, 'Group', 'Bunk/Bunks');
      setWords(labels, 'Week', 'Session/');
      try {
        SeasonSetupController.saveCampLabels(camp.Id, labels);
        Assert.fail('Half a label is refused');
      } catch (AuraHandledException e) {
        Assert.areEqual(
          'Give "Week" both a singular and a plural word, or clear both.',
          errorOf(e)
        );
      }
      Assert.areEqual(0, [SELECT COUNT() FROM CampLabel__c WITH SYSTEM_MODE]);
    }
  }

  @IsTest
  static void copyThroughTheScreen() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.fullSeason(camp.Id);
      SeasonCopier.Preview preview = SeasonSetupController.previewCopy(
        season.Id,
        Date.newInstance(2027, 6, 28)
      );
      Assert.areEqual(6, preview.weeks.size());
      Id copyId = SeasonSetupController.copySeason(
        season.Id,
        'Summer 2027',
        Date.newInstance(2027, 6, 28)
      );
      Assert.areEqual(
        season.Id,
        [
          SELECT CopiedFrom__c
          FROM Season__c
          WHERE Id = :copyId
          WITH SYSTEM_MODE
        ]
        .CopiedFrom__c
      );
      try {
        SeasonSetupController.copySeason(
          season.Id,
          '',
          Date.newInstance(2027, 6, 28)
        );
        Assert.fail('Needs a name');
      } catch (AuraHandledException e) {
        Assert.areEqual('Give the new season a name.', errorOf(e));
      }
      try {
        SeasonSetupController.previewCopy(season.Id, null);
        Assert.fail('Needs a date');
      } catch (AuraHandledException e) {
        Assert.areEqual('Choose a start date for the new season.', errorOf(e));
      }
    }
  }

  // WEEK-4.2: the camp's short-week choice starts at keep, saves from the season box, reaches
  // the screens' setup (the engine's input) and is carried to a copied season.
  @IsTest
  static void theShortWeekChoiceSavesReachesTheScreenAndIsCopied() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.fullSeason(camp.Id);
      Assert.isFalse(
        SeasonSetupController.getSeasonSetupInCamp(camp.Id, season.Id)
          .season.ShrinkShortWeek__c,
        'Keep is the default'
      );
      ScreenSaves.save(
        new List<SObject>{
          new Season__c(Id = season.Id, ShrinkShortWeek__c = true)
        },
        null,
        null
      );
      Assert.isTrue(
        SeasonSetupController.getSeasonSetupInCamp(camp.Id, season.Id)
          .season.ShrinkShortWeek__c,
        'The choice reaches the screen'
      );
      Id copyId = SeasonSetupController.copySeason(
        season.Id,
        'Summer 2027',
        Date.newInstance(2027, 6, 28)
      );
      Assert.isTrue(
        [
          SELECT ShrinkShortWeek__c
          FROM Season__c
          WHERE Id = :copyId
          WITH SYSTEM_MODE
        ]
        .ShrinkShortWeek__c,
        'A copied season keeps the choice'
      );
    }
  }

  @IsTest
  static void anySchedulerCanChangeCampWords() {
    User creator = ShoreshTestData.scheduler();
    User other = ShoreshTestData.scheduler();
    Camp__c camp;
    System.runAs(creator) {
      camp = ShoreshTestData.camp('Camp Willow');
    }
    System.runAs(other) {
      Assert.isNull(SeasonSetupController.campWordsBlockedReason(camp.Id));
      List<CampLabels.TermLabel> labels = SeasonSetupController.getLabels(
        camp.Id
      );
      setWords(labels, 'Group', 'Bunk/Bunks');
      SeasonSetupController.saveCampLabels(camp.Id, labels);
      Assert.areEqual('Bunk', CampLabels.forCamp(camp.Id).singular('Group'));
    }
  }

  @IsTest
  static void someoneWithoutShoreshAccessCannotChangeCampWords() {
    Camp__c camp = ShoreshTestData.camp('Camp Willow');
    List<CampLabels.TermLabel> labels = CampLabels.forCamp(camp.Id).all();
    setWords(labels, 'Group', 'Bunk/Bunks');
    System.runAs(ShoreshTestData.outsider()) {
      String expected = 'Only an admin can change camp words.';
      Assert.areEqual(
        expected,
        SeasonSetupController.campWordsBlockedReason(camp.Id)
      );
      try {
        SeasonSetupController.saveCampLabels(camp.Id, labels);
        Assert.fail('No Shoresh access, no changes');
      } catch (AuraHandledException e) {
        Assert.areEqual(expected, errorOf(e));
      }
    }
    Assert.areEqual(0, [SELECT COUNT() FROM CampLabel__c WITH SYSTEM_MODE]);
  }

  // API-4.10: every scheduler can do to a season what the one who made it can, deleting included.
  @IsTest
  static void aSchedulerCanDeleteASeasonSomeoneElseMade() {
    Camp__c camp = ShoreshTestData.camp('Camp Willow');
    Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
    System.runAs(ShoreshTestData.scheduler()) {
      SeasonSetupController.deleteRecord(season.Id);
    }
    Assert.areEqual(0, [SELECT COUNT() FROM Season__c WITH SYSTEM_MODE]);
  }

  @IsTest
  static void aSeasonWithNoWeekdaysSaysSoInsteadOfDoingNothing() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = new Season__c(
        Name = 'A weekend',
        Camp__c = camp.Id,
        StartDate__c = Date.newInstance(2026, 7, 4),
        EndDate__c = Date.newInstance(2026, 7, 5)
      );
      Database.insert(season, AccessLevel.SYSTEM_MODE);
      try {
        SeasonSetupController.addWeeksFromSeasonDates(season.Id);
        Assert.fail('Nothing to fill in is reported');
      } catch (AuraHandledException e) {
        Assert.isTrue(errorOf(e).contains('to fill in'), errorOf(e));
      }
    }
  }

  // WEEK-2.7: a season with no weeks has none to follow; one whose days need another number of
  // weeks says so and leaves them; one already on its days moves nothing.
  @IsTest
  static void theWeeksFollowOnlyWhenThereAreAsManyToMove() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c empty = ShoreshTestData.season(camp.Id, 'Summer 2026');
      ShoreshTestData.program(empty.Id, 'Main');
      Season__c full = ShoreshTestData.season(camp.Id, 'Summer 2027');
      Program__c main = ShoreshTestData.program(full.Id, 'Main');
      SeasonSetupController.addWeeksFromSeasonDates(full.Id);
      Integer weeks = [
        SELECT COUNT()
        FROM Week__c
        WHERE Season__c = :full.Id
        WITH SYSTEM_MODE
      ];
      Test.startTest();
      SeasonWeeksFollow.Followed none = SeasonWeeksFollow.followProgramDays(
        empty.Id
      );
      SeasonWeeksFollow.Followed same = SeasonWeeksFollow.followProgramDays(
        full.Id
      );
      // One week fewer than the season's days hold: left as they are, and said.
      Database.delete(
        [
          SELECT Id
          FROM Week__c
          WHERE Season__c = :full.Id
          WITH SYSTEM_MODE
          ORDER BY StartDate__c DESC
          LIMIT 1
        ],
        AccessLevel.USER_MODE
      );
      SeasonWeeksFollow.Followed fewer = SeasonWeeksFollow.followProgramDays(
        full.Id
      );
      Test.stopTest();
      Assert.isTrue(none.moved.isEmpty());
      Assert.isNull(none.said);
      Assert.isTrue(same.moved.isEmpty());
      Assert.isNull(same.said);
      Assert.isTrue(fewer.moved.isEmpty());
      Assert.isTrue(fewer.said.contains('were left as they are'), fewer.said);
      Assert.isTrue(fewer.said.contains(', not ' + (weeks - 1)), fewer.said);
      Assert.isNotNull(main.Id);
    }
  }
}
