/**
 * Bringing in choices (electives slice E6; repo ADRs 0017 and 0018): what a check says, what a
 * save writes, bringing in again into a committed run, and what is refused. Every test acts as a
 * scheduler with only the Shoresh Scheduler permission set and makes its records inside the same
 * runAs. Names and numbers are made up.
 */
@IsTest
private class ChoicesImportTest {
  /** A season with "Chugim" offering Archery and Drama, Pottery not offered, and a Week 1 schedule. */
  private class ChoicesCamp {
    Season__c season;
    Map<String, Id> ids;
    ElectiveSet__c chugim;
    Schedule__c schedule;

    ChoicesCamp() {
      Camp__c camp = TestData.camp('Camp Willow');
      season = TestData.fullSeason(camp.Id);
      ids = TestData.lastSeasonIds.clone();
      List<Activity__c> activities = new List<Activity__c>{
        TestData.activity(season.Id, 'Archery', null),
        TestData.activity(season.Id, 'Drama', null),
        TestData.activity(season.Id, 'Pottery', null)
      };
      Database.insert(activities, AccessLevel.USER_MODE);
      ids.put('Archery', activities[0].Id);
      ids.put('Drama', activities[1].Id);
      ids.put('Pottery', activities[2].Id);
      chugim = new ElectiveSet__c(Season__c = season.Id, Name = 'Chugim');
      Database.insert(chugim, AccessLevel.USER_MODE);
      Database.insert(
        new List<Offering__c>{
          new Offering__c(
            ElectiveSet__c = chugim.Id,
            Activity__c = ids.get('Archery'),
            Seats__c = 12
          ),
          new Offering__c(
            ElectiveSet__c = chugim.Id,
            Activity__c = ids.get('Drama'),
            NoSeatLimit__c = true
          )
        },
        AccessLevel.USER_MODE
      );
      // The week's current schedule, a Manual Build draft: never a saved version (ELECT-2.5).
      schedule = new Schedule__c(
        Program__c = ids.get('Main'),
        Week__c = ids.get('Week 1'),
        Name = 'Week 1 draft',
        Status__c = 'Draft',
        Origin__c = 'Manual'
      );
      Database.insert(schedule, AccessLevel.SYSTEM_MODE);
    }

    ChoicesImport.Request request() {
      ChoicesImport.Request result = new ChoicesImport.Request();
      result.seasonId = season.Id;
      result.electiveSetId = chugim.Id;
      result.weekId = ids.get('Week 1');
      result.scheduleId = schedule.Id;
      result.fileName = 'chugim-week1.xlsx';
      result.fingerprint = 'a1b2c3';
      return result;
    }
  }

  private static ChoicesImport.SheetCamper camper(
    Integer row,
    String name,
    String num
  ) {
    ChoicesImport.SheetCamper result = new ChoicesImport.SheetCamper();
    result.row = row;
    result.name = name;
    result.camperNumber = num;
    return result;
  }

  private static ChoicesImport.SheetCamper withChoices(
    ChoicesImport.SheetCamper sheetCamper,
    List<ChoicesImport.SheetChoice> choices
  ) {
    sheetCamper.choices = choices;
    return sheetCamper;
  }

  private static ChoicesImport.SheetCamper inGroup(
    ChoicesImport.SheetCamper sheetCamper,
    Id groupId
  ) {
    sheetCamper.groupId = groupId;
    return sheetCamper;
  }

  private static ChoicesImport.SheetChoice ranked(
    String name,
    Id activityId,
    Integer rank
  ) {
    ChoicesImport.SheetChoice result = new ChoicesImport.SheetChoice();
    result.n = name;
    result.a = activityId;
    result.r = rank;
    result.k = 'ranked';
    return result;
  }

  private static List<ChoicesImport.SheetChoice> archeryThenDrama(
    ChoicesCamp camp
  ) {
    return new List<ChoicesImport.SheetChoice>{
      ranked('Archery', camp.ids.get('Archery'), 1),
      ranked('Drama', camp.ids.get('Drama'), 2)
    };
  }

  private static String refusal(ChoicesImport.Request request) {
    try {
      ChoicesImportController.bringInChoices(JSON.serialize(request));
    } catch (AuraHandledException e) {
      return e.getMessage();
    }
    Assert.fail('Refused');
    return null;
  }

