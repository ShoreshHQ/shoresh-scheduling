/**
 * A day saved with a time block or a group twice, joined as it is read (INGEST-4.20): the shared
 * cases (staticresources/JoinExamples.json), then the whole way, an imported week restored on
 * each screen and locked. Synthetic camp (GeneratedTestData).
 */
@IsTest
private class ScheduleGridJoinsTest {
  private static final String SOCCER_LEFT_OUT = 'Soccer · Group A · Monday · Period 2';

  private static List<Object> cases() {
    String ours = PackageSchema.namespace();
    StaticResource read = [
      SELECT Body
      FROM StaticResource
      WHERE Name = 'JoinExamples' AND NamespacePrefix = :ours
      LIMIT 1
    ];
    Map<String, Object> examples = (Map<String, Object>) JSON.deserializeUntyped(
      read.Body.toString()
    );
    return (List<Object>) examples.get('cases');
  }

  @IsTest
  static void everySharedCaseIsJoinedAndSaysWhatItLeftOut() {
    List<Object> cases = cases();
    Assert.isFalse(cases.isEmpty());
    for (Object each : cases) {
      Map<String, Object> example = (Map<String, Object>) each;
      String name = (String) example.get('name');
      ScheduleGrid grid = ScheduleGrid.fromText(
        JSON.serialize(example.get('saved'))
      );
      List<Map<String, Object>> said = new List<Map<String, Object>>();
      for (ScheduleGridJoins.LeftOut left : ScheduleGridJoins.join(grid)) {
        said.add(
          new Map<String, Object>{
            'name' => left.name,
            'group' => left.groupName,
            'block' => left.blockName
          }
        );
      }
      String joined = ScheduleGrid.fromText(
          JSON.serialize(example.get('joined'))
        )
        .toText();
      Assert.areEqual(joined, grid.toText(), name);
      List<Object> wanted = (List<Object>) example.get('leftOut');
      Assert.areEqual(wanted.size(), said.size(), name);
      for (Integer i = 0; i < wanted.size(); i++) {
        Map<String, Object> want = (Map<String, Object>) wanted[i];
        for (String field : want.keySet()) {
          Assert.areEqual(want.get(field), said[i].get(field), name);
        }
      }
      Assert.isFalse(ScheduleGridJoins.hasRepeats(grid), name);
    }
  }

  @IsTest
  static void aDayWithOneTwiceIsNotSaved() {
    ScheduleGrid grid = ScheduleGrid.fromText(
      '{"b":[["b1","Morning","09:00","10:00"],["b1","Morning","09:00","10:00"]],"g":[],"i":[],"r":[]}'
    );
    try {
      ScheduleGridJoins.check(grid);
      Assert.fail('It was not refused');
    } catch (SchedulingException e) {
      Assert.areEqual(
        'This schedule can\'t be saved as it is here. Reload the page.',
        e.getMessage()
      );
    }
  }

  /**
   * An imported week as one was saved before the days were joined: Swim in Group A's Monday
   * Period 2, and that time block there again, with Soccer in it.
   */
  private static Id importedWithPeriod2Twice() {
    Map<String, Id> ids = GeneratedTestData.ids;
    SlotRunsTestData.useBlocks(
      new List<Id>{ ids.get('Period 1'), ids.get('Period 2'), ids.get('Lunch') }
    );
    Id manualId = ManualBuildController.startBlankWeek(
        ids.get('Main'),
        ids.get('Week 1')
      )
      .schedule.schedule.id;
    Id imported = ManualBuildController.saveVersion(manualId, 'As imported');
    putPeriod2Twice(imported);
    update new Schedule__c(Id = imported, Origin__c = 'Imported');
    return imported;
  }

