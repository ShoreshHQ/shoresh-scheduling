/**
 * A special event's schedule Shoresh can't read (SPECIAL-6.4): never replaced silently. The
 * person's own Clear or import, on the screen or through their AI, replaces it only after the
 * question that says it can't be read, and only on their yes; without it nothing is saved. On a
 * made-up camp, as a scheduler, records made inside the same System.runAs.
 */
@IsTest
private class SpecialUnreadableTest {
  private static final String WHY = ScheduleDays.DAMAGED;

  /** Color War (an event) whose saved schedule can't be read; answers its id. */
  private static Id unreadableColorWar(Map<String, Id> ids) {
    Id eventId = SpecialScheduleTestData.colorWar(ids);
    PlanPart__c part = [
      SELECT Id
      FROM PlanPart__c
      WHERE SpecialEvent__c = :eventId
      WITH USER_MODE
      LIMIT 1
    ];
    part.Plan__c = 'not a grid';
    Database.update(part, AccessLevel.USER_MODE);
    return eventId;
  }

  private static String seasonName(Id seasonId) {
    return [SELECT Name FROM Season__c WHERE Id = :seasonId WITH SYSTEM_MODE]
    .Name;
  }

  /** What is saved as the event's plan now: its first part's text. */
  private static String savedText(Id eventId) {
    return [
      SELECT Plan__c
      FROM PlanPart__c
      WHERE SpecialEvent__c = :eventId
      WITH USER_MODE
      ORDER BY Part__c
      LIMIT 1
    ]
    .Plan__c;
  }

  /** Clear, with the why the person's yes was given to (seen), or none. */
  private static SpecialScheduleFrame.Change clear(String seen) {
    SpecialScheduleFrame.Change change = new SpecialScheduleFrame.Change();
    change.action = 'clear';
    change.unreadableSeen = seen;
    return change;
  }

  /** The file the screen read: Blue and Gold across, two time blocks down. */
  private static SpecialScheduleImport.Imported file() {
    return SpecialScheduleTestData.sportsDay(
      new List<SpecialScheduleImport.ImportedColumn>{
        SpecialScheduleTestData.column(
          'Blue',
          new List<String>{ 'Sack race (made up)', '' }
        ),
        SpecialScheduleTestData.column('Gold', new List<String>{ '', '' })
      }
    );
  }

  /** The same file as the AI's import sends it. */
  private static Map<String, Object> aiFile(String season, String seen) {
    return new Map<String, Object>{
      'season' => season,
      'special' => 'Color War',
      'file_name' => 'color-war.csv',
      'seen' => seen,
      'blocks' => new List<Object>{
        new Map<String, Object>{
          'name' => '',
          'startTime' => '09:00',
          'endTime' => '09:45'
        },
        new Map<String, Object>{
          'name' => 'Stations',
          'startTime' => '09:50',
          'endTime' => '11:20'
        }
      },
      'columns' => new List<Object>{
        new Map<String, Object>{
          'name' => 'Blue',
          'cells' => new List<Object>{ 'Sack race (made up)', '' }
        }
      },
      'no_times' => new List<Object>(),
      'places' => 0,
      'page_count' => 1
    };
  }

  /** One POST as Shoresh answers it, nobody saying yes: [status, message, preview, confirm]. */
  private static List<Object> post(
    AgentRequest.Change door,
    Map<String, Object> body
  ) {
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();
    AgentRequest.answer(door);
    Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    return new List<Object>{
      RestContext.response.statusCode,
      answer.get('message'),
      answer.get('preview'),
      answer.get('confirm')
    };
  }

  private static Integer madeUpActivities() {
    return [
      SELECT COUNT()
      FROM Activity__c
      WHERE Name = 'Sack race (made up)'
      WITH USER_MODE
    ];
  }

  // SPECIAL-6.4: nothing replaces it without the yes, by any of the four ways: the screen's Clear
  // and import, the AI's clear and import. Each is refused or asks, and the plan stays as it is.
  @IsTest
  static void nothingReplacesAPlanThatCannotBeReadWithoutTheYes() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetTimeTestData.camp();
      Id eventId = unreadableColorWar(ids);
      String season = seasonName(ids.get('Season'));
      Integer revision = SpecialPlans.read(eventId).revision;
      String seen = String.valueOf(revision);
      Test.startTest();
      String screenClear;
      try {
        SpecialScheduleController.changeFrame(eventId, revision, clear(null));
      } catch (AuraHandledException e) {
        screenClear = e.getMessage();
      }
      SpecialScheduleImport.Outcome screenImport = SpecialScheduleController.importPlan(
        eventId,
        revision,
        file()
      );
      List<Object> aiClear = post(
        new AgentSpecialFrame(),
        new Map<String, Object>{
          'season' => season,
          'special' => 'Color War',
          'action' => 'clear',
          'seen' => seen
        }
      );
      List<Object> aiImport = post(
        new AgentImportSpecialSchedule(),
        aiFile(season, seen)
      );
      Test.stopTest();