  // ---------------------------------------------------------------- a first sheet

  @IsTest
  static void aBigSheetIsBroughtInWithinItsQueryBudget() {
    System.runAs(TestData.scheduler()) {
      ChoicesCamp camp = new ChoicesCamp();
      ChoicesImport.Request request = camp.request();
      for (Integer i = 1; i <= 260; i++) {
        request.campers.add(
          inGroup(
            withChoices(
              camper(
                i + 1,
                'Synthetic Camper ' + i,
                'SYN-' + String.valueOf(i).leftPad(4, '0')
              ),
              archeryThenDrama(camp)
            ),
            Math.mod(i, 2) == 0
              ? camp.ids.get('Group A')
              : camp.ids.get('Group B')
          )
        );
      }
      request.campers[0].comment = 'Prefers mornings.';
      String sent = JSON.serialize(request);

      Test.startTest();
      Integer before = Limits.getQueries();
      ChoicesImport.Check check = ChoicesImportController.checkChoices(sent);
      Integer checkQueries = Limits.getQueries() - before;
      before = Limits.getQueries();
      ChoicesImport.Done done = ChoicesImportController.bringInChoices(sent);
      Integer saveQueries = Limits.getQueries() - before;
      Test.stopTest();

      Assert.areEqual(260, check.added, 'All new');
      Assert.areEqual(0, check.known);
      Assert.isNull(check.runId, 'No run yet');
      Assert.isTrue(checkQueries <= 8, 'A check reads little: ' + checkQueries);
      Assert.isTrue(saveQueries <= 30, 'A save stays bounded: ' + saveQueries);

      assertSavedRun(camp, done);
    }
  }

  /** The run, campers and choices the 260-camper sheet saved. */
  private static void assertSavedRun(
    ChoicesCamp camp,
    ChoicesImport.Done done
  ) {
    Assert.areEqual(260, done.campers);
    Assert.areEqual(260, done.added);
    Assert.areEqual('Chugim · Week 1', done.runName);
    ElectiveRun__c run = [
      SELECT
        Status__c,
        SourceFile__c,
        SourceFingerprint__c,
        Revision__c,
        Schedule__c
      FROM ElectiveRun__c
      WHERE Id = :done.runId
    ];
    Assert.areEqual('Committed', run.Status__c);
    Assert.areEqual('chugim-week1.xlsx', run.SourceFile__c);
    Assert.areEqual('a1b2c3', run.SourceFingerprint__c);
    Assert.areEqual(1, run.Revision__c);
    Assert.areEqual(camp.schedule.Id, run.Schedule__c);
    Assert.areEqual(
      260,
      [SELECT COUNT() FROM Camper__c WHERE Season__c = :camp.season.Id]
    );
    List<Preference__c> prefs = [
      SELECT
        Choices__c,
        ImportedChoices__c,
        Group__c,
        Camper__r.ParentComments__c,
        Camper__r.CamperNumber__c
      FROM Preference__c
      WHERE ElectiveRun__c = :done.runId
      ORDER BY Camper__r.CamperNumber__c
    ];
    Assert.areEqual(260, prefs.size());
    Assert.areEqual(prefs[0].Choices__c, prefs[0].ImportedChoices__c);
    Assert.areEqual('Prefers mornings.', prefs[0].Camper__r.ParentComments__c);
    Assert.areEqual(camp.ids.get('Group B'), prefs[0].Group__c);
    List<Object> choices = (List<Object>) JSON.deserializeUntyped(
      prefs[0].Choices__c
    );
    Map<String, Object> first = (Map<String, Object>) choices[0];
    Assert.areEqual('Archery', first.get('n'));
    Assert.areEqual(String.valueOf(camp.ids.get('Archery')), first.get('a'));
    Assert.areEqual(1, first.get('r'));
    Assert.areEqual('ranked', first.get('k'));
    Assert.isFalse(first.containsKey('d'), 'No blank keys stored');
  }