  /**
   * Period 2 twice in the schedule's Monday, as stored before the days were joined: Swim in Group
   * A's first, Soccer in its second.
   */
  private static void putPeriod2Twice(Id scheduleId) {
    ScheduleGrid grid = ScheduleDays.read(scheduleId)[0].grid;
    Map<String, Id> ids = GeneratedTestData.ids;
    Integer again = GeneratedTestData.PERIOD_2 + 1;
    grid.blocks.add(again, grid.blocks[GeneratedTestData.PERIOD_2]);
    for (List<String> row : grid.rows) {
      row.add(again, '');
    }
    for (String activity : new List<String>{ 'Swim', 'Soccer' }) {
      grid.items.add(new ScheduleGrid.Item('A', ids.get(activity), activity));
    }
    List<String> groupA = grid.rows[GeneratedTestData.GROUP_A];
    groupA[GeneratedTestData.PERIOD_2] = String.valueOf(grid.items.size() - 1);
    groupA[again] = String.valueOf(grid.items.size());
    update new ScheduleDay__c(
      Id = mondayOf(scheduleId).Id,
      Grid__c = grid.toText()
    );
  }

  private static Id manualWithPeriod2Twice() {
    Map<String, Id> ids = GeneratedTestData.ids;
    Id draftId = ManualDrafts.startWith(
        new GeneratedSetup(ids.get('Main'), ids.get('Week 1'))
      )
      .draftId;
    putPeriod2Twice(draftId);
    return draftId;
  }

  /** What the AI hears of a change, through its own door. */
  private static String answerTo(
    AgentRequest.Change change,
    Map<String, Object> more
  ) {
    Map<String, Object> body = new Map<String, Object>{
      'season' => [
        SELECT Name
        FROM Season__c
        WHERE Id = :GeneratedTestData.ids.get('Season')
        WITH SYSTEM_MODE
      ]
      .Name,
      'week' => 'Week 1',
      'program' => 'Main'
    };
    body.putAll(more);
    RestContext.request = new RestRequest();
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();
    AgentAskFirstTestCalls.answer(change);
    return (String) ((Map<String, Object>) JSON.deserializeUntyped(
        RestContext.response.responseBody.toString()
      ))
      .get('message');
  }

  private static ScheduleDay__c mondayOf(Id scheduleId) {
    return [
      SELECT Id, Grid__c
      FROM ScheduleDay__c
      WHERE Schedule__c = :scheduleId AND Date__c = :GeneratedTestData.MONDAY
      WITH SYSTEM_MODE
    ];
  }

