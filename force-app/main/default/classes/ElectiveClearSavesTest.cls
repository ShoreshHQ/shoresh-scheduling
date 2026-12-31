/**
 * What end-of-season Clear says of its progress, week by week (ELECT-5.17), against real background
 * jobs: how many queries ten weeks cost, a job Salesforce ended, a mark with no job, Clears of
 * campers with no runs, and a run deleted while its Clear's job runs. Every test acts as a
 * scheduler and makes its records inside the same runAs. Names and numbers are made up.
 */
@IsTest
private class ElectiveClearSavesTest {
  private static final String STOPPED = 'A part of it couldn\'t be saved, so the rest wasn\'t.';
  private static final String ENDED = 'Salesforce stopped it before the end.';

  /** A job that only waits to be run: a Clear's marks need a job to be going on. */
  private class Idle implements Queueable {
    public void execute(QueueableContext context) {
      // Nothing to do: its status is all a mark reads.
      Assert.isNotNull(context.getJobId());
    }
  }

  /** A season of weeks, each with two final runs (two sets), and some campers. */
  private class Camp {
    Id seasonId;
    List<Id> weekIds = new List<Id>();
    List<List<Id>> runsOfWeek = new List<List<Id>>();
    List<Id> campers = new List<Id>();

    Camp(Integer weeks, Integer runsEach) {
      Camp__c camp = TestData.camp('Camp Willow');
      Season__c season = TestData.season(camp.Id, 'Summer 2026');
      seasonId = season.Id;
      Program__c program = TestData.program(seasonId, 'Main');
      List<ElectiveSet__c> sets = new List<ElectiveSet__c>();
      for (Integer i = 0; i < runsEach; i++) {
        sets.add(
          new ElectiveSet__c(Season__c = seasonId, Name = 'Chugim ' + i)
        );
      }
      Database.insert(sets, AccessLevel.USER_MODE);
      List<Week__c> made = TestData.weeks(seasonId, weeks);
      List<Schedule__c> schedules = new List<Schedule__c>();
      for (Week__c week : made) {
        weekIds.add(week.Id);
        schedules.add(
          new Schedule__c(
            Program__c = program.Id,
            Week__c = week.Id,
            Name = week.Name,
            Status__c = 'Draft',
            Origin__c = 'Manual'
          )
        );
      }
      Database.insert(schedules, AccessLevel.USER_MODE);
      List<ElectiveRun__c> runs = new List<ElectiveRun__c>();
      for (Integer w = 0; w < made.size(); w++) {
        for (ElectiveSet__c each : sets) {
          runs.add(
            new ElectiveRun__c(
              Season__c = seasonId,
              Name = each.Name + ' · ' + made[w].Name,
              ElectiveSet__c = each.Id,
              Week__c = made[w].Id,
              Schedule__c = schedules[w].Id,
              Status__c = 'Final',
              FinalizedAt__c = Datetime.newInstance(
                made[w].StartDate__c,
                Time.newInstance(9, 0, 0, 0)
              ),
              Revision__c = 3
            )
          );
        }
      }
      Database.insert(runs, AccessLevel.USER_MODE);
      for (Integer w = 0; w < made.size(); w++) {
        List<Id> ids = new List<Id>();
        for (Integer i = 0; i < sets.size(); i++) {
          ids.add(runs[w * sets.size() + i].Id);
        }
        runsOfWeek.add(ids);
      }
    }

    void addCampers(Integer count) {
      List<Camper__c> made = new List<Camper__c>();
      for (Integer i = 0; i < count; i++) {
        made.add(
          new Camper__c(
            Season__c = seasonId,
            Name = 'Synthetic Camper ' + i,
            CamperNumber__c = 'SYN-' + String.valueOf(i).leftPad(4, '0')
          )
        );
      }
      Database.insert(made, AccessLevel.USER_MODE);
      for (Camper__c camper : made) {
        campers.add(camper.Id);
      }
    }

