/**
 * The weeks follow a program's new days on every save that changes them (SetupWrite rule 5,
 * WEEK-2.7, repo ADR 0028): Camp Setup's row, an AI's change, Import a list and Import last year,
 * each in the same save as the days, and an import's Undo puts the weeks back with the days.
 * Made-up camp: six weeks, Monday 29 June to Friday 7 August 2026, Main running Monday to Friday.
 */
@IsTest
private class WeeksFollowDaysTest {
  private static final String FOLLOWED = 'Week 1, Week 2, Week 3, Week 4, Week 5 now run Monday to Saturday. Week 6 stops at the season\'s last day.';
  @TestSetup
  static void setup() {
    User scheduler = ShoreshTestData.scheduler();
    Map<String, Id> ids;
    System.runAs(scheduler) {
      Camp__c camp = ShoreshTestData.camp('Birch Hollow (made up)');
      ShoreshTestData.fullSeason(camp.Id);
      ids = new Map<String, Id>(ShoreshTestData.lastSeasonIds);
      // Main runs as its weeks do, Monday to Friday (set as the data is, so nothing follows yet).
      Database.update(
        new Program__c(Id = ids.get('Main'), Friday__c = true),
        AccessLevel.SYSTEM_MODE
      );
    }
    ids.put('Scheduler', scheduler.Id);
    KeptCamp.keepIds(ids);
  }

  private static List<Week__c> weeksOf(Id seasonId) {
    return [
      SELECT Name, StartDate__c, EndDate__c
      FROM Week__c
      WHERE Season__c = :seasonId
      ORDER BY StartDate__c
    ];
  }

  /** Week 1 to Week 5 end on Saturday; Week 6 still ends on Friday 7 August, the season's last day. */
  private static void assertMondayToSaturday(Id seasonId) {
    List<Week__c> weeks = weeksOf(seasonId);
    Assert.areEqual(6, weeks.size());
    Assert.areEqual(Date.newInstance(2026, 7, 4), weeks[0].EndDate__c);
    Assert.areEqual(Date.newInstance(2026, 8, 1), weeks[4].EndDate__c);
    Assert.areEqual(Date.newInstance(2026, 8, 7), weeks[5].EndDate__c);
  }

  /** Every week back on Monday to Friday. */
  private static void assertMondayToFriday(Id seasonId) {
    List<Week__c> weeks = weeksOf(seasonId);
    Assert.areEqual(Date.newInstance(2026, 7, 3), weeks[0].EndDate__c);
    Assert.areEqual(Date.newInstance(2026, 7, 31), weeks[4].EndDate__c);
  }