  // Word walk W6: the second schedule's run is named by its schedule, not its program.
  @IsTest
  static void aRunOnTheWeeksOtherScheduleIsNamedByThatSchedule() {
    System.runAs(TestData.scheduler()) {
      ChoicesCamp camp = new ChoicesCamp();
      ChoicesImport.Request first = camp.request();
      first.campers.add(
        inGroup(
          withChoices(
            camper(2, 'Maya Fernwood', '1001'),
            archeryThenDrama(camp)
          ),
          camp.ids.get('Group A')
        )
      );
      ChoicesImportController.bringInChoices(JSON.serialize(first));
      Schedule__c generated = new Schedule__c(
        Program__c = camp.ids.get('Main'),
        Week__c = camp.ids.get('Week 1'),
        Name = 'Generated Schedule',
        Status__c = 'Draft',
        Origin__c = GeneratedDrafts.GENERATED
      );
      Database.insert(generated, AccessLevel.SYSTEM_MODE);
      ChoicesImport.Request second = camp.request();
      second.scheduleId = generated.Id;
      second.campers.add(
        inGroup(
          withChoices(
            camper(2, 'Maya Fernwood', '1001'),
            archeryThenDrama(camp)
          ),
          camp.ids.get('Group A')
        )
      );
      Test.startTest();
      ChoicesImport.Done done = ChoicesImportController.bringInChoices(
        JSON.serialize(second)
      );
      Test.stopTest();
      Assert.areEqual('Chugim · Week 1 · Generated Schedule', done.runName);
    }
  }

  @IsTest
  static void theStartListsSetsRunsAndRememberedAnswers() {
    System.runAs(TestData.scheduler()) {
      ChoicesCamp camp = new ChoicesCamp();
      ChoicesImport.Request request = camp.request();
      request.campers.add(
        withChoices(camper(2, 'Maya Fernwood', '1001'), archeryThenDrama(camp))
      );
      request.remember.put('choiceName|potterywheel', 'same|Pottery');
      request.remember.put('notMine|x', 'y');
      ChoicesImportController.bringInChoices(JSON.serialize(request));

      Test.startTest();
      ChoicesImport.Situation situation = ChoicesImportController.choicesSetup(
        camp.season.Id
      );
      Test.stopTest();

      Assert.areEqual(1, situation.sets.size());
      Assert.areEqual('Chugim', situation.sets[0].name);
      Assert.areEqual(2, situation.sets[0].activityIds.size());
      Assert.areEqual(1, situation.runs.size());
      Assert.areEqual('Committed', situation.runs[0].status);
      Assert.areEqual(1, situation.answers.size(), 'Only answers about names');
      Assert.areEqual('same|Pottery', situation.answers[0].answer);
    }
  }

  // ELECT-2.3
  @IsTest
  static void anAddedNameBecomesAnActivityOfferedAsProposed() {
    System.runAs(TestData.scheduler()) {
      ChoicesCamp camp = new ChoicesCamp();
      ChoicesImport.Request request = camp.request();
      ChoicesImport.SheetChoice photo = ranked('Photo club', null, 1);
      photo.add = 'Photo club';
      request.addActivities.add('Photo club');
      request.campers.add(
        withChoices(
          camper(2, 'Talia Brightwater', '1017'),
          new List<ChoicesImport.SheetChoice>{
            photo,
            ranked('Pottery Wheel', camp.ids.get('Pottery'), 2)
          }
        )
      );

      Test.startTest();
      ChoicesImport.Done done = ChoicesImportController.bringInChoices(
        JSON.serialize(request)
      );
      Test.stopTest();

      Assert.areEqual(1, done.activitiesAdded);
      Activity__c added = [
        SELECT Id, TimesPerWeekMin__c, TimesPerWeekMax__c
        FROM Activity__c
        WHERE Season__c = :camp.season.Id AND Name = 'Photo club'
      ];
      // How often 0: the generator never puts an elective's new offering in regular weeks.
      Assert.areEqual(0, added.TimesPerWeekMin__c);
      Assert.areEqual(0, added.TimesPerWeekMax__c);
      Offering__c offering = [
        SELECT Proposed__c
        FROM Offering__c
        WHERE ElectiveSet__c = :camp.chugim.Id AND Activity__c = :added.Id
      ];
      Assert.isTrue(offering.Proposed__c, 'Confirmed on the Electives screen');
      String stored = [
        SELECT Choices__c
        FROM Preference__c
        WHERE ElectiveRun__c = :done.runId
      ]
      .Choices__c;
      Assert.isTrue(stored.contains(String.valueOf(added.Id)), stored);
      Assert.isFalse(stored.contains('"add"'), stored);
      // Same as an activity the set doesn't offer: kept as that activity, no offering made.
      Assert.isTrue(stored.contains(String.valueOf(camp.ids.get('Pottery'))));
      Assert.areEqual(
        3,
        [SELECT COUNT() FROM Offering__c WHERE ElectiveSet__c = :camp.chugim.Id]
      );
    }
  }