    /** Marks every run of the weeks first..last (counting from 0) with one Clear's progress. */
    void mark(Integer first, Integer last, ElectiveRun__c save) {
      List<ElectiveRun__c> marks = new List<ElectiveRun__c>();
      for (Integer i = first; i <= last; i++) {
        for (Id runId : runsOfWeek[i]) {
          ElectiveRun__c each = save.clone(false);
          each.Id = runId;
          marks.add(each);
        }
      }
      Database.update(marks, AccessLevel.USER_MODE);
    }

    ElectiveClear.Picture picture() {
      return ElectiveSeatsController.clearPicture(seasonId);
    }

    ElectiveClear.Result clear(Id weekId) {
      ElectiveClear.ClearRequest request = new ElectiveClear.ClearRequest();
      request.seasonId = seasonId;
      request.weekId = weekId;
      request.stamp = picture().stamp;
      return ElectiveSeatsController.clearElectives(JSON.serialize(request));
    }

    String refusal(Id weekId) {
      try {
        clear(weekId);
      } catch (AuraHandledException e) {
        return e.getMessage();
      }
      Assert.fail('Refused');
      return null;
    }
  }

  private static List<ElectiveRun__c> runs(List<Id> ids) {
    List<ElectiveRun__c> result = new List<ElectiveRun__c>();
    for (Id runId : ids) {
      result.add(new ElectiveRun__c(Id = runId));
    }
    return result;
  }

  /** A Clear's progress as its runs are marked: of 9,000, going with its job, or stopped. */
  private static ElectiveRun__c save(Id job, Integer done, String problem) {
    return new ElectiveRun__c(
      SaveDone__c = done,
      SaveTotal__c = 9000,
      SaveProblem__c = problem,
      SaveJob__c = job
    );
  }

  private static Id aJob() {
    return System.enqueueJob(new Idle());
  }

  /** The queries one read of the season's picture takes. */
  private static Integer queriesOfARead(Camp camp) {
    Integer before = Limits.getQueries();
    camp.picture();
    return Limits.getQueries() - before;
  }

  // ELECT-5.17: each week's own progress is read in a few queries however many weeks and runs
  // carry it: the runs of one job are one read of it, and its end (a job Salesforce stopped) costs
  // the same for ten weeks as for one.
  @IsTest
  static void tenWeeksOfOneJobCostTheSameAsOneWeek() {
    System.runAs(TestData.scheduler()) {
      Camp camp = new Camp(10, 3);
      Id job = aJob();
      Id other = aJob();

      Test.startTest();
      Integer none = queriesOfARead(camp);
      camp.mark(0, 0, save(job, 10, null));
      Integer oneWeek = queriesOfARead(camp);
      // Ten weeks of three final runs each, one job; Week 1 still holding an older stopped mark.
      camp.mark(0, 9, save(job, 10, null));
      Integer tenWeeks = queriesOfARead(camp);
      camp.mark(0, 0, save(null, 4500, STOPPED));
      camp.mark(1, 9, save(other, 10, null));
      Integer withOldMarks = queriesOfARead(camp);
      ElectiveClear.Picture picture = camp.picture();
      Test.stopTest();

      Assert.areEqual(
        none + 1,
        oneWeek,
        'A going job is looked up once: ' + oneWeek
      );
      Assert.areEqual(
        oneWeek,
        tenWeeks,
        'Ten weeks of one job cost one week\'s: ' + tenWeeks
      );
      Assert.areEqual(
        oneWeek,
        withOldMarks,
        'An older stopped mark costs none: ' + withOldMarks
      );
      Assert.isFalse(picture.weeks[0].save.isSaving());
      Assert.areEqual(4500, picture.weeks[0].save.done.intValue());
      Assert.areEqual(10, picture.weeks[9].save.done.intValue());
    }
  }

