/**
 * docs/import/review.md INGEST-5.10: Undo last import restores the camp as it was. Each test
 * takes the whole camp (CampSnapshot) before the import or Copy season, undoes it, and takes it
 * again: every record and every field must match. Acts as a scheduler, on GeneratedTestData's
 * made-up camp with an elective set added, built once for the class.
 */
@IsTest
private class ImportUndoAsItWasTest {
  // What the Undo job returned, and the queries it took.
  private static ImportUndo.Result undone;
  private static Integer undoQueries;

  @TestSetup
  static void setup() {
    User scheduler = ShoreshTestData.scheduler();
    Map<String, Id> ids;
    System.runAs(scheduler) {
      ids = GeneratedTestData.camp();
      ElectiveSet__c chugim = new ElectiveSet__c(
        Season__c = ids.get('Season'),
        Name = 'Chugim'
      );
      Database.insert(chugim, AccessLevel.USER_MODE);
      Offering__c swim = new Offering__c(
        ElectiveSet__c = chugim.Id,
        Activity__c = ids.get('Swim'),
        Seats__c = 12
      );
      Database.insert(swim, AccessLevel.USER_MODE);
      LinkedChoice__c doubleSwim = new LinkedChoice__c(
        ElectiveSet__c = chugim.Id,
        Name = 'Swim double',
        Offering__c = swim.Id,
        AppliesTo__c = 'OnlyThese',
        SortOrder__c = 1
      );
      Database.insert(doubleSwim, AccessLevel.USER_MODE);
      Database.insert(
        new List<SObject>{
          new LinkedChoiceTime__c(
            LinkedChoice__c = doubleSwim.Id,
            Weekday__c = 'Monday',
            TimeBlock__c = ids.get('Period 1')
          ),
          new Coverage__c(
            Season__c = ids.get('Season'),
            LinkedChoice__c = doubleSwim.Id,
            Division__c = ids.get('Juniors')
          )
        },
        AccessLevel.USER_MODE
      );
      // A block with no name of its own is named by its times, and follows them.
      Database.update(
        new TimeBlock__c(Id = ids.get('Period 2'), Name = null),
        AccessLevel.USER_MODE
      );
    }
    ids.put('Scheduler', scheduler.Id);
    KeptCamp.keepIds(ids);
  }

  private static Season__c season(Map<String, Id> kept) {
    return [
      SELECT Id, Name, StartDate__c
      FROM Season__c
      WHERE Id = :kept.get('Season')
      WITH SYSTEM_MODE
    ];
  }

  /**
   * Copy season and Undo are each a request of their own. Undo runs as a job, which a test runs
   * at Test.stopTest() with limits of its own.
   */
  private class UndoJob implements Queueable {
    private final Id importId;
    UndoJob(Id importId) {
      this.importId = importId;
    }
    public void execute(QueueableContext context) {
      undone = ImportController.undoImport(importId);
      undoQueries = Limits.getQueries();
    }
  }

  /** Copies the kept season as 'Next summer' and returns the copy's Id. */
  private static Id copySeason(Map<String, Id> kept) {
    Season__c last = season(kept);
    return SeasonSetupController.copySeason(
      last.Id,
      'Next summer',
      last.StartDate__c.addDays(364)
    );
  }

  @IsTest
  static void ingest510UndoingCopySeasonTakesTheWholeCopyAway() {
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(new User(Id = kept.get('Scheduler'))) {
      String before = CampSnapshot.of();
      Test.startTest();
      Id copyId = copySeason(kept);
      System.enqueueJob(new UndoJob(ImportUndo.latest(copyId)));
      Test.stopTest();
      // Bound: undoing a season copy deletes everything the copy made: measured 46 (2026-11-25).
      // Measured + 5 would go over the bar's 50, so the bar itself is the bound.
      Assert.isTrue(undoQueries < 50, 'queries: ' + undoQueries);
      Assert.isTrue(undone.seasonRemoved);
      Assert.areEqual(new List<String>(), undone.keptEdited);
      Assert.areEqual(new List<String>(), undone.keptInUse);
      Assert.areEqual(before, CampSnapshot.of());
    }
  }