  // WEEK-2.7
  @IsTest
  static void campSetupsRowSaveMovesTheWeeksInTheSameSave() {
    Map<String, Id> ids = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(ids)) {
      Test.startTest();
      RowSaves.Result result = SetupTablesController.saveRow(
        new Program__c(Id = ids.get('Main'), Saturday__c = true),
        new Program__c(Id = ids.get('Main'), Saturday__c = false),
        new ScreenSaves.Extras()
      );
      Test.stopTest();
      Assert.isTrue(result.saved());
      Assert.areEqual(FOLLOWED, result.weeksFollowed.said);
      Assert.areEqual(5, result.weeksFollowed.moved.size());
      assertMondayToSaturday(ids.get('Season'));
    }
  }

  // WEEK-2.7
  @IsTest
  static void daysThatDontChangeMoveNothing() {
    Map<String, Id> ids = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(ids)) {
      RowSaves.Result result = SetupTablesController.saveRow(
        new Program__c(Id = ids.get('Main'), Name = 'Main camp'),
        new Program__c(Id = ids.get('Main'), Name = 'Main'),
        new ScreenSaves.Extras()
      );
      Assert.isNull(result.weeksFollowed);
      assertMondayToFriday(ids.get('Season'));
    }
  }

  // WEEK-2.7: an import that adds Saturday makes the weeks follow, and its Undo puts both back.
  @IsTest
  static void importLastYearAddingSaturdayMovesTheWeeksAndUndoPutsThemBack() {
    Map<String, Id> ids = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(ids)) {
      Id seasonId = ids.get('Season');
      Map<String, Object> plan = ImportTestPlans.emptyPlan(seasonId);
      List<String> days = new List<String>(ImportTestPlans.WEEK);
      days.add('Saturday');
      ImportTestPlans.add(
        plan,
        'programs',
        ImportTestPlans.entry(
          new List<Object>{
            'key',
            ids.get('Main'),
            'id',
            ids.get('Main'),
            'days',
            days
          }
        )
      );
      ImportSetupSaves.Result result = ImportController.saveSetup(
        ImportTestStamps.lastYearSeen(JSON.serialize(plan))
      );
      Assert.areEqual(FOLLOWED, result.weeksFollowed);
      Assert.areEqual(5, result.changed.get('Week'));
      assertMondayToSaturday(seasonId);
      Test.startTest();
      ImportController.undoImport(result.importId);
      Test.stopTest();
      assertMondayToFriday(seasonId);
      Assert.isFalse(
        [SELECT Saturday__c FROM Program__c WHERE Id = :ids.get('Main')]
        .Saturday__c
      );
    }
  }

  // WEEK-2.7: Import a list's programs list adding Saturday, and its Undo.
  @IsTest
  static void importAListAddingSaturdayMovesTheWeeksAndUndoPutsThemBack() {
    Map<String, Id> ids = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(ids)) {
      Id seasonId = ids.get('Season');
      Map<String, Object> fields = new Map<String, Object>{
        'Monday__c' => true,
        'Tuesday__c' => true,
        'Wednesday__c' => true,
        'Thursday__c' => true,
        'Friday__c' => true,
        'Saturday__c' => true
      };
      Map<String, Object> plan = new Map<String, Object>{
        'seasonId' => seasonId,
        'files' => 'programs.csv',
        'records' => new List<Object>{
          new Map<String, Object>{
            'kind' => 'Program',
            'id' => ids.get('Main'),
            'fields' => fields
          }
        },
        'remember' => new List<Object>(),
        'forget' => new List<Object>()
      };
      ImportSetupSaves.Result result = ImportController.saveList(
        ImportTestPlans.asSeen(JSON.serialize(plan))
      );
      Assert.areEqual(FOLLOWED, result.weeksFollowed);
      Assert.areEqual(5, result.changed.get('Week'));
      assertMondayToSaturday(seasonId);
      Test.startTest();
      ImportController.undoImport(result.importId);
      Test.stopTest();
      assertMondayToFriday(seasonId);
    }
  }

  /** A week that can't be saved, refused as a rule of Shoresh's would refuse it. */
  private class WeeksRefused implements SetupWrite.WeekSaves {
    public void saveWeeks(List<Week__c> weeks) {
      throw new ShoreshException('Week 2 is archived.');
    }
  }

  // WEEK-2.7, API-1.49: the days and the weeks are one save: a week that can't be saved saves
  // nothing, days included, and says so before why.
  @IsTest
  static void aWeekThatCantBeSavedSavesNothing() {
    Map<String, Id> ids = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(ids)) {
      SetupWrite.weekSavesForTest = new WeeksRefused();
      String refused;
      try {
        SetupTablesController.saveRow(
          new Program__c(Id = ids.get('Main'), Saturday__c = true),
          new Program__c(Id = ids.get('Main'), Saturday__c = false),
          new ScreenSaves.Extras()
        );
      } catch (AuraHandledException e) {
        refused = e.getMessage();
      }
      Assert.isNotNull(refused, 'The save is refused');
      Assert.isTrue(
        refused.contains(
          'The weeks couldn\'t follow the new days, so nothing was saved.'
        ),
        refused
      );
      Assert.isFalse(
        [SELECT Saturday__c FROM Program__c WHERE Id = :ids.get('Main')]
        .Saturday__c
      );
      assertMondayToFriday(ids.get('Season'));
    }
  }

  // WEEK-2.7: a save that writes the season's weeks itself keeps them as it wrote them.
  @IsTest
  static void aSaveThatWritesTheWeeksItselfKeepsThem() {
    Map<String, Id> ids = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(ids)) {
      ScreenSaves.save(
        new List<SObject>{
          new Program__c(Id = ids.get('Main'), Saturday__c = true),
          new Week__c(
            Id = ids.get('Week 1'),
            EndDate__c = Date.newInstance(2026, 7, 2)
          )
        },
        null,
        null
      );
      Assert.isNull(SetupWrite.weeksFollowed());
      List<Week__c> weeks = weeksOf(ids.get('Season'));
      Assert.areEqual(Date.newInstance(2026, 7, 2), weeks[0].EndDate__c);
      Assert.areEqual(Date.newInstance(2026, 7, 10), weeks[1].EndDate__c);
    }
  }

  // WEEK-2.7: weeks that can't follow (another number of weeks) stay; the new days are saved.
  @IsTest
  static void weeksThatCantFollowStayAndTheDaysAreSaved() {
    Map<String, Id> ids = KeptCamp.keptIds();
    System.runAs(KeptCamp.scheduler(ids)) {
      // A seventh week: on Monday to Saturday the season has six.
      Database.insert(
        new Week__c(
          Season__c = ids.get('Season'),
          Name = 'Week 7',
          StartDate__c = Date.newInstance(2026, 8, 8),
          EndDate__c = Date.newInstance(2026, 8, 8),
          SortOrder__c = 7
        ),
        AccessLevel.SYSTEM_MODE
      );
      RowSaves.Result result = SetupTablesController.saveRow(
        new Program__c(Id = ids.get('Main'), Saturday__c = true),
        new Program__c(Id = ids.get('Main'), Saturday__c = false),
        new ScreenSaves.Extras()
      );
      Assert.isTrue(
        result.weeksFollowed.said.startsWith('The weeks were left as they are'),
        result.weeksFollowed.said
      );
      Assert.isTrue(result.weeksFollowed.moved.isEmpty());
      Assert.isTrue(
        [SELECT Saturday__c FROM Program__c WHERE Id = :ids.get('Main')]
        .Saturday__c
      );
    }
  }
}