  // ELECT-5.9, ELECT-5.17: a job Salesforce ended is read once, however many weeks carry it.
  @IsTest
  static void aJobSalesforceEndedIsReadOnceForTenWeeks() {
    User scheduler = TestData.scheduler();
    Camp camp;
    Id gone;
    Id oneWeeksGone;
    System.runAs(scheduler) {
      camp = new Camp(10, 3);
      Test.startTest();
      gone = aJob();
      oneWeeksGone = aJob();
    }
    System.abortJob(gone);
    System.abortJob(oneWeeksGone);
    Test.stopTest();

    System.runAs(scheduler) {
      camp.mark(0, 0, save(oneWeeksGone, 10, null));
      Integer oneWeek = queriesOfARead(camp);
      camp.mark(0, 9, save(gone, 10, null));
      Integer tenWeeks = queriesOfARead(camp);
      ElectiveClear.Picture picture = camp.picture();

      Assert.areEqual(
        oneWeek,
        tenWeeks,
        'Its end is looked up once: ' + tenWeeks
      );
      for (ElectiveClear.WeekCounts week : picture.weeks) {
        Assert.areEqual(ENDED, week.save.problem, week.name);
      }
    }
  }

  // ELECT-5.9: a mark with a total and no job is one whose job never started or is lost; it reads as
  // stopped, never going for ever, so it refuses nothing.
  @IsTest
  static void aMarkWithNoJobIsStoppedAndRefusesNothing() {
    System.runAs(TestData.scheduler()) {
      Camp camp = new Camp(3, 1);
      camp.mark(0, 0, save(null, 10, null));

      Test.startTest();
      ElectiveClear.Picture picture = camp.picture();
      ElectiveClear.Result result = camp.clear(camp.weekIds[1]);
      Test.stopTest();

      Assert.isFalse(picture.weeks[0].save.isSaving());
      Assert.areEqual(ENDED, picture.weeks[0].save.problem);
      Assert.areEqual(1, result.runs, 'Week 2 was cleared');
    }
  }

  // ELECT-5.9, ELECT-5.17: a mark whose job record is gone (a job Salesforce no longer lists, or
  // none ever made) is a dead save: stopped, never refusing every Clear for ever.
  @IsTest
  static void aSaveWhoseJobRecordIsGoneIsStoppedAndRefusesNothing() {
    System.runAs(TestData.scheduler()) {
      Camp camp = new Camp(3, 1);
      // An Id no job has: the season's own.
      Id vanished = camp.seasonId;
      camp.mark(0, 0, save(vanished, 10, null));

      Test.startTest();
      ElectiveClear.Picture picture = camp.picture();
      ElectiveClear.Result result = camp.clear(camp.weekIds[1]);
      Test.stopTest();

      Assert.isFalse(picture.weeks[0].save.isSaving());
      Assert.areEqual(ENDED, picture.weeks[0].save.problem);
      Assert.areEqual(1, result.runs, 'Week 2 was cleared');
    }
  }