  @IsTest
  static void anImportedWeekWithOneTwiceIsRestoredAndGeneratedAgain() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id imported = importedWithPeriod2Twice();
      String stored = mondayOf(imported).Grid__c;
      Test.startTest();
      List<String> notPlaced = GeneratedScheduleController.restoreVersionAsNew(
        GeneratedTestData.ids.get('Main'),
        GeneratedTestData.ids.get('Week 1'),
        imported
      );
      GeneratedInputs.Inputs read = GeneratedTestData.inputs();
      GeneratedWeek.Result rebuilt = GeneratedTestData.save(
        GeneratedTestData.request(read, GeneratedSaves.REBUILD, 1)
      );
      Test.stopTest();
      Assert.areEqual(new List<String>{ SOCCER_LEFT_OUT }, notPlaced);
      Assert.areEqual(3, read.days[0].blocks.size());
      Assert.isFalse(rebuilt.conflict);
      ScheduleGrid monday = ScheduleDays.read(read.scheduleId)[0].grid;
      // A week no build made comes back changed by hand: kept, and not locked (LOCK-1.1).
      Assert.areEqual(
        ScheduleGridLocks.BY_HAND,
        ScheduleGridLocks.markAt(
          monday,
          GeneratedTestData.GROUP_A,
          GeneratedTestData.PERIOD_2
        )
      );
      Assert.areEqual(
        GeneratedTestData.a('Swim'),
        SlotIds.ofRow(monday, GeneratedTestData.GROUP_A)[
          GeneratedTestData.PERIOD_2
        ]
      );
      // The version stays exactly as it was imported.
      Assert.areEqual(stored, mondayOf(imported).Grid__c);
    }
  }

  @IsTest
  static void manualBuildSaysTheSameAfterARestore() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id imported = importedWithPeriod2Twice();
      Id draftId = [
        SELECT SourceSchedule__c
        FROM Schedule__c
        WHERE Id = :imported
        WITH SYSTEM_MODE
      ]
      .SourceSchedule__c;
      String seen = WeekTickets.stamp(ScheduleDays.read(draftId));
      Test.startTest();
      ManualBuildViews.DraftView view = ManualBuildController.restoreVersion(
        draftId,
        imported,
        seen
      );
      Test.stopTest();
      Assert.areEqual(new List<String>{ SOCCER_LEFT_OUT }, view.notPlaced);
      Assert.areEqual(3, view.schedule.days[0].blocks.size());
      Assert.areEqual(
        new List<String>(),
        ManualBuildViews.open(draftId).notPlaced,
        'Saved joined: nothing more to say'
      );
    }
  }

  @IsTest
  static void restoringThroughAnAiSaysWhatHadNoRoom() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      importedWithPeriod2Twice();
      String season = [
        SELECT Name
        FROM Season__c
        WHERE Id = :GeneratedTestData.ids.get('Season')
        WITH SYSTEM_MODE
      ]
      .Name;
      Test.startTest();
      String answer = new AgentRestoreVersion()
        .run(
          new Map<String, Object>{
            'season' => season,
            'week' => 'Week 1',
            'program' => 'Main',
            'schedule' => 'Generated Schedule',
            'version' => 'As imported'
          }
        );
      Test.stopTest();
      Assert.areEqual(
        'Restored As imported. Not placed, the cell was taken: ' +
          SOCCER_LEFT_OUT +
          '.',
        answer
      );
    }
  }

  @IsTest
  static void aSpecialDayWithAGroupTwiceSaysWhatHadNoRoom() {
    ScheduleDay__c part = new ScheduleDay__c(
      Part__c = 1,
      Revision__c = 1,
      GridFormatVersion__c = 1,
      Grid__c = '{"b":[["b1","Opening","09:00","10:00"]],"g":[["g1","Bunk 1"],["g1","Bunk 1"]],"i":[["A","s","Swim"],["A","a","Art"]],"r":["1","2"]}'
    );
    ScheduleDays.DayGrid read = ScheduleDays.readDay(
      null,
      new List<ScheduleDay__c>{ part }
    );
    Assert.areEqual(1, read.grid.groups.size());
    Assert.areEqual(
      new List<String>{ 'Art · Bunk 1 · Opening' },
      ScheduleDays.notPlaced(new List<ScheduleDays.DayGrid>{ read })
    );
  }

  @IsTest
  static void anAiHearsWhatHadNoRoom() {
    Assert.areEqual(
      ' Not placed, the cell was taken: ' + SOCCER_LEFT_OUT + '.',
      ScheduleDays.notPlacedSaid(new List<String>{ SOCCER_LEFT_OUT })
    );
    Assert.areEqual('', ScheduleDays.notPlacedSaid(new List<String>()));
  }

  // WEEK-6.21: the copy never sees what the joined cell didn't keep, so it is listed with the rest.
  @IsTest
  static void startingAnotherWeekFromItListsWhatHadNoRoom() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id source = manualWithPeriod2Twice();
      Test.startTest();
      ManualWeekStart.Started started = ManualWeekStart.start(
        ids.get('Main'),
        ids.get('Week 2'),
        source
      );
      Test.stopTest();
      Assert.areEqual(
        new List<String>{ 'Soccer · Group A · Monday: Period 2 was taken' },
        started.leftOut
      );
    }
  }

  // WEEK-6.2: Apply lists it in the preview and once done, for the groups that go.
  @IsTest
  static void applyingItToAnotherWeekListsWhatHadNoRoom() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id source = manualWithPeriod2Twice();
      String line = 'Soccer · Group A · Monday: Period 2 was taken';
      Test.startTest();
      WeekApply.Outcome seen = WeekApply.preview(
        source,
        ids.get('Week 2'),
        null
      );
      WeekApply.Outcome done = WeekApply.apply(
        source,
        ids.get('Week 2'),
        seen.seen
      );
      // Group A is away in Week 3: nothing of its goes there.
      WeekApply.Outcome away = WeekApply.preview(
        source,
        ids.get('Week 3'),
        null
      );
      Test.stopTest();
      Assert.isTrue(seen.leftOut.contains(line), String.valueOf(seen.leftOut));
      Assert.isTrue(done.applied);
      Assert.areEqual(seen.leftOut, done.leftOut);
      Assert.isFalse(away.leftOut.contains(line));
    }
  }

  // The other week's own list isn't on the screen Apply is chosen from.
  @IsTest
  static void applyingOntoItListsWhatThatWeekHadNoRoomFor() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      manualWithPeriod2Twice();
      Id source = ManualDrafts.startWith(
          new GeneratedSetup(ids.get('Main'), ids.get('Week 2'))
        )
        .draftId;
      Test.startTest();
      WeekApply.Outcome seen = WeekApply.preview(
        source,
        ids.get('Week 1'),
        null
      );
      Test.stopTest();
      Assert.areEqual(new List<String>{ SOCCER_LEFT_OUT }, seen.notPlaced);
    }
  }

  // An AI can change a week it never read: its first change says what is stored nowhere after it.
  @IsTest
  static void anAisFirstChangeSaysWhatHadNoRoomOnce() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      putPeriod2Twice(GeneratedTestData.generated());
      Map<String, Object> monday = new Map<String, Object>{
        'day' => 'Monday',
        'group' => 'all',
        'seen' => GeneratedTestData.weekNow()
      };
      Test.startTest();
      String first = answerTo(new AgentLock(), monday);
      monday.put('seen', GeneratedTestData.weekNow());
      String second = answerTo(new AgentLock(), monday);
      Test.stopTest();
      String said =
        ' Not placed before this change, the cell was taken: ' +
        SOCCER_LEFT_OUT +
        '.';
      Assert.isTrue(first.endsWith(said), first);
      Assert.isFalse(second.contains('Not placed'), second);
    }
  }

  // The same through an AI's hand edit, whose save writes only the days it changes.
  @IsTest
  static void anAisCellTakenOutSaysWhatItsDayHadNoRoomFor() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      putPeriod2Twice(draftId);
      Map<String, Object> takenOut = new Map<String, Object>{
        'change' => 'Took out Swim',
        'said' => '',
        'revision' => GeneratedTestData.weekNow(),
        'runs' => new List<Object>{
          new Map<String, Object>{
            'day' => '2026-06-29',
            'groupId' => ids.get('Group A'),
            'firstBlockId' => ids.get('Period 2'),
            'blockIds' => new List<Object>{ ids.get('Period 2') },
            'before' => new List<Object>{ GeneratedTestData.a('Swim') },
            'after' => new List<Object>{ '' },
            'locksBefore' => new List<Object>{ '' }
          }
        }
      };
      Test.startTest();
      String answer = answerTo(new AgentCells(), takenOut);
      Test.stopTest();
      Assert.areEqual(
        'Took out Swim. Not placed before this change, the cell was taken: ' +
          SOCCER_LEFT_OUT +
          '.',
        answer
      );
      Assert.areEqual(
        '',
        GeneratedTestData.slots(
          draftId,
          GeneratedTestData.at(0, GeneratedTestData.GROUP_A)
        )[
          GeneratedTestData.PERIOD_2
        ]
      );
    }
  }

  // Publish and Save version keep a joined copy, and leave the draft as it is stored.
  @IsTest
  static void anAiPublishingOrSavingAVersionHearsWhatHadNoRoom() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      manualWithPeriod2Twice();
      Test.startTest();
      String saved = answerTo(
        new AgentSaveVersion(),
        new Map<String, Object>{ 'name' => 'Ours' }
      );
      String published = answerTo(
        new AgentPublish(),
        new Map<String, Object>()
      );
      Test.stopTest();
      String said = ' Not placed, the cell was taken: ' + SOCCER_LEFT_OUT + '.';
      Assert.areEqual('Saved Ours.' + said, saved);
      Assert.areEqual('Published Week 1.' + said, published);
    }
  }

  // WEEK-6.21: a group not at camp in the new week takes nothing with it, and all of it is listed.
  @IsTest
  static void startingAWeekAGroupIsAwayInListsWhatHadNoRoomToo() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id source = manualWithPeriod2Twice();
      Test.startTest();
      // Group A is away in Week 3.
      ManualWeekStart.Started started = ManualWeekStart.start(
        ids.get('Main'),
        ids.get('Week 3'),
        source
      );
      Test.stopTest();
      Assert.areEqual(
        new List<String>{
          'Swim · Group A · Monday: not at camp this week',
          'Soccer · Group A · Monday: not at camp this week'
        },
        started.leftOut
      );
    }
  }

  // Update to match setup deletes a day the program no longer runs, saving nothing over it.
  @IsTest
  static void anAiTakingAwayAWholeDayHearsWhatItHadNoRoomFor() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id draftId = manualWithPeriod2Twice();
      // Rest first: a program can't leave a day something is ticked for.
      update new RecurringActivity__c(
        Id = ids.get('Rest'),
        Monday__c = false,
        Tuesday__c = true
      );
      update new Program__c(Id = ids.get('Main'), Monday__c = false);
      SetupMatch.Preview shown = SetupMatchController.getSetupChanges(draftId);
      List<Object> keys = new List<Object>();
      for (SetupMatch.Change change : shown.changes) {
        keys.add(change.key);
      }
      Test.startTest();
      String answer = answerTo(
        new AgentUpdateToMatch(),
        new Map<String, Object>{
          'changes' => keys,
          'seen' => AgentUpdateToMatch.seenOf(shown.revisions)
        }
      );
      Test.stopTest();
      Assert.isTrue(
        answer.contains(
          ' Not placed before this change, the cell was taken: ' +
            SOCCER_LEFT_OUT +
            '.'
        ),
        answer
      );
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM ScheduleDay__c
          WHERE Schedule__c = :draftId AND Date__c = :GeneratedTestData.MONDAY
          WITH SYSTEM_MODE
        ]
      );
    }
  }

  // Undo of a Rebuild brings back the version it kept, here one with a time block twice.
  @IsTest
  static void anAisUndoSaysWhatTheWeekItBringsBackHadNoRoomFor() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      Schedule__c version = new Schedule__c(
        Program__c = GeneratedTestData.ids.get('Main'),
        Week__c = GeneratedTestData.ids.get('Week 1'),
        Name = 'Before Rebuild',
        Status__c = ManualVersions.VERSION,
        Origin__c = GeneratedDrafts.GENERATED,
        SourceSchedule__c = draftId
      );
      insert version;
      ManualVersions.writeDays(version.Id, ScheduleDays.read(draftId));
      putPeriod2Twice(version.Id);
      Map<String, Object> held = AgentUndoRecord.build(draftId, 'Rebuild')
        .keeping(version.Id, version.Name)
        .after(GeneratedTestData.weekNow())
        .record();
      Test.startTest();
      String answer = answerTo(
        new AgentUndo(),
        new Map<String, Object>{ 'held' => AgentUndoTestCalls.held(held) }
      );
      Test.stopTest();
      Assert.areEqual(
        'Undone: Rebuild. Not placed, the cell was taken: ' +
          SOCCER_LEFT_OUT +
          '.',
        answer
      );
    }
  }

  // A line the answer says isn't said again; one that only begins the same still is.
  @IsTest
  static void aLineIsSaidUnlessTheAnswerSaysThatWholeLine() {
    ScheduleDays.DayGrid day = ScheduleDays.readDay(
      GeneratedTestData.MONDAY,
      new List<ScheduleDay__c>{
        new ScheduleDay__c(
          Part__c = 1,
          Revision__c = 1,
          GridFormatVersion__c = 1,
          Grid__c = '{"b":[["b1","Period 1","09:00","10:00"],["b10","Period 10","10:00","11:00"]],"g":[["g1","Bunk 1"],["g1","Bunk 1"]],"i":[["A","s","Swim"],["A","a","Art"]],"r":["1,1","2,2"]}'
        )
      }
    );
    Id owner = UserInfo.getUserId();
    NotPlacedUnsaid.wereRead(owner, new List<ScheduleDays.DayGrid>{ day });
    String tenth = 'Art · Bunk 1 · Monday · Period 10';
    String answer =
      'Done.' + ScheduleDays.notPlacedSaid(new List<String>{ tenth });
    NotPlacedUnsaid.isGone(owner, GeneratedTestData.MONDAY);
    Assert.areEqual(
      answer +
        ' Not placed before this change, the cell was taken: ' +
        'Art · Bunk 1 · Monday · Period 1.',
      NotPlacedUnsaid.addedTo(answer)
    );
    Assert.areEqual('Next.', NotPlacedUnsaid.addedTo('Next.'), 'Said once');
  }
}