  // INGEST-2.22, INGEST-5.10: a season copied after a rename keeps the old names, the import
  // screens in the copy read what the copy brought in, and its Undo takes the whole copy away.
  @IsTest
  static void ingest510ACopyAfterARenameIsReadAndUndoneWhole() {
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(new User(Id = kept.get('Scheduler'))) {
      Database.update(
        new List<SObject>{
          new Activity__c(Id = kept.get('Swim'), Name = 'Swimming'),
          new Division__c(Id = kept.get('Juniors'), Name = 'Cubs'),
          new Group__c(Id = kept.get('Group A'), Name = 'Otters')
        },
        AccessLevel.USER_MODE
      );
      String before = CampSnapshot.of();
      Test.startTest();
      Id copyId = copySeason(kept);
      ImportProvenance.Standing standing = ImportController.getImported(copyId);
      // The copy keeps each old name (INGEST-2.22), read before Undo takes it away.
      Map<String, String> former = new Map<String, String>();
      for (Activity__c copied : [
        SELECT Name, FormerNames__c
        FROM Activity__c
        WHERE Season__c = :copyId AND Name = 'Swimming'
      ]) {
        former.put(copied.Name, copied.FormerNames__c);
      }
      for (Division__c copied : [
        SELECT Name, FormerNames__c
        FROM Division__c
        WHERE Program__r.Season__c = :copyId AND Name = 'Cubs'
      ]) {
        former.put(copied.Name, copied.FormerNames__c);
      }
      for (Group__c copied : [
        SELECT Name, FormerNames__c
        FROM Group__c
        WHERE Division__r.Program__r.Season__c = :copyId AND Name = 'Otters'
      ]) {
        former.put(copied.Name, copied.FormerNames__c);
      }
      System.enqueueJob(new UndoJob(ImportUndo.latest(copyId)));
      Test.stopTest();
      Assert.areEqual(
        new Map<String, String>{
          'Swimming' => 'Swim',
          'Cubs' => 'Juniors',
          'Otters' => 'Group A'
        },
        former
      );
      Assert.isFalse(standing.untouched.isEmpty(), 'the copy is read');
      Assert.isTrue(undone.seasonRemoved);
      Assert.areEqual(new List<String>(), undone.keptEdited);
      Assert.areEqual(new List<String>(), undone.keptInUse);
      Assert.areEqual(before, CampSnapshot.of());
    }
  }