  // ELECT-5.8, ELECT-5.17: a season's campers go in the job's own parts, after the seats and choices
  // they follow; the last takes the runs too, so thousands of campers never go in one request.
  @IsTest
  static void campersGoInTheJobsPartsAndTheLastTakesTheRuns() {
    System.runAs(TestData.scheduler()) {
      Camp camp = new Camp(1, 1);
      camp.addCampers(6);
      List<Id> runIds = new List<Id>{ camp.runsOfWeek[0][0] };

      Test.startTest();
      // Three rows a part (each is emptied from the Recycle Bin too), so the campers take two.
      ElectiveBigSave.part = 6;
      ElectiveBigSave save = begin(camp, runIds);
      ElectiveRun__c marked = [
        SELECT SaveTotal__c
        FROM ElectiveRun__c
        WHERE Id = :runIds[0]
      ];
      save.execute(null, new List<Object>{ 0 });
      Integer left = [SELECT COUNT() FROM Camper__c WHERE Id IN :camp.campers];
      Integer runsLeft = [
        SELECT COUNT()
        FROM ElectiveRun__c
        WHERE Id IN :runIds
      ];
      save.execute(null, new List<Object>{ 1 });
      save.finish(null);
      Test.stopTest();

      Assert.areEqual(
        6,
        marked.SaveTotal__c.intValue(),
        'The campers are rows of it'
      );
      Assert.areEqual(3, left, 'A part takes its share of the campers');
      Assert.areEqual(1, runsLeft, 'The run goes only with the last of them');
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id IN :runIds]
      );
    }
  }

  // ELECT-5.17: a Clear is refused while another week's is going, naming that week when one week has it.
  @IsTest
  static void theRefusalNamesTheWeekOnlyWhenOneWeekHasIt() {
    System.runAs(TestData.scheduler()) {
      Camp camp = new Camp(3, 1);
      Id job = aJob();
      Id other = aJob();
      camp.mark(0, 0, save(job, 4500, null));

      Test.startTest();
      String ofWeek = camp.refusal(camp.weekIds[1]);
      camp.mark(0, 2, save(other, 4500, null));
      String ofSeason = camp.refusal(null);
      Test.stopTest();

      Assert.areEqual(
        'Week 1: Clearing is still going (4,500 of 9,000). Look again when it\'s done.',
        ofWeek
      );
      Assert.areEqual(
        'Clearing is still going (4,500 of 9,000). Look again when it\'s done.',
        ofSeason,
        'The season\'s own Clear is one, on every week: no week named'
      );
    }
  }

  // ELECT-5.17: campers with no runs, too many for one request, go as many as fit at a time, the
  // lowest Ids first; Clear is pressed again for the rest, and the last press says it is done.
  @IsTest
  static void campersWithNoRunsGoAsManyAsFitAndClearIsPressedAgainForTheRest() {
    System.runAs(TestData.scheduler()) {
      Camp camp = new Camp(1, 1);
      camp.addCampers(5);
      Database.delete(runs(camp.runsOfWeek[0]), AccessLevel.USER_MODE);
      ElectiveSeatSaves.rowBound = 5;
      List<Id> inOrder = camp.campers.clone();
      inOrder.sort();

      Test.startTest();
      ElectiveClear.Result first = camp.clear(null);

      Assert.areEqual(2, first.campers, 'As many as fit: 5 rows is 2 campers');
      Assert.areEqual(3, first.campersLeft);
      Assert.areEqual(3, camp.picture().campers);
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM Camper__c
          WHERE Id IN :new List<Id>{ inOrder[0], inOrder[1] }
        ],
        'The lowest Ids go first'
      );
      Assert.areEqual(
        3,
        [SELECT COUNT() FROM Camper__c WHERE Id IN :camp.campers]
      );
      Assert.isNull(first.picture, 'Nothing is going in the background');

      ElectiveClear.Result second = camp.clear(null);
      ElectiveClear.Result last = camp.clear(null);
      Test.stopTest();

      Assert.areEqual(2, second.campers);
      Assert.areEqual(1, second.campersLeft);
      Assert.areEqual(1, last.campers, 'The last press clears the last one');
      Assert.areEqual(0, last.campersLeft, 'And says nothing is left');
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Camper__c WHERE Id IN :camp.campers]
      );
    }
  }

  // Two seasons with no runs and as many campers read alike: the held one must be the one asked.
  @IsTest
  static void aSeasonHeldForAnotherIsNeverCleared() {
    System.runAs(TestData.scheduler()) {
      Camp held = new Camp(1, 1);
      Camp asked = new Camp(1, 1);
      held.addCampers(3);
      asked.addCampers(3);
      List<Id> runIds = held.runsOfWeek[0].clone();
      runIds.addAll(asked.runsOfWeek[0]);
      Database.delete(runs(runIds), AccessLevel.USER_MODE);
      ElectiveClear.ClearRequest request = new ElectiveClear.ClearRequest();
      request.seasonId = asked.seasonId;
      request.stamp = asked.picture().stamp;
      ElectiveClear.Held other = ElectiveSeatsController.holdForClear(
        held.seasonId
      );
      String refusal;

      Test.startTest();
      try {
        ElectiveSeatsController.clearHeld(other, request);
      } catch (AuraHandledException e) {
        refusal = e.getMessage();
      }
      Test.stopTest();

      Assert.areEqual(
        'Something changed since this was drawn. Look again, then clear.',
        refusal
      );
      Assert.areEqual(
        6,
        [
          SELECT COUNT()
          FROM Camper__c
          WHERE Season__c IN (:held.seasonId, :asked.seasonId)
        ]
      );
    }
  }

  // ELECT-5.17: a week with no runs removes nobody, whatever the other weeks have.
  @IsTest
  static void aWeekWithNoRunsRemovesNobodyEvenWhenOthersHaveCampers() {
    System.runAs(TestData.scheduler()) {
      Camp camp = new Camp(2, 1);
      camp.addCampers(4);
      Database.delete(runs(camp.runsOfWeek[1]), AccessLevel.USER_MODE);
      ElectiveSeatSaves.rowBound = 5;

      Test.startTest();
      String refusal = camp.refusal(camp.weekIds[1]);
      Test.stopTest();

      Assert.areEqual('Nothing to clear.', refusal);
      Assert.areEqual(
        4,
        [SELECT COUNT() FROM Camper__c WHERE Id IN :camp.campers]
      );
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id IN :camp.runsOfWeek[0]],
        'Week 1\'s run, with its seats, is untouched'
      );
    }
  }

  /** A Clear in the background of the season's runs and campers, held for the test to run. */
  private static ElectiveBigSave begin(Camp camp, List<Id> runIds) {
    return begin(camp, runIds, 0);
  }

  /** The same, of runs with this many seats and choices under them. */
  private static ElectiveBigSave begin(
    Camp camp,
    List<Id> runIds,
    Integer under
  ) {
    ElectiveSeatSaves.rowBound = 5;
    ElectiveBigSave.holdInTest = true;
    List<Camper__c> campers = new List<Camper__c>();
    for (Id camperId : camp.campers) {
      campers.add(new Camper__c(Id = camperId));
    }
    ElectiveBigSave.begin(new ElectiveClearRows(runs(runIds), campers, under));
    return ElectiveBigSave.held;
  }

  // ELECT-5.17: a run deleted while its Clear's job runs: the rest are cleared, and the Clear ends.
  @IsTest
  static void aRunDeletedWhileItsClearRunsIsLeftOutAndTheRestGo() {
    System.runAs(TestData.scheduler()) {
      Camp camp = new Camp(2, 1);
      camp.addCampers(3);
      List<Id> both = new List<Id>{
        camp.runsOfWeek[0][0],
        camp.runsOfWeek[1][0]
      };

      // The run that will be deleted holds a camper's choices: a row the Clear counted.
      Database.insert(
        new Preference__c(
          ElectiveRun__c = camp.runsOfWeek[1][0],
          Camper__c = camp.campers[0]
        ),
        AccessLevel.USER_MODE
      );

      Test.startTest();
      ElectiveBigSave save = begin(camp, both, 1);
      Database.delete(
        runs(new List<Id>{ camp.runsOfWeek[1][0] }),
        AccessLevel.USER_MODE
      );
      save.execute(null, new List<Object>{ 0 });
      save.finish(null);
      Test.stopTest();

      Assert.areEqual(
        0,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id IN :both],
        'The one left is cleared'
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Camper__c WHERE Id IN :camp.campers],
        'And its campers'
      );
    }
  }

  // ELECT-5.17: a camper someone else removes while the Clear runs is gone already: it still ends.
  @IsTest
  static void aCamperRemovedWhileItsClearRunsIsNoLoss() {
    System.runAs(TestData.scheduler()) {
      Camp camp = new Camp(1, 1);
      camp.addCampers(3);
      List<Id> runIds = new List<Id>{ camp.runsOfWeek[0][0] };

      Test.startTest();
      ElectiveBigSave save = begin(camp, runIds);
      Database.delete(
        new Camper__c(Id = camp.campers[0]),
        AccessLevel.USER_MODE
      );
      save.execute(null, new List<Object>{ 0 });
      save.finish(null);
      Test.stopTest();

      Assert.areEqual(
        0,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Id IN :runIds]
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Camper__c WHERE Id IN :camp.campers]
      );
    }
  }

  // ELECT-5.9: one week of a season's Clear marked by a newer save since: the old one's end stops
  // the other week, and leaves the newer save's alone.
  @IsTest
  static void anOldClearStopsOnlyItsOwnRuns() {
    System.runAs(TestData.scheduler()) {
      Camp camp = new Camp(2, 1);
      camp.addCampers(3);
      Id kept = camp.runsOfWeek[0][0];
      Id taken = camp.runsOfWeek[1][0];

      Test.startTest();
      ElectiveBigSave save = begin(camp, new List<Id>{ kept, taken });
      // The same size and nothing written, under an Id that isn't this save's job.
      Database.update(
        new ElectiveRun__c(Id = taken, SaveJob__c = camp.seasonId),
        AccessLevel.USER_MODE
      );
      save.finish(null);
      Test.stopTest();

      Map<Id, ElectiveRun__c> runs = new Map<Id, ElectiveRun__c>(
        [
          SELECT Id, SaveProblem__c
          FROM ElectiveRun__c
          WHERE Id IN :new List<Id>{ kept, taken }
        ]
      );
      Assert.areEqual(STOPPED, runs.get(kept).SaveProblem__c);
      Assert.isNull(runs.get(taken).SaveProblem__c, 'The newer save\'s');
    }
  }

  // ELECT-5.17: every run deleted while its Clear's job runs: the job ends with nothing to say.
  @IsTest
  static void everyRunDeletedWhileItsClearRunsEndsItQuietly() {
    System.runAs(TestData.scheduler()) {
      Camp camp = new Camp(1, 1);
      List<Id> runIds = new List<Id>{ camp.runsOfWeek[0][0] };

      Test.startTest();
      ElectiveBigSave save = begin(camp, runIds);
      Database.delete(runs(runIds), AccessLevel.USER_MODE);
      save.execute(null, new List<Object>{ 0 });
      save.finish(null);
      Test.stopTest();

      ElectiveClear.Picture picture = camp.picture();
      Assert.isNull(picture.save, 'Nothing is left saying it is clearing');
      Assert.areEqual(0, picture.weeks[0].runs);
    }
  }

  @IsTest
  static void theSetupSaysWhetherTheSeasonStillHasCampers() {
    System.runAs(TestData.scheduler()) {
      ElectiveSeatsCamp camp = new ElectiveSeatsCamp(2);

      Test.startTest();
      ElectiveSeats.Situation withRuns = ElectiveSeats.situation(
        camp.ids.get('Season')
      );
      delete [SELECT Id FROM ElectiveRun__c WHERE Id = :camp.runId];
      ElectiveSeats.Situation campersOnly = ElectiveSeats.situation(
        camp.ids.get('Season')
      );
      delete [SELECT Id FROM Camper__c WHERE Id IN :camp.campers];
      // Another season's campers are not this one's.
      Season__c other = TestData.season(
        [SELECT Camp__c FROM Season__c WHERE Id = :camp.ids.get('Season')]
        .Camp__c,
        'Summer 2027'
      );
      Database.insert(
        new Camper__c(
          Season__c = other.Id,
          Name = 'Synthetic Camper Next',
          CamperNumber__c = 'SYN-NEXT'
        ),
        AccessLevel.USER_MODE
      );
      ElectiveSeats.Situation nothing = ElectiveSeats.situation(
        camp.ids.get('Season')
      );
      Test.stopTest();

      Assert.isTrue(withRuns.hasCampers, 'Runs are something to clear');
      Assert.isTrue(campersOnly.hasCampers, 'Campers with no run too');
      Assert.isFalse(nothing.hasCampers);
    }
  }
}
