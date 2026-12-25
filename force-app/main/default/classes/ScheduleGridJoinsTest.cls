/**
 * A day saved with a time block or a group twice, joined as it is read (INGEST-4.20): the shared
 * cases (staticresources/JoinExamples.json), then the whole way, an imported week restored on
 * each screen and locked. Synthetic camp (GeneratedTestData).
 */
@IsTest
private class ScheduleGridJoinsTest {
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
    } catch (ScheduleGridRules.GridException e) {
      Assert.areEqual('it has a time block or a group twice', e.getMessage());
    }
  }

  private static final String SOCCER_LEFT_OUT = 'Soccer · Group A · Monday · Period 2';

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
    ScheduleGrid grid = ScheduleDays.read(imported)[0].grid;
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
      Id = mondayOf(imported).Id,
      Grid__c = grid.toText()
    );
    update new Schedule__c(Id = imported, Origin__c = 'Imported');
    return imported;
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
      Assert.isTrue(
        ScheduleGridLocks.isLocked(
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
}