  // ---------------------------------------------------------------- bringing in again

  @IsTest
  static void bringingInAgainKeepsHandChangesAndSaysWhereTheSheetDiffers() {
    System.runAs(TestData.scheduler()) {
      ChoicesCamp camp = new ChoicesCamp();
      ChoicesImport.Request first = camp.request();
      first.campers.add(
        inGroup(
          withChoices(
            camper(2, 'Maya Fernwood', '1001'),
            archeryThenDrama(camp)
          ),
          camp.ids.get('Group A')
        )
      );
      first.campers.add(
        inGroup(
          withChoices(
            camper(3, 'Eli Marblecrest', '1002'),
            archeryThenDrama(camp)
          ),
          camp.ids.get('Group A')
        )
      );
      first.campers.add(
        withChoices(camper(4, 'Ari Quillfield', null), archeryThenDrama(camp))
      );
      first.campers[0].comment = 'Prefers mornings.';
      ChoicesImport.Done done = ChoicesImportController.bringInChoices(
        JSON.serialize(first)
      );
      Preference__c maya = [
        SELECT Id, Choices__c
        FROM Preference__c
        WHERE
          ElectiveRun__c = :done.runId
          AND Camper__r.CamperNumber__c = '1001'
      ];
      maya.Choices__c =
        '[{"n":"Drama","a":"' +
        camp.ids.get('Drama') +
        '","r":1,"k":"ranked"}]';
      maya.ManualChange__c = true;
      Database.update(maya, AccessLevel.USER_MODE);

      // The second sheet: Maya's number under another spelling of her name, Ari again (no
      // number), a new camper, and no Eli.
      ChoicesImport.Request second = camp.request();
      second.runRevision = 1;
      second.campers.add(
        withChoices(camper(2, 'Maya Fernwod', '1001'), archeryThenDrama(camp))
      );
      second.campers.add(
        withChoices(camper(3, 'ari  QUILLFIELD', null), archeryThenDrama(camp))
      );
      second.campers.add(
        inGroup(
          withChoices(
            camper(4, 'Noa Oakhollow', '1050'),
            archeryThenDrama(camp)
          ),
          camp.ids.get('Group B')
        )
      );
      second.campers[0].comment = 'Loves the outdoors.';

      Test.startTest();
      ChoicesImport.Check check = ChoicesImportController.checkChoices(
        JSON.serialize(second)
      );
      ChoicesImport.Done again = ChoicesImportController.bringInChoices(
        JSON.serialize(second)
      );
      Test.stopTest();

      Assert.areEqual(done.runId, check.runId, 'The same committed run');
      Assert.areEqual(2, check.known);
      Assert.areEqual(1, check.added);
      Assert.areEqual(new List<Integer>{ 0 }, check.handChanged);
      Assert.areEqual(new List<Integer>{ 0 }, check.differs);
      Assert.areEqual(1, check.renamed.size());
      Assert.areEqual('Maya Fernwood', check.renamed[0].savedName);
      Assert.areEqual(1, check.notOnSheet, 'Eli is not on this sheet');

      Assert.areEqual(done.runId, again.runId);
      Assert.areEqual(1, again.handKept);
      assertKept(camp, done.runId, maya.Id);
    }
  }