      Assert.areEqual(
        'This schedule could not be read: ' + WHY + '.',
        screenClear
      );
      Assert.isTrue(screenImport.asks);
      Assert.areEqual(WHY, screenImport.unreadable);
      Assert.isNull(screenImport.plan, 'Nothing saved');
      Assert.areEqual(200, aiClear[0], String.valueOf(aiClear[1]));
      Assert.areEqual(
        SpecialPlanState.clearingSaid('Color War', WHY),
        aiClear[2]
      );
      Assert.areEqual(200, aiImport[0], String.valueOf(aiImport[1]));
      Assert.areEqual(
        SpecialPlanState.importingSaid('Color War', WHY),
        aiImport[2]
      );
      Assert.areEqual('not a grid', savedText(eventId));
      Assert.areEqual(0, madeUpActivities());
    }
  }

  // SPECIAL-6.4: the screen's Clear, on the director's yes to its question, clears it.
  @IsTest
  static void theScreensClearReplacesItOnTheYes() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetTimeTestData.camp();
      Id eventId = unreadableColorWar(ids);
      Integer revision = SpecialPlans.read(eventId).revision;
      Test.startTest();
      SpecialSchedule.PlanView view = SpecialScheduleController.changeFrame(
        eventId,
        revision,
        clear(WHY)
      );
      Test.stopTest();
      Assert.isNull(view.problem);
      Assert.areEqual(revision + 1, view.revision);
      Assert.areEqual(
        'empty',
        SpecialPlanState.stateOf(SpecialPlans.read(eventId))
      );
    }
  }

  // SPECIAL-6.4: the AI's clear asks on the person's screen; with their yes it clears.
  @IsTest
  static void theAisClearReplacesItOnlyWithTheConfirmItsQuestionGave() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetTimeTestData.camp();
      Id eventId = unreadableColorWar(ids);
      Map<String, Object> body = new Map<String, Object>{
        'season' => seasonName(ids.get('Season')),
        'special' => 'Color War',
        'action' => 'clear',
        'seen' => String.valueOf(SpecialPlans.read(eventId).revision)
      };
      Test.startTest();
      List<Object> asked = post(new AgentSpecialFrame(), body);
      body.put('confirm', asked[3]);
      List<Object> done = post(new AgentSpecialFrame(), body);
      Test.stopTest();
      Assert.isNotNull(asked[3], 'The question comes with its confirm');
      Assert.areEqual(200, done[0], String.valueOf(done[1]));
      Assert.isTrue(String.valueOf(done[1]).startsWith('Done: clear'));
      Assert.areEqual(
        'empty',
        SpecialPlanState.stateOf(SpecialPlans.read(eventId))
      );
    }
  }

  // SPECIAL-6.4: the screen's import asks (nothing saved); on the yes the file replaces it.
  @IsTest
  static void theScreensImportReplacesItOnTheYes() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetTimeTestData.camp();
      Id eventId = unreadableColorWar(ids);
      Integer revision = SpecialPlans.read(eventId).revision;
      SpecialScheduleImport.Imported yes = file();
      yes.unreadableSeen = WHY;
      Test.startTest();
      SpecialScheduleImport.Outcome outcome = SpecialScheduleController.importPlan(
        eventId,
        revision,
        yes
      );
      Test.stopTest();
      Assert.isFalse(outcome.asks);
      Assert.isNull(outcome.unreadable);
      Assert.areEqual(1, outcome.placed);
      Assert.areEqual(
        'planned',
        SpecialPlanState.stateOf(SpecialPlans.read(eventId))
      );
      Assert.areEqual(1, madeUpActivities());
    }
  }

  // SPECIAL-6.4: the AI's import asks on the person's screen; with their yes the file replaces it.
  @IsTest
  static void theAisImportReplacesItOnlyWithTheConfirmItsQuestionGave() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetTimeTestData.camp();
      Id eventId = unreadableColorWar(ids);
      Map<String, Object> body = aiFile(
        seasonName(ids.get('Season')),
        String.valueOf(SpecialPlans.read(eventId).revision)
      );
      Test.startTest();
      List<Object> asked = post(new AgentImportSpecialSchedule(), body);
      body.put('confirm', asked[3]);
      List<Object> done = post(new AgentImportSpecialSchedule(), body);
      Test.stopTest();
      Assert.isNotNull(asked[3], 'The question comes with its confirm');
      Assert.areEqual(200, done[0], String.valueOf(done[1]));
      Assert.isTrue(
        String.valueOf(done[1])
          .startsWith('Imported color-war.csv: 1 cell placed.'),
        String.valueOf(done[1])
      );
      Assert.areEqual(
        'planned',
        SpecialPlanState.stateOf(SpecialPlans.read(eventId))
      );
    }
  }

  // SPECIAL-6.4: a yes counts only for the reason the question showed, exactly: one tied to
  // another reason (capitals counting) saves nothing, on the screen's Clear or its import.
  @IsTest
  static void aYesForAnotherReasonSavesNothing() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetTimeTestData.camp();
      Id eventId = unreadableColorWar(ids);
      Integer revision = SpecialPlans.read(eventId).revision;
      SpecialScheduleImport.Imported other = file();
      other.unreadableSeen = 'it was saved by a newer version of Shoresh';
      Test.startTest();
      String cleared;
      try {
        SpecialScheduleController.changeFrame(
          eventId,
          revision,
          clear(WHY.toUpperCase())
        );
      } catch (AuraHandledException e) {
        cleared = e.getMessage();
      }
      SpecialScheduleImport.Outcome imported = SpecialScheduleController.importPlan(
        eventId,
        revision,
        other
      );
      Test.stopTest();
      Assert.areEqual('This schedule could not be read: ' + WHY + '.', cleared);
      Assert.isTrue(imported.asks);
      Assert.areEqual(WHY, imported.unreadable);
      Assert.areEqual('not a grid', savedText(eventId));
      Assert.areEqual(0, madeUpActivities());
    }
  }

  // SPECIAL-6.4: a yes given, then the plan mended before the save holds it: the yes was for a plan
  // that can't be read, so nothing is saved over the one that can now (a conflict, 409 to an AI).
  @IsTest
  static void aYesForAPlanMendedSinceSavesNothing() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetTimeTestData.camp();
      Id eventId = SpecialScheduleTestData.colorWar(ids);
      PlanPart__c part = [
        SELECT Id, Plan__c
        FROM PlanPart__c
        WHERE SpecialEvent__c = :eventId
        WITH USER_MODE
        LIMIT 1
      ];
      String mended = part.Plan__c;
      Database.update(
        new PlanPart__c(Id = part.Id, Plan__c = 'not a grid'),
        AccessLevel.USER_MODE
      );
      SpecialPlans.Plan asked = SpecialPlans.read(eventId);
      Test.startTest();
      Assert.isTrue(SpecialPlanState.saidYes(asked, WHY));
      // Someone mends it before the save holds the plan.
      Database.update(
        new PlanPart__c(Id = part.Id, Plan__c = mended),
        AccessLevel.USER_MODE
      );
      String refused;
      try {
        SpecialPlans.write(eventId, new ScheduleGrid(), asked.revision);
      } catch (ChangedSinceException e) {
        refused = e.getMessage();
      } finally {
        SpecialPlanState.forget(eventId);
      }
      Test.stopTest();
      Assert.areEqual(
        'This schedule was changed since you were asked about it. Nothing was saved.',
        refused
      );
      Assert.areEqual(mended, savedText(eventId));
    }
  }

  // SPECIAL-6.4: an AI's removal of a time block from a plan that can't be read is refused in
  // plain words before any question, so no Yes is asked for and then refused.
  @IsTest
  static void anAisRemovalIsRefusedBeforeAnyQuestion() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetTimeTestData.camp();
      Id eventId = unreadableColorWar(ids);
      Test.startTest();
      List<Object> removed = post(
        new AgentSpecialFrame(),
        new Map<String, Object>{
          'season' => seasonName(ids.get('Season')),
          'special' => 'Color War',
          'action' => 'remove_time_block',
          'target' => 'Relays',
          'seen' => String.valueOf(SpecialPlans.read(eventId).revision)
        }
      );
      Test.stopTest();
      Assert.areEqual(400, removed[0], String.valueOf(removed[1]));
      Assert.isNull(removed[3], 'No question, so no confirm');
      Assert.areEqual(
        'This schedule could not be read: ' +
          WHY +
          '. Only clearing it, or importing a file into it, can replace it.',
        removed[1]
      );
      Assert.areEqual('not a grid', savedText(eventId));
    }
  }

  // SPECIAL-6.4: an import reaching the save with no question asked (a plan that became unreadable
  // between the question and the save) replaces nothing and says why, so the person is asked.
  @IsTest
  static void anImportThatWasNotAskedReplacesNothing() {
    System.runAs(ShoreshTestData.scheduler()) {
      Map<String, Id> ids = SetTimeTestData.camp();
      Id eventId = unreadableColorWar(ids);
      Map<String, Object> body = aiFile(
        seasonName(ids.get('Season')),
        String.valueOf(SpecialPlans.read(eventId).revision)
      );
      Test.startTest();
      // The change without its preview: nobody was asked.
      String said = new AgentImportSpecialSchedule().run(body);
      Test.stopTest();
      Assert.areEqual(
        'Nothing was imported. ' +
          SpecialPlanState.importingSaid('Color War', WHY) +
          ' Send the same file again; Shoresh then asks the person.',
        said
      );
      Assert.areEqual('not a grid', savedText(eventId));
      Assert.areEqual(0, madeUpActivities());
    }
  }
}
