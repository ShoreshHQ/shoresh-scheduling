/**
 * A guess mark follows the record it is about (MEMO-8; architecture review 2026-11-30, P1: N2,
 * N3, N5), on every path: a rename, two of one name, a big camp, a change set back, a merge, a
 * copied season, a delete and what brings a record back, a second import of the same file, and a
 * scheduler who can't read the camp's remembered answers. Made-up camps only (GuessTestCamp);
 * every record is made by the scheduler, inside the same System.runAs.
 */
@IsTest
private class SetupGuessesFollowTest {
  /**
   * N2: a rename of the record, of the division and program around it, or of a division its who
   * names, keeps every mark, and What Shoresh has learned calls it by its name now.
   */
  // MEMO-8.1
  @IsTest
  static void aMarkFollowsItsRecordThroughARename() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
      Id swim = GuessTestCamp.idOf(season.Id, 'Swim');
      Id hall = GuessTestCamp.idOf(season.Id, 'Hall');
      Id juniors = GuessTestCamp.divisionOf(season.Id, 'Juniors');
      Id seniors = GuessTestCamp.divisionOf(season.Id, 'Seniors');
      Id main = GuessTestCamp.programOf(season.Id);

      Test.startTest();
      GuessTestCamp.saveRow(
        new Activity__c(Id = swim, Name = 'Pool time'),
        new Activity__c(Id = swim, Name = 'Swim')
      );
      GuessTestCamp.saveRow(
        new Location__c(Id = hall, Name = 'Big hall'),
        new Location__c(Id = hall, Name = 'Hall')
      );
      GuessTestCamp.saveRow(
        new Division__c(Id = juniors, Name = 'Younger'),
        new Division__c(Id = juniors, Name = 'Juniors')
      );
      GuessTestCamp.saveRow(
        new Division__c(Id = seniors, Name = 'Older'),
        new Division__c(Id = seniors, Name = 'Seniors')
      );
      GuessTestCamp.saveRow(
        new Program__c(Id = main, Name = 'Day camp'),
        new Program__c(Id = main, Name = 'Main')
      );
      Set<String> shown = GuessTestCamp.marks(season.Id);
      Test.stopTest();