  /** After the second sheet: the hand change, Shoresh's name and both comments kept. */
  private static void assertKept(ChoicesCamp camp, Id runId, Id mayaId) {
    Preference__c kept = [
      SELECT
        Choices__c,
        ImportedChoices__c,
        Group__c,
        Camper__r.Name,
        Camper__r.ParentComments__c
      FROM Preference__c
      WHERE Id = :mayaId
    ];
    Assert.isTrue(
      kept.Choices__c.startsWith('[{"n":"Drama"'),
      'Hand change kept'
    );
    Assert.isTrue(
      kept.ImportedChoices__c.contains('Archery'),
      'What the sheet says'
    );
    Assert.areEqual(
      camp.ids.get('Group A'),
      kept.Group__c,
      'No bunk on the sheet: kept'
    );
    Assert.areEqual(
      'Maya Fernwood',
      kept.Camper__r.Name,
      'Shoresh\'s name is kept'
    );
    Assert.areEqual(
      'Prefers mornings.\nLoves the outdoors.',
      kept.Camper__r.ParentComments__c
    );
    Assert.areEqual(
      4,
      [SELECT COUNT() FROM Preference__c WHERE ElectiveRun__c = :runId],
      'Eli keeps his choices'
    );
    Assert.areEqual(
      4,
      [SELECT COUNT() FROM Camper__c WHERE Season__c = :camp.season.Id],
      'Ari is matched by name'
    );
    Assert.areEqual(
      2,
      [SELECT Revision__c FROM ElectiveRun__c WHERE Id = :runId].Revision__c
    );
  }

  @IsTest
  static void aRunChangedSinceTheCheckIsRefused() {
    System.runAs(TestData.scheduler()) {
      ChoicesCamp camp = new ChoicesCamp();
      ChoicesImport.Request request = camp.request();
      request.campers.add(
        withChoices(camper(2, 'Maya Fernwood', '1001'), archeryThenDrama(camp))
      );
      ChoicesImportController.bringInChoices(JSON.serialize(request));

      Test.startTest();
      // The screen checked before that save: it saw no run.
      String message = refusal(request);
      Test.stopTest();

      Assert.areEqual(
        'These seats have changed since you started. Choose the file again to see them.',
        message
      );
    }
  }