  @IsTest
  static void ingest510ACopyChangedSinceKeepsTheChangeAndItsSeason() {
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(new User(Id = kept.get('Scheduler'))) {
      Test.startTest();
      Id copyId = copySeason(kept);
      Activity__c swim = [
        SELECT Id
        FROM Activity__c
        WHERE Season__c = :copyId AND Name = 'Swim'
      ];
      swim.Length__c = 2;
      Database.update(swim, AccessLevel.USER_MODE);
      Id importId = ImportUndo.latest(copyId);
      System.enqueueJob(new UndoJob(importId));
      Test.stopTest();
      Assert.isFalse(undone.seasonRemoved);
      Assert.areEqual(new List<String>{ 'Swim' }, undone.keptEdited);
      Assert.isTrue(
        undone.keptInUse.contains('Next summer'),
        String.valueOf(undone.keptInUse)
      );
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM Activity__c WHERE Season__c = :copyId]
      );
      Assert.isNotNull(
        [SELECT UndoneAt__c FROM Import__c WHERE Id = :importId].UndoneAt__c
      );
    }
  }

  @IsTest
  static void ingest510WhatTriggersWorkedOutGoesBackToo() {
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(new User(Id = kept.get('Scheduler'))) {
      Id seasonId = kept.get('Season');
      Id period2 = kept.get('Period 2');
      String before = CampSnapshot.of();
      Map<String, Object> plan = ImportTestPlans.emptyPlan(seasonId);
      // Period 2 moves: its name follows its times (TimeBlockTriggerHandler).
      ImportTestPlans.add(
        plan,
        'timeBlocks',
        ImportTestPlans.entry(
          new List<Object>{
            'key',
            period2,
            'id',
            period2,
            'start',
            '10:15',
            'end',
            '11:00'
          }
        )
      );
      // Flagpole moves to Period 2: its last block is worked out again
      // (SetTimeItemTriggerHandler).
      ImportTestPlans.add(
        plan,
        'fixedActivities',
        ImportTestPlans.entry(
          new List<Object>{
            'key',
            kept.get('Flagpole'),
            'id',
            kept.get('Flagpole'),
            'blockKey',
            period2,
            'length',
            1
          }
        )
      );
      // The import and Undo are each a request: the import gets limits of its own.
      Test.startTest();
      Id importId = ImportController.saveSetup(
          ImportTestStamps.lastYearSeen(JSON.serialize(plan))
        )
        .importId;
      Test.stopTest();
      TimeBlock__c moved = [
        SELECT Name
        FROM TimeBlock__c
        WHERE Id = :period2
      ];
      FixedActivity__c flagpole = [
        SELECT LastTimeBlock__c
        FROM FixedActivity__c
        WHERE Id = :kept.get('Flagpole')
      ];
      Assert.isTrue(moved.Name.contains('10:15'), moved.Name);
      Assert.areEqual(period2, flagpole.LastTimeBlock__c);
      ImportController.undoImport(importId);
      Assert.areEqual(before, CampSnapshot.of());
    }
  }

  @IsTest
  static void ingest510UndoBringsBackAChangedBlocksNote() {
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(new User(Id = kept.get('Scheduler'))) {
      Id period1 = kept.get('Period 1');
      Id period2 = kept.get('Period 2');
      // Flagpole covers Period 1 and 2; then a block is added between them, so its blocks have
      // changed and Needs attention says so (its last time block is still Period 2).
      Database.update(
        new FixedActivity__c(Id = kept.get('Flagpole'), Length__c = 2),
        AccessLevel.USER_MODE
      );
      Database.insert(
        new TimeBlock__c(
          Program__c = kept.get('Main'),
          Name = 'Snack',
          StartTime__c = Time.newInstance(9, 45, 0, 0),
          EndTime__c = Time.newInstance(9, 55, 0, 0),
          PartOfDay__c = 'Morning',
          SortOrder__c = 9.5
        ),
        AccessLevel.USER_MODE
      );
      String before = CampSnapshot.of();
      Map<String, Object> plan = ImportTestPlans.emptyPlan(kept.get('Season'));
      ImportTestPlans.add(
        plan,
        'fixedActivities',
        ImportTestPlans.entry(
          new List<Object>{
            'key',
            kept.get('Flagpole'),
            'id',
            kept.get('Flagpole'),
            'blockKey',
            period1,
            'length',
            1
          }
        )
      );
      // The import works Flagpole's last block out again (Period 1); Undo is a job of its own.
      Test.startTest();
      Id importId = ImportController.saveSetup(
          ImportTestStamps.lastYearSeen(JSON.serialize(plan))
        )
        .importId;
      System.enqueueJob(new UndoJob(importId));
      Test.stopTest();
      Assert.areEqual(
        period2,
        [
          SELECT LastTimeBlock__c
          FROM FixedActivity__c
          WHERE Id = :kept.get('Flagpole')
        ]
        .LastTimeBlock__c,
        'Undo put the note back'
      );
      Assert.areEqual(before, CampSnapshot.of());
    }
  }

  /**
   * A season's delete clears its own rows first (SeasonTriggerHandler): this camp has fixed and
   * recurring activities, who a recurring activity and a linked choice cover, an elective set,
   * its offering and linked choice. Every one goes with the season, none refused.
   */
  @IsTest
  static void aSeasonWithItsItemsAndElectivesIsDeletedWhole() {
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(new User(Id = kept.get('Scheduler'))) {
      Id seasonId = kept.get('Season');
      Assert.isTrue(
        [SELECT COUNT() FROM Coverage__c WHERE Season__c = :seasonId] >= 2,
        'covered by a recurring activity and a linked choice'
      );
      Test.startTest();
      Database.delete(seasonId, true, AccessLevel.USER_MODE);
      Test.stopTest();
      Assert.areEqual(0, [SELECT COUNT() FROM Season__c WITH SYSTEM_MODE]);
      Assert.areEqual(0, [SELECT COUNT() FROM Coverage__c WITH SYSTEM_MODE]);
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM FixedActivity__c WITH SYSTEM_MODE]
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM RecurringActivity__c WITH SYSTEM_MODE]
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM LinkedChoice__c WITH SYSTEM_MODE]
      );
      Assert.areEqual(0, [SELECT COUNT() FROM ElectiveSet__c WITH SYSTEM_MODE]);
      Assert.areEqual(0, [SELECT COUNT() FROM Activity__c WITH SYSTEM_MODE]);
    }
  }
}
