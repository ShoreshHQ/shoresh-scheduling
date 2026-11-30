/**
 * Copy season of a large camp (CORE-6.22) fully set up, and its Undo (INGEST-5.10): the import
 * record Undo needs is longer than one field holds (131,072 characters), so it is kept across
 * the import's fields and read back whole, and Undo takes the whole copy away. The camp is
 * LargeCampTestData's (40 bunks in four divisions, 10 time blocks) with 70 activities, each one
 * open to 35 of the bunks (who can do it, by bunk), two leaders and two boxes of When it runs
 * off; 100 staff; four elective sets of 20 offerings each; recurring activities; and every bunk
 * away one week. Measured 2026-11-30: the same camp with 60 activities came to 122,456
 * characters, near the 131,072 one field holds, so a large camp can need more. Synthetic camp,
 * made by a scheduler.
 */
@IsTest
private class LargeCampCopyTest {
  private static final Integer ACTIVITY_COUNT = 70;
  private static final Integer BUNKS_PER_ACTIVITY = 35;
  private static final Integer STAFF_COUNT = 100;

  // What the Undo job returned, and what it used.
  private static ImportUndo.Result undone;
  private static Integer undoCpu;

  private class UndoJob implements Queueable {
    private final Id importId;
    UndoJob(Id importId) {
      this.importId = importId;
    }
    public void execute(QueueableContext context) {
      undone = ImportController.undoImport(importId);
      undoCpu = Limits.getCpuTime();
    }
  }

  @TestSetup
  static void makeCamp() {
    User scheduler = ShoreshTestData.scheduler();
    Map<String, Id> ids;
    System.runAs(scheduler) {
      ids = LargeCampTestData.camp();
      SetTimeGuard.defer();
      try {
        fillIn(ids);
      } finally {
        SetTimeGuard.resume();
      }
    }
    ids.put('Scheduler', scheduler.Id);
    KeptCamp.keepIds(ids);
  }

  /** Everything else Copy season copies, at a large camp's size. */
  private static void fillIn(Map<String, Id> ids) {
    Camp big = new Camp(ids);
    big.activitiesAndStaff();
    big.perActivity();
    big.away(ids.get('Week 2'));
    big.electives();
    big.recurring(ids.get('Main'));
  }

  /** The large camp's season as read back, filled in a kind at a time (one kind a save). */
  private class Camp {
    private final Id seasonId;
    private List<Activity__c> activities;
    private List<StaffMember__c> staff = new List<StaffMember__c>();
    private final List<Group__c> bunks;
    private final List<Division__c> divisions;
    private final List<TimeBlock__c> blocks;

    private Camp(Map<String, Id> ids) {
      seasonId = ids.get('Season');
      bunks = [
        SELECT Id
        FROM Group__c
        WHERE Division__r.Program__r.Season__c = :seasonId
        ORDER BY SortOrder__c
      ];
      divisions = [
        SELECT Id
        FROM Division__c
        WHERE Program__r.Season__c = :seasonId
        ORDER BY SortOrder__c
      ];
      blocks = [
        SELECT Id
        FROM TimeBlock__c
        WHERE Program__r.Season__c = :seasonId
        ORDER BY SortOrder__c
      ];
    }

    /** 70 activities in all, at the camp's places, and 100 staff. */
    private void activitiesAndStaff() {
      List<Location__c> places = [
        SELECT Id
        FROM Location__c
        WHERE Season__c = :seasonId
        ORDER BY Name
      ];
      List<Activity__c> more = new List<Activity__c>();
      for (
        Integer a = LargeCampTestData.LARGE_ACTIVITIES; a < ACTIVITY_COUNT; a++
      ) {
        more.add(
          ShoreshTestData.activity(
            seasonId,
            'Activity ' + (a + 1),
            places[Math.mod(a, places.size())].Id
          )
        );
      }
      Database.insert(more, AccessLevel.SYSTEM_MODE);
      activities = [
        SELECT Id
        FROM Activity__c
        WHERE Season__c = :seasonId
        ORDER BY Name
      ];
      for (Integer s = 0; s < STAFF_COUNT; s++) {
        staff.add(
          new StaffMember__c(Season__c = seasonId, Name = 'Staff ' + s)
        );
      }
      Database.insert(staff, AccessLevel.SYSTEM_MODE);
    }

    /** Each activity open to 35 bunks, with two leaders and two boxes of When it runs off. */
    private void perActivity() {
      List<ActivityEligibility__c> who = new List<ActivityEligibility__c>();
      List<ActivityLeader__c> leaders = new List<ActivityLeader__c>();
      List<ActivityOffTime__c> offTimes = new List<ActivityOffTime__c>();
      for (Integer a = 0; a < activities.size(); a++) {
        for (Integer b = 0; b < BUNKS_PER_ACTIVITY; b++) {
          who.add(
            new ActivityEligibility__c(
              Activity__c = activities[a].Id,
              Group__c = bunks[Math.mod(a + b, bunks.size())].Id
            )
          );
        }
        for (Integer l = 0; l < 2; l++) {
          leaders.add(
            new ActivityLeader__c(
              Activity__c = activities[a].Id,
              StaffMember__c = staff[Math.mod(2 * a + l, STAFF_COUNT)].Id
            )
          );
          offTimes.add(
            new ActivityOffTime__c(
              Activity__c = activities[a].Id,
              TimeBlock__c = blocks[Math.mod(a, blocks.size())].Id,
              Day__c = l == 0 ? 'Monday' : 'Tuesday'
            )
          );
        }
      }
      Database.insert(who, AccessLevel.SYSTEM_MODE);
      Database.insert(leaders, AccessLevel.SYSTEM_MODE);
      Database.insert(offTimes, AccessLevel.SYSTEM_MODE);
    }