  // ELECT-2.8: two imports that both started from "no run" leave one run, the first's; an import
  // whose run another save moved on since its check is refused, and nothing changes. The two run
  // one after the other here: Apex can't run two requests at once, so the hold itself (the set and
  // the run read FOR UPDATE) is not what this proves.
  @IsTest
  static void twoImportsFromNoRunLeaveOneRunAndAStaleOneChangesNothing() {
    System.runAs(TestData.scheduler()) {
      ChoicesCamp camp = new ChoicesCamp();
      ChoicesImport.Request screen = camp.request();
      screen.campers.add(
        withChoices(camper(2, 'Maya Fernwood', '1001'), archeryThenDrama(camp))
      );
      ChoicesImport.Request ai = camp.request();
      ai.campers.add(
        withChoices(camper(2, 'Eli Brookstone', '1002'), archeryThenDrama(camp))
      );
      Id runId = ChoicesImportController.bringInChoices(JSON.serialize(screen))
        .runId;

      Test.startTest();
      String fromNoRun = refusal(ai);
      // Another save moved the run on (as a seat save does) after this check saw revision 1.
      ElectiveRun__c moved = new ElectiveRun__c(Id = runId, Revision__c = 2);
      Database.update(moved, AccessLevel.SYSTEM_MODE);
      ai.runRevision = 1;
      String stale = refusal(ai);
      Test.stopTest();

      String words = 'These seats have changed since you started. Choose the file again to see them.';
      Assert.areEqual(words, fromNoRun);
      Assert.areEqual(words, stale);
      List<ElectiveRun__c> runs = [
        SELECT Id, Revision__c
        FROM ElectiveRun__c
        WHERE ElectiveSet__c = :camp.chugim.Id
      ];
      Assert.areEqual(1, runs.size(), 'one run for the set, week and schedule');
      Assert.areEqual(
        2,
        runs[0].Revision__c,
        'the refused import moved nothing'
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Camper__c WHERE CamperNumber__c = '1002'],
        'the refused import added no camper'
      );
    }
  }

  // ---------------------------------------------------------------- refused

  // ELECT-2.8, ELECT-2.12: an import holds its set, the run once there is one, and the schedule, so
  // a Publish or Unpublish either waits for it or is seen by it.
  @IsTest
  static void anImportHoldsItsRunItsSetAndItsSchedule() {
    System.runAs(TestData.scheduler()) {
      ChoicesCamp camp = new ChoicesCamp();
      ChoicesImport.Request request = camp.request();
      request.campers.add(
        withChoices(camper(2, 'Maya Fernwood', '1001'), archeryThenDrama(camp))
      );

      Test.startTest();
      Integer before = Limits.getQueries();
      ChoicesImportController.bringInChoices(JSON.serialize(request));
      List<Integer> first = ChoicesImport.held;
      // Its check saw no run, so it is refused, its place held by then.
      refusal(request);
      List<Integer> second = ChoicesImport.held;
      Test.stopTest();

      Assert.areEqual(before, first[0], 'Before anything is read');
      Assert.areEqual(2, first[1], 'The set and the schedule');
      Assert.areEqual(3, second[1], 'And the run');
    }
  }

  // ELECT-2.5 (Greg 2026-11-12): a saved version is never the week's schedule, last year's
  // imported one included; with no current schedule the refusal names the one thing to do.
  @IsTest
  static void aSavedVersionNeverTakesChoicesLastYearsImportedOneIncluded() {
    System.runAs(TestData.scheduler()) {
      ChoicesCamp camp = new ChoicesCamp();
      List<Schedule__c> versions = new List<Schedule__c>{
        TestData.version(
          camp.ids.get('Main'),
          camp.ids.get('Week 1'),
          'Last summer'
        ),
        TestData.savedVersion(
          camp.ids.get('Main'),
          camp.ids.get('Week 1'),
          'Before Rebuild'
        )
      };
      List<String> said = new List<String>();

      Test.startTest();
      for (Schedule__c version : versions) {
        ChoicesImport.Request request = camp.request();
        request.scheduleId = version.Id;
        request.campers.add(
          withChoices(
            camper(2, 'Maya Fernwood', '1001'),
            archeryThenDrama(camp)
          )
        );
        said.add(refusal(request));
        try {
          ChoicesImportController.checkChoices(JSON.serialize(request));
          said.add('checked');
        } catch (AuraHandledException e) {
          said.add(e.getMessage());
        }
      }
      Integer runs = [
        SELECT COUNT()
        FROM ElectiveRun__c
        WHERE ElectiveSet__c = :camp.chugim.Id
      ];
      Test.stopTest();

      String line = 'Restore a saved version or build Week 1 first.';
      Assert.areEqual(new List<String>{ line, line, line, line }, said);
      Assert.areEqual(0, runs, 'No run is made on a saved version.');
    }
  }

  @IsTest
  static void aFinalRunTakesNoNewChoices() {
    System.runAs(TestData.scheduler()) {
      ChoicesCamp camp = new ChoicesCamp();
      ChoicesImport.Request request = camp.request();
      request.campers.add(
        withChoices(camper(2, 'Maya Fernwood', '1001'), archeryThenDrama(camp))
      );
      ChoicesImport.Done done = ChoicesImportController.bringInChoices(
        JSON.serialize(request)
      );
      Database.update(
        new ElectiveRun__c(Id = done.runId, Status__c = 'Final'),
        AccessLevel.USER_MODE
      );
      request.runRevision = 1;

      Test.startTest();
      ChoicesImport.Check check = ChoicesImportController.checkChoices(
        JSON.serialize(request)
      );
      String message = refusal(request);
      Test.stopTest();

      Assert.isTrue(check.isFinal);
      Assert.areEqual('Chugim · Week 1', check.runName);
      Assert.areEqual(
        '"Chugim · Week 1" is final, so it can\'t take new choices.',
        message
      );
    }
  }

  @IsTest
  static void oneCamperWrittenTwoWaysIsRefusedByRowNotByName() {
    System.runAs(TestData.scheduler()) {
      ChoicesCamp camp = new ChoicesCamp();
      ChoicesImport.Request request = camp.request();
      request.campers.add(
        withChoices(camper(2, 'Maya Fernwood', 'SYN 1'), archeryThenDrama(camp))
      );
      request.campers.add(
        withChoices(camper(9, 'Maya Fernwood', 'syn1'), archeryThenDrama(camp))
      );

      Test.startTest();
      String message = refusal(request);
      Test.stopTest();

      Assert.areEqual(
        'Rows 2 and 9 are one camper written two ways. Write them one way in the sheet, then choose it again.',
        message
      );
      Assert.isFalse(message.contains('Maya'), 'No message names a camper');
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Camper__c WHERE Season__c = :camp.season.Id]
      );
    }
  }

  @IsTest
  static void aGroupOfAnotherProgramOrAnUnreadableChoiceIsRefused() {
    System.runAs(TestData.scheduler()) {
      ChoicesCamp camp = new ChoicesCamp();
      Program__c other = TestData.program(camp.season.Id, 'Teens');
      Division__c seniors = TestData.division(other.Id, 'Seniors');
      Group__c cedar = TestData.groupIn(seniors.Id, 'Cedar');
      ChoicesImport.Request request = camp.request();
      request.campers.add(
        inGroup(
          withChoices(
            camper(2, 'Maya Fernwood', '1001'),
            archeryThenDrama(camp)
          ),
          cedar.Id
        )
      );
      ChoicesImport.Request unreadable = camp.request();
      ChoicesImport.SheetChoice odd = ranked('Archery', null, 1);
      odd.k = 'favourite';
      unreadable.campers.add(
        withChoices(
          camper(3, 'Eli Marblecrest', '1002'),
          new List<ChoicesImport.SheetChoice>{ odd }
        )
      );

      Test.startTest();
      String wrongGroup = refusal(request);
      String wrongKind = refusal(unreadable);
      Test.stopTest();

      Assert.areEqual(
        'A camper\'s group is not in this schedule\'s program. Reload the page.',
        wrongGroup
      );
      Assert.areEqual(
        'Row 3: a choice could not be read. Choose the file again.',
        wrongKind
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Season__c = :camp.season.Id],
        'Nothing saved'
      );
    }
  }

  @IsTest
  static void aGroupOfAnotherDivisionThanTheRowsIsRefused() {
    System.runAs(TestData.scheduler()) {
      ChoicesCamp camp = new ChoicesCamp();
      Division__c boys = TestData.division(camp.ids.get('Main'), 'Boys');
      Division__c girls = TestData.division(camp.ids.get('Main'), 'Girls');
      Group__c boysBunk = TestData.groupIn(boys.Id, 'Bunk 1');
      TestData.groupIn(girls.Id, 'Bunk 1');
      ChoicesImport.Request request = camp.request();
      ChoicesImport.SheetCamper dana = inGroup(
        withChoices(
          camper(2, 'Dana Brookfield', '2001'),
          archeryThenDrama(camp)
        ),
        boysBunk.Id
      );
      dana.divisionId = girls.Id;
      request.campers.add(dana);

      Test.startTest();
      String wrongDivision = refusal(request);
      Test.stopTest();

      Assert.areEqual(
        'Row 2: the group is not in the row\'s division. Reload the page.',
        wrongDivision
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM ElectiveRun__c WHERE Season__c = :camp.season.Id],
        'Nothing saved'
      );
    }
  }

  @IsTest
  static void anOutsiderCannotReadOrBringIn() {
    ChoicesCamp camp;
    System.runAs(TestData.scheduler()) {
      camp = new ChoicesCamp();
    }
    ChoicesImport.Request request = camp.request();
    request.campers.add(
      withChoices(camper(2, 'Maya Fernwood', '1001'), archeryThenDrama(camp))
    );
    System.runAs(TestData.outsider()) {
      Test.startTest();
      String message = refusal(request);
      Test.stopTest();
      Assert.isNotNull(message);
    }
    Assert.areEqual(0, [SELECT COUNT() FROM Camper__c]);
  }

  // ---------------------------------------------------------------- helpers

  @IsTest
  static void commentsAddUpAndNamesFold() {
    Assert.areEqual('A', ParentComments.joined(null, ' A '));
    Assert.areEqual('A', ParentComments.joined('A', ''));
    Assert.areEqual('A and B', ParentComments.joined('A and B', 'B'));
    Assert.areEqual('A\nC', ParentComments.joined('A', 'C'));
    Assert.areEqual('potterywheel', IncomingBatch.fold('Pottery-Wheel '));
  }

  // ---------------------------------------------------------------- linked choices (slice E8)

  @IsTest
  static void aChoiceNamingALinkedChoiceKeepsItWithItsOfferingsActivity() {
    System.runAs(TestData.scheduler()) {
      ChoicesCamp camp = new ChoicesCamp();
      Offering__c drama = [
        SELECT Id
        FROM Offering__c
        WHERE
          ElectiveSet__c = :camp.chugim.Id
          AND Activity__c = :camp.ids.get('Drama')
      ];
      LinkedChoice__c both = new LinkedChoice__c(
        ElectiveSet__c = camp.chugim.Id,
        Name = 'Drama both days',
        Offering__c = drama.Id,
        AppliesTo__c = 'All'
      );
      ElectiveSet__c bechirot = new ElectiveSet__c(
        Season__c = camp.season.Id,
        Name = 'Bechirot'
      );
      Database.insert(bechirot, AccessLevel.USER_MODE);
      Offering__c elsewhere = new Offering__c(
        ElectiveSet__c = bechirot.Id,
        Activity__c = camp.ids.get('Pottery'),
        NoSeatLimit__c = true
      );
      Database.insert(elsewhere, AccessLevel.USER_MODE);
      LinkedChoice__c otherSet = new LinkedChoice__c(
        ElectiveSet__c = bechirot.Id,
        Name = 'Pottery double',
        Offering__c = elsewhere.Id,
        AppliesTo__c = 'All'
      );
      Database.insert(
        new List<LinkedChoice__c>{ both, otherSet },
        AccessLevel.USER_MODE
      );
      ChoicesImport.Request request = camp.request();
      // The screen named the wrong activity: the server goes by the linked choice.
      ChoicesImport.SheetChoice linked = ranked(
        'Drama both days',
        camp.ids.get('Archery'),
        1
      );
      linked.l = both.Id;
      request.campers.add(
        withChoices(
          camper(2, 'Synthetic Camper 1', 'SYN-0001'),
          new List<ChoicesImport.SheetChoice>{
            linked,
            ranked('Archery', camp.ids.get('Archery'), 2)
          }
        )
      );

      Test.startTest();
      ChoicesImport.Done done = ChoicesImportController.bringInChoices(
        JSON.serialize(request)
      );
      ChoicesImport.Request wrongSet = camp.request();
      // Into the run just made, at its revision.
      wrongSet.runRevision = 1;
      ChoicesImport.SheetChoice notOurs = ranked(
        'Pottery double',
        camp.ids.get('Pottery'),
        1
      );
      notOurs.l = otherSet.Id;
      wrongSet.campers.add(
        withChoices(
          camper(2, 'Synthetic Camper 2', 'SYN-0002'),
          new List<ChoicesImport.SheetChoice>{ notOurs }
        )
      );
      String refused = refusal(wrongSet);
      Test.stopTest();

      List<ChoicesImport.SheetChoice> kept = (List<ChoicesImport.SheetChoice>) JSON.deserialize(
        [
          SELECT Choices__c
          FROM Preference__c
          WHERE ElectiveRun__c = :done.runId
        ]
        .Choices__c,
        List<ChoicesImport.SheetChoice>.class
      );
      Assert.areEqual(both.Id, kept[0].l);
      Assert.areEqual(camp.ids.get('Drama'), kept[0].a);
      Assert.isNull(kept[1].l);
      Assert.areEqual(
        'Row 2: a choice names a linked choice that is no longer in this set. Reload the page.',
        refused
      );
    }
  }

  /** A request missing its set, week or schedule is refused in the camp's words for them. */
  @IsTest
  static void anIncompleteRequestIsRefusedInTheCampsWords() {
    System.runAs(TestData.scheduler()) {
      ChoicesCamp camp = new ChoicesCamp();
      Database.insert(
        new List<CampLabel__c>{
          new CampLabel__c(
            Camp__c = camp.season.Camp__c,
            ModelTerm__c = 'ElectiveSet',
            Singular__c = 'Chug block',
            Plural__c = 'Chug blocks'
          ),
          new CampLabel__c(
            Camp__c = camp.season.Camp__c,
            ModelTerm__c = 'Week',
            Singular__c = 'Session',
            Plural__c = 'Sessions'
          )
        },
        AccessLevel.SYSTEM_MODE
      );
      ChoicesImport.Request noSet = camp.request();
      noSet.electiveSetId = null;
      ChoicesImport.Request noSeason = camp.request();
      noSeason.seasonId = null;

      Test.startTest();
      Integer before = Limits.getQueries();
      String refused = refusal(noSet);
      Integer used = Limits.getQueries() - before;
      String noSeasonRefused = refusal(noSeason);
      Test.stopTest();

      Assert.areEqual(
        'Choose the Chug block, the Session and the schedule first.',
        refused
      );
      Assert.areEqual('Choose the season first.', noSeasonRefused);
      Assert.isTrue(used <= 5, 'Queries for one refusal: ' + used);
    }
  }
}