      Assert.areEqual(
        new Set<String>{
          'Pool time|often',
          'Pool time|who',
          'Boating|often',
          'Boating|who',
          'Big hall|fits',
          'Bunk 1|division|Younger'
        },
        shown,
        'every mark stays on its record, renamed'
      );
      Assert.areEqual(
        new Set<String>{
          '|Pool time|often',
          '|Pool time|who',
          '|Boating|often',
          '|Boating|who',
          '|Big hall|fits',
          'Day camp|Bunk 1|division'
        },
        GuessTestCamp.learned(camp.Id),
        'What Shoresh has learned names each by its name now'
      );
    }
  }

  /**
   * N3: two groups of one name in one program, each in its own division, each guessed: both are
   * marked, and Looks right on one leaves the other marked.
   */
  // MEMO-8.1
  @IsTest
  static void twoGroupsOfOneNameEachKeepTheirOwnMark() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.cabinsPlan(season.Id));
      Id inJuniors = [
        SELECT Id
        FROM Group__c
        WHERE Name = 'Cabin A' AND Division__r.Name = 'Juniors'
        WITH USER_MODE
      ]
      .Id;

      Test.startTest();
      Set<String> both = GuessTestCamp.marks(season.Id);
      SetupGuessesController.confirmGuess(inJuniors, 'division');
      Set<String> after = GuessTestCamp.marks(season.Id);
      Test.stopTest();

      Assert.isTrue(both.contains('Cabin A|division|Juniors'), '' + both);
      Assert.isTrue(both.contains('Cabin A|division|Seniors'), '' + both);
      Assert.isFalse(after.contains('Cabin A|division|Juniors'), '' + after);
      Assert.isTrue(
        after.contains('Cabin A|division|Seniors'),
        'the other Cabin A is still marked: ' + after
      );
    }
  }

  /** Copy season: the copies are the director's, and the season copied keeps its marks. */
  // MEMO-8.1
  @IsTest
  static void aCopiedSeasonIsNotMarked() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));

      Test.startTest();
      Id copyId = SeasonSetupController.copySeason(
        season.Id,
        'Summer 2028',
        Date.newInstance(2027, 6, 28)
      );
      Test.stopTest();

      Assert.areEqual(new Set<String>(), GuessTestCamp.marks(copyId));
      Assert.areEqual(GuessTestCamp.ALL_MARKS, GuessTestCamp.marks(season.Id));
    }
  }

  /** N5: a camp with more than 5,000 answers remembered before still sees every mark. */
  // MEMO-8.4
  @IsTest
  static void everyMarkShowsHoweverManyAnswersTheCampHas() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      // Answers remembered before, saved straight (as an import's would be, without events).
      List<ImportAnswer__c> earlier = new List<ImportAnswer__c>();
      for (Integer i = 0; i < 5001; i++) {
        String question = 'kind|Made-up activity ' + i;
        earlier.add(
          new ImportAnswer__c(
            Camp__c = camp.Id,
            Key__c = ImportAnswers.keyOf(camp.Id, question),
            QuestionKey__c = question,
            Answer__c = 'activity'
          )
        );
      }
      Database.insert(earlier, AccessLevel.USER_MODE);
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
      // The guesses are the newest answers: made after the 5,001 before them.
      for (ImportAnswer__c row : [
        SELECT Id
        FROM ImportAnswer__c
        WHERE Camp__c = :camp.Id AND Guess__c != NULL
        WITH USER_MODE
      ]) {
        Test.setCreatedDate(row.Id, Datetime.now().addMinutes(5));
      }

      Test.startTest();
      Set<String> shown = GuessTestCamp.marks(season.Id);
      Test.stopTest();
      Assert.areEqual(GuessTestCamp.ALL_MARKS, shown);
    }
  }

  /**
   * More guesses about records that are gone than What Shoresh has learned lists, all newer than
   * the live ones: every live guess is still listed.
   */
  // MEMO-8.3
  @IsTest
  static void guessesAboutRecordsGoneNeverCrowdOutLiveOnes() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
      String prefix = Activity__c.SObjectType.getDescribe(
          SObjectDescribeOptions.DEFERRED
        )
        .getKeyPrefix();
      List<ImportAnswer__c> gone = new List<ImportAnswer__c>();
      for (Integer i = 0; i < 5001; i++) {
        Id recordId = Id.valueOf(prefix + String.valueOf(i).leftPad(12, '0'));
        String question =
          'guessed|' +
          season.Id +
          '|Activity||Gone ' +
          i +
          '|often|' +
          recordId;
        gone.add(
          new ImportAnswer__c(
            Camp__c = camp.Id,
            Key__c = ImportAnswers.keyOf(camp.Id, question),
            QuestionKey__c = question,
            Guess__c = SetupGuessValues.guessOf(recordId, 'often'),
            Answer__c = '1-2'
          )
        );
      }
      Database.insert(gone, AccessLevel.USER_MODE);
      // The live guesses are the oldest: made before the 5,001 about records gone.
      for (ImportAnswer__c row : [
        SELECT Id
        FROM ImportAnswer__c
        WHERE Camp__c = :camp.Id AND Guess__c != NULL AND Id NOT IN :gone
        WITH USER_MODE
      ]) {
        Test.setCreatedDate(row.Id, Datetime.now().addMinutes(-5));
      }

      Test.startTest();
      Integer before = Limits.getQueries();
      Set<String> listed = GuessTestCamp.learned(camp.Id);
      Integer queries = Limits.getQueries() - before;
      Test.stopTest();

      Assert.areEqual(
        new Set<String>{
          '|Swim|often',
          '|Swim|who',
          '|Boating|often',
          '|Boating|who',
          '|Hall|fits',
          'Main|Bunk 1|division'
        },
        listed
      );
      // Bound: the answers, whether anything was guessed, the four kinds of record, the guesses.
      Assert.isTrue(queries <= 7, 'queries: ' + queries);
    }
  }

  /**
   * A value changed and set back to exactly what was guessed is the director's: never marked
   * again (the desktop's "the last write was the director's").
   */
  // MEMO-8.2
  @IsTest
  static void aValueChangedThenSetBackIsNotMarkedAgain() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
      Id swim = GuessTestCamp.idOf(season.Id, 'Swim');
      Id hall = GuessTestCamp.idOf(season.Id, 'Hall');
      Id bunk = GuessTestCamp.idOf(season.Id, 'Bunk 1');
      Id boating = GuessTestCamp.idOf(season.Id, 'Boating');
      Id juniors = GuessTestCamp.divisionOf(season.Id, 'Juniors');
      Id seniors = GuessTestCamp.divisionOf(season.Id, 'Seniors');

      Test.startTest();
      GuessTestCamp.saveRow(
        new Activity__c(Id = swim, TimesPerWeekMax__c = 3),
        new Activity__c(Id = swim, TimesPerWeekMax__c = 2)
      );
      GuessTestCamp.saveRow(
        new Activity__c(Id = swim, TimesPerWeekMax__c = 2),
        new Activity__c(Id = swim, TimesPerWeekMax__c = 3)
      );
      GuessTestCamp.saveRow(
        new Location__c(Id = hall, GroupsThatFit__c = 5),
        new Location__c(Id = hall, GroupsThatFit__c = 4)
      );
      GuessTestCamp.saveRow(
        new Location__c(Id = hall, GroupsThatFit__c = 4),
        new Location__c(Id = hall, GroupsThatFit__c = 5)
      );
      Database.update(
        new Group__c(Id = bunk, Division__c = seniors),
        AccessLevel.USER_MODE
      );
      Database.update(
        new Group__c(Id = bunk, Division__c = juniors),
        AccessLevel.USER_MODE
      );
      ActivityEligibility__c added = new ActivityEligibility__c(
        Activity__c = boating,
        Division__c = juniors
      );
      Database.insert(added, AccessLevel.USER_MODE);
      Database.delete(added, AccessLevel.USER_MODE);
      Set<String> shown = GuessTestCamp.marks(season.Id);
      Test.stopTest();

      Assert.areEqual(
        new Set<String>{ 'Swim|who', 'Boating|often' },
        shown,
        'each value back as guessed, and none of them marked; the others as they were'
      );
      Assert.areEqual(
        new Set<String>{ '|Swim|who', '|Boating|often' },
        GuessTestCamp.learned(camp.Id),
        'forgotten, not kept as guesses'
      );
    }
  }

  /**
   * A second import of the same file names the records it matched as guessed again: a value a
   * person said looks right stays unmarked; only what a save made is ever marked.
   */
  // MEMO-8.2
  @IsTest
  static void aSecondImportNeverMarksAConfirmedValueAgain() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
      Id swim = GuessTestCamp.idOf(season.Id, 'Swim');
      SetupGuessesController.confirmGuess(swim, 'often');
      Map<String, Object> again = ImportTestPlans.emptyPlan(season.Id);
      again.put(
        'guessed',
        new List<Object>{
          GuessTestCamp.guessed(
            'Activity',
            String.valueOf(swim),
            new List<Object>{ 'often', 'who' }
          )
        }
      );

      Test.startTest();
      GuessTestCamp.imported(again);
      Set<String> shown = GuessTestCamp.marks(season.Id);
      Test.stopTest();

      Assert.isFalse(shown.contains('Swim|often'), '' + shown);
      Assert.isTrue(shown.contains('Swim|who'), 'the first guess stays');
    }
  }

  /** "Same location?": the number that fits is the director's pick, even the one guessed. */
  // MEMO-8.2
  @IsTest
  static void aMergedPlaceIsTheDirectors() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
      Id hall = GuessTestCamp.idOf(season.Id, 'Hall');
      Location__c twin = new Location__c(
        Season__c = season.Id,
        Name = 'hall',
        GroupsThatFit__c = 2
      );
      Database.insert(twin, AccessLevel.USER_MODE);

      // The places as the merge's question showed them.
      List<Location__c> seen = [
        SELECT Id, Name, LocationType__c, GroupsThatFit__c
        FROM Location__c
        WHERE Id IN :new Set<Id>{ hall, twin.Id }
        WITH USER_MODE
      ];

      Test.startTest();
      SetupTablesController.mergeLocations(hall, 4, seen);
      Set<String> shown = GuessTestCamp.marks(season.Id);
      Test.stopTest();

      Assert.isFalse(shown.contains('Hall|fits'), '' + shown);
    }
  }

  /**
   * A scheduler who can't read the camp's remembered answers (an admin narrowed them) changes a
   * guessed value: the save goes through, and the guess goes with it, kept as an event.
   */
  // MEMO-8.2
  @IsTest
  static void aGuessGoesWithAChangeWhateverTheSaversAccess() {
    User narrowed = NarrowedScheduler.schedulerWithoutAnswers();
    Season__c season;
    Camp__c camp;
    System.runAs(ShoreshTestData.scheduler()) {
      camp = ShoreshTestData.camp('Maple Grove (made up)');
      season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
    }
    Id swim = [
      SELECT Id
      FROM Activity__c
      WHERE Season__c = :season.Id AND Name = 'Swim'
      WITH SYSTEM_MODE
    ]
    .Id;

    Test.startTest();
    System.runAs(narrowed) {
      GuessTestCamp.saveRow(
        new Activity__c(Id = swim, TimesPerWeekMax__c = 3),
        new Activity__c(Id = swim, TimesPerWeekMax__c = 2)
      );
    }
    Test.stopTest();

    Assert.areEqual(5, GuessTestCamp.guessRows(), 'Swim\'s how often is gone');
    Assert.areEqual(
      1,
      [
        SELECT COUNT()
        FROM LearnedEvent__c
        WHERE Camp__c = :camp.Id AND What__c = :LearnedEvents.FORGOTTEN
        WITH SYSTEM_MODE
      ]
    );
  }

  /**
   * Someone else forgets the guess (their Looks right or save) between this save's read and its
   * delete: the save goes on, and only what this save forgot is kept as an event.
   */
  // MEMO-8.2
  @IsTest
  static void aGuessForgottenMeanwhileLeavesTheSaveAlone() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
      Id swim = GuessTestCamp.idOf(season.Id, 'Swim');

      Test.startTest();
      SetupGuessForget.goneFirst = true;
      GuessTestCamp.saveRow(
        new Activity__c(Id = swim, TimesPerWeekMax__c = 3),
        new Activity__c(Id = swim, TimesPerWeekMax__c = 2)
      );
      SetupGuessForget.goneFirst = false;
      Test.stopTest();

      Assert.isFalse(GuessTestCamp.marks(season.Id).contains('Swim|often'));
      Assert.areEqual(0, GuessTestCamp.guessesForgotten(camp.Id));
    }
  }

  /**
   * Deleted on Camp Setup (a place, a group, an activity), or with its program: no mark and no
   * line for it; the same name set up again by hand is the director's.
   */
  // MEMO-8.3
  @IsTest
  static void aDeletedThingShowsNoMark() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.deletablePlan(season.Id));

      Test.startTest();
      SeasonSetupController.deleteRecord(GuessTestCamp.idOf(season.Id, 'Swim'));
      SeasonSetupController.deleteRecord(GuessTestCamp.idOf(season.Id, 'Hall'));
      SeasonSetupController.deleteRecord(
        GuessTestCamp.idOf(season.Id, 'Bunk 1')
      );
      Activity__c again = ShoreshTestData.activity(season.Id, 'Swim', null);
      again.TimesPerWeekMin__c = 1;
      again.TimesPerWeekMax__c = 2;
      Database.insert(again, AccessLevel.USER_MODE);
      Set<String> shown = GuessTestCamp.marks(season.Id);
      Set<String> listed = GuessTestCamp.learned(camp.Id);
      Test.stopTest();

      Assert.areEqual(
        new Set<String>{ 'Boating|often', 'Boating|who' },
        shown,
        'Swim set up again is not marked'
      );
      Assert.areEqual(
        new Set<String>{ '|Boating|often', '|Boating|who' },
        listed
      );
    }
  }

  /** A program deleted takes its groups with it, whose trigger never runs. */
  // MEMO-8.3
  @IsTest
  static void aProgramDeletedTakesItsGroupsMarks() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.deletablePlan(season.Id));

      Test.startTest();
      SeasonSetupController.deleteRecord(GuessTestCamp.programOf(season.Id));
      Set<String> listed = GuessTestCamp.learned(camp.Id);
      Test.stopTest();

      Assert.isFalse(listed.contains('Main|Bunk 1|division'), '' + listed);
      Assert.isTrue(listed.contains('|Swim|often'), '' + listed);
    }
  }

  /** Delete season: nothing of it is listed on What Shoresh has learned. */
  // MEMO-8.3
  @IsTest
  static void aSeasonDeletedLeavesNoGuessListed() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));

      Test.startTest();
      SeasonSetupController.deleteRecord(season.Id);
      Test.stopTest();

      Assert.areEqual(new Set<String>(), GuessTestCamp.learned(camp.Id));
    }
  }

  /**
   * INGEST-5.8: an import that removes a guessed activity (only activities, fixed and recurring
   * activities can be removed), then Undo of that import: it comes back marked as it was.
   */
  // MEMO-8.3
  @IsTest
  static void anActivityBroughtBackByUndoIsMarkedAsItWas() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.deletablePlan(season.Id));
      Id boating = GuessTestCamp.idOf(season.Id, 'Boating');
      Map<String, Object> second = ImportTestPlans.emptyPlan(season.Id);
      second.put(
        'removals',
        new List<Object>{
          new Map<String, Object>{ 'id' => boating, 'name' => 'Boating' }
        }
      );
      String sent = ImportTestStamps.lastYearSeen(JSON.serialize(second));

      Test.startTest();
      ImportSetupSaves.Result removed = ImportController.saveSetup(sent);
      Set<String> whileGone = GuessTestCamp.marks(season.Id);
      ImportController.undoImport(removed.importId);
      Test.stopTest();

      Assert.isFalse(whileGone.contains('Boating|often'), '' + whileGone);
      Assert.areEqual(GuessTestCamp.ALL_MARKS, GuessTestCamp.marks(season.Id));
      Assert.isTrue(GuessTestCamp.learned(camp.Id).contains('|Boating|often'));
    }
  }

  /** The Recycle Bin brings a deleted activity back: marked as it was. */
  // MEMO-8.3
  @IsTest
  static void anActivityFromTheRecycleBinIsMarkedAsItWas() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.deletablePlan(season.Id));
      Id swim = GuessTestCamp.idOf(season.Id, 'Swim');
      SeasonSetupController.deleteRecord(swim);

      Test.startTest();
      Database.undelete(new List<Id>{ swim }, true, AccessLevel.USER_MODE);
      Test.stopTest();

      Assert.areEqual(GuessTestCamp.ALL_MARKS, GuessTestCamp.marks(season.Id));
    }
  }

  /** A value said to look right, then its record deleted and brought back: still not marked. */
  // MEMO-8.2, MEMO-8.3
  @IsTest
  static void aConfirmedValueStaysConfirmedThroughADeleteAndBack() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.deletablePlan(season.Id));
      Id swim = GuessTestCamp.idOf(season.Id, 'Swim');
      SetupGuessesController.confirmGuess(swim, 'often');
      SeasonSetupController.deleteRecord(swim);

      Test.startTest();
      Database.undelete(new List<Id>{ swim }, true, AccessLevel.USER_MODE);
      Test.stopTest();

      Set<String> shown = GuessTestCamp.marks(season.Id);
      Assert.isFalse(shown.contains('Swim|often'), '' + shown);
      Assert.isTrue(shown.contains('Swim|who'), '' + shown);
    }
  }

  /**
   * A division deleted on Salesforce's record page takes its groups with it, whose own trigger
   * never runs: no mark and no line for them.
   */
  // MEMO-8.3
  @IsTest
  static void aDivisionDeletedTakesItsGroupsMarks() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.deletablePlan(season.Id));
      Id juniors = GuessTestCamp.divisionOf(season.Id, 'Juniors');

      Test.startTest();
      Database.delete(new Division__c(Id = juniors), AccessLevel.USER_MODE);
      Test.stopTest();

      Set<String> shown = GuessTestCamp.marks(season.Id);
      Set<String> listed = GuessTestCamp.learned(camp.Id);
      Assert.isFalse(shown.contains('Bunk 1|division|Juniors'), '' + shown);
      Assert.isTrue(shown.contains('Swim|often'), 'the rest still marked');
      Assert.isFalse(listed.contains('Main|Bunk 1|division'), '' + listed);
      Assert.isTrue(listed.contains('|Swim|often'), '' + listed);
      Assert.areEqual(6, GuessTestCamp.guessRows(), 'Bunk 1\'s guess is kept');
    }
  }

  /** Looks right by someone who can see the record but not change it is refused. */
  // MEMO-8.2
  @IsTest
  static void looksRightNeedsAccessToChangeTheRecord() {
    User readOnly = NarrowedScheduler.readOnlyScheduler();
    Id swim;
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
      swim = GuessTestCamp.idOf(season.Id, 'Swim');
    }
    String refusal;
    Test.startTest();
    System.runAs(readOnly) {
      try {
        SetupGuessesController.confirmGuess(swim, 'often');
      } catch (AuraHandledException e) {
        refusal = e.getMessage();
      }
    }
    Test.stopTest();
    Assert.areEqual(
      'You don\'t have access to change this. Ask the person who set it up, or a Salesforce admin.',
      refusal
    );
    Assert.areEqual(6, GuessTestCamp.guessRows(), 'nothing forgotten');
  }

  /** Outside a record's own trigger, nothing can name records for the forget: refused. */
  // MEMO-8.2
  @IsTest
  static void aCallerOutsideASaveCannotForget() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
      Id swim = GuessTestCamp.idOf(season.Id, 'Swim');
      String refusal;

      Test.startTest();
      try {
        SetupGuessTriggers.activitiesSaved(
          new List<Activity__c>{
            new Activity__c(
              Id = swim,
              TimesPerWeekMin__c = 1,
              TimesPerWeekMax__c = 3,
              NoWeeklyMax__c = false
            )
          },
          new Map<Id, Activity__c>{
            swim => new Activity__c(
              Id = swim,
              TimesPerWeekMin__c = 1,
              TimesPerWeekMax__c = 2,
              NoWeeklyMax__c = false
            )
          }
        );
      } catch (ShoreshException e) {
        refusal = e.getMessage();
      }
      Test.stopTest();

      Assert.areEqual(
        'Only a record\'s own save forgets what was guessed about it.',
        refusal
      );
      Assert.areEqual(6, GuessTestCamp.guessRows(), 'nothing forgotten');
    }
  }

  /** Looks right's own check, at the forget: a record the person can only see is refused. */
  // MEMO-8.2
  @IsTest
  static void lookedAtRefusesARecordThePersonCannotChange() {
    User readOnly = NarrowedScheduler.readOnlyScheduler();
    Id swim;
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
      swim = GuessTestCamp.idOf(season.Id, 'Swim');
    }
    String refusal;
    Test.startTest();
    System.runAs(readOnly) {
      try {
        SetupGuessForget.lookedAt(swim, SetupGuessValues.OFTEN);
      } catch (ShoreshException e) {
        refusal = e.getMessage();
      }
    }
    Test.stopTest();
    Assert.areEqual(
      'You don\'t have access to change this. Ask the person who set it up, or a Salesforce admin.',
      refusal
    );
    Assert.areEqual(6, GuessTestCamp.guessRows(), 'nothing forgotten');
  }

  /** The import screen's remembered answers leave what Shoresh guessed out: none of the 5,000. */
  @IsTest
  static void theImportScreensAnswersLeaveGuessesOut() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
      ImportAnswers.rememberEach(
        camp.Id,
        new Map<String, String>{ 'kind|Lunch' => 'fixed' }
      );

      Test.startTest();
      List<ImportAnswers.Answer> answers = ImportController.getAnswers(camp.Id);
      Test.stopTest();

      Assert.areEqual(6, GuessTestCamp.guessRows());
      Set<String> keys = new Set<String>();
      for (ImportAnswers.Answer answer : answers) {
        Assert.isFalse(
          answer.key.startsWith(SetupGuessValues.PREFIX),
          answer.key
        );
        keys.add(answer.key);
      }
      Assert.isTrue(keys.contains('kind|Lunch'), '' + keys);
    }
  }

  /**
   * The forget is scoped to what this request saved: a merge's pick naming a record no save of
   * this request touched forgets nothing.
   */
  // MEMO-8.2
  @IsTest
  static void onlyARecordThisRequestSavedLosesItsGuess() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
      Id hall = GuessTestCamp.idOf(season.Id, 'Hall');

      Test.startTest();
      SetupGuessForget.picked(hall, SetupGuessValues.FITS);
      Test.stopTest();

      Assert.isTrue(GuessTestCamp.marks(season.Id).contains('Hall|fits'));
      Assert.areEqual(6, GuessTestCamp.guessRows());
    }
  }

  /** Undo last import takes away what it added: nothing of it is marked or listed. */
  // MEMO-8.3
  @IsTest
  static void undoingTheImportLeavesNothingMarked() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      ImportSetupSaves.Result result = GuessTestCamp.imported(
        GuessTestCamp.guessedPlan(season.Id)
      );

      Test.startTest();
      ImportController.undoImport(result.importId);
      Test.stopTest();

      Assert.areEqual(new Set<String>(), GuessTestCamp.marks(season.Id));
      Assert.areEqual(new Set<String>(), GuessTestCamp.learned(camp.Id));
    }
  }
}