    /** Every bunk away one week. */
    private void away(Id weekId) {
      List<WeekException__c> rows = new List<WeekException__c>();
      for (Group__c bunk : bunks) {
        rows.add(new WeekException__c(Week__c = weekId, Group__c = bunk.Id));
      }
      Database.insert(rows, AccessLevel.SYSTEM_MODE);
    }

    /** Four elective sets, each in a time block of its own every day, with 20 offerings. */
    private void electives() {
      List<ElectiveSet__c> sets = new List<ElectiveSet__c>();
      for (Integer e = 0; e < 4; e++) {
        sets.add(
          new ElectiveSet__c(
            Season__c = seasonId,
            Name = 'Electives ' + (e + 1),
            TimeBlock__c = blocks[6 + e].Id,
            Monday__c = true,
            Tuesday__c = true,
            Wednesday__c = true,
            Thursday__c = true,
            Friday__c = true
          )
        );
      }
      Database.insert(sets, AccessLevel.SYSTEM_MODE);
      List<Offering__c> offerings = new List<Offering__c>();
      List<Coverage__c> setsFor = new List<Coverage__c>();
      for (ElectiveSet__c electiveSet : sets) {
        for (Integer o = 0; o < 20; o++) {
          offerings.add(
            new Offering__c(
              ElectiveSet__c = electiveSet.Id,
              Activity__c = activities[40 + o].Id,
              Seats__c = 15
            )
          );
        }
        for (Division__c division : divisions) {
          setsFor.add(
            new Coverage__c(
              Season__c = seasonId,
              ElectiveSet__c = electiveSet.Id,
              Division__c = division.Id
            )
          );
        }
      }
      Database.insert(offerings, AccessLevel.SYSTEM_MODE);
      Database.insert(setsFor, AccessLevel.SYSTEM_MODE);
    }

    /** A recurring activity on Monday in each of four time blocks, one division each. */
    private void recurring(Id programId) {
      List<RecurringActivity__c> rests = new List<RecurringActivity__c>();
      for (Integer r = 0; r < 4; r++) {
        rests.add(
          new RecurringActivity__c(
            Name = 'Rest ' + (r + 1),
            Program__c = programId,
            TimeBlock__c = blocks[2 + r].Id,
            Length__c = 1,
            Monday__c = true
          )
        );
      }
      Database.insert(rests, AccessLevel.SYSTEM_MODE);
      List<Coverage__c> covers = new List<Coverage__c>();
      for (Integer r = 0; r < rests.size(); r++) {
        covers.add(
          new Coverage__c(
            Season__c = seasonId,
            RecurringActivity__c = rests[r].Id,
            Division__c = divisions[r].Id
          )
        );
      }
      Database.insert(covers, AccessLevel.SYSTEM_MODE);
    }
  }

  // INGEST-5.10, CORE-6.22: a large camp's copy needs more than one field for Undo's record, is
  // kept across them, and its Undo reads it back whole and takes the whole copy away.
  @IsTest
  static void ingest510ALargeCampsCopyNeedsMoreThanOneFieldAndIsUndoneWhole() {
    Map<String, Id> kept = KeptCamp.keptIds();
    System.runAs(new User(Id = kept.get('Scheduler'))) {
      Season__c last = [
        SELECT Id, StartDate__c
        FROM Season__c
        WHERE Id = :kept.get('Season')
      ];
      Test.startTest();
      Id copyId = SeasonSetupController.copySeason(
        last.Id,
        'Next summer',
        last.StartDate__c.addDays(364)
      );
      Integer copyQueries = Limits.getQueries();
      Integer copyCpu = Limits.getCpuTime();
      Import__c done = [
        SELECT Id, Created__c, Created2__c, Created3__c, Changed__c
        FROM Import__c
        WHERE Season__c = :copyId
      ];
      Integer copied = [
        SELECT COUNT()
        FROM ActivityEligibility__c
        WHERE Activity__r.Season__c = :copyId
      ];
      System.enqueueJob(new UndoJob(done.Id));
      Test.stopTest();
      Assert.areEqual(ACTIVITY_COUNT * BUNKS_PER_ACTIVITY, copied);
      String log = ImportLogged.createdOf(done);
      Assert.isTrue(
        log.length() > 131072,
        'Undo\'s record of the copy: ' + log.length() + ' characters'
      );
      Assert.areEqual(131072, done.Created__c.length(), 'the first field full');
      Assert.isNotNull(done.Created2__c, 'continued in the next');
      Assert.areEqual(
        log,
        done.Created__c + done.Created2__c + (done.Created3__c ?? '')
      );
      Assert.isTrue(copyQueries < 100, 'copy queries: ' + copyQueries);
      Assert.isTrue(copyCpu < 10000, 'copy CPU: ' + copyCpu);
      Assert.isTrue(undone.seasonRemoved, String.valueOf(undone));
      Assert.areEqual(new List<String>(), undone.keptEdited);
      Assert.areEqual(new List<String>(), undone.keptInUse);
      Assert.areEqual(0, [SELECT COUNT() FROM Season__c WHERE Id = :copyId]);
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM ActivityEligibility__c
          WHERE Activity__r.Season__c = :copyId
        ]
      );
      Assert.isTrue(undoCpu < 60000, 'Undo CPU: ' + undoCpu);
    }
  }
}
