/**
 * A person's AI lists a season's records in the order Shoresh's screens show them
 * (SeasonSetupReader): a record with no sort order last, not first; locations by their type
 * first; divisions program by program; and ties by Id, so the same setup always reads the same
 * (CORE-2.1). Synthetic camp only.
 */
@IsTest
private class AgentListOrderTest {
  private static final String NOT_THERE = 'Nothing by this name';

  /**
   * fullSeason and placesAndActivities, with Soccer the only activity given a sort order, and a
   * location with no type and no sort order whose name sorts first.
   */
  private static Id campWithGaps() {
    Camp__c camp = ShoreshTestData.camp('Order Camp');
    Id seasonId = ShoreshTestData.fullSeason(camp.Id).Id;
    Map<String, Id> ids = ShoreshTestData.placesAndActivities(seasonId);
    Database.update(
      new Activity__c(Id = ids.get('Soccer'), SortOrder__c = 1),
      AccessLevel.SYSTEM_MODE
    );
    Database.insert(
      new Location__c(
        Season__c = seasonId,
        Name = 'Archery range',
        GroupsThatFit__c = 1
      ),
      AccessLevel.SYSTEM_MODE
    );
    return seasonId;
  }

  /** The names the AI is told are there when it asks for a name of that kind that isn't. */
  private static String namesTheAiIsTold(String kind) {
    try {
      AgentSetupRecords.find(
        new Map<String, Object>{
          'season' => 'Summer 2026',
          'kind' => kind,
          'name' => NOT_THERE
        }
      );
    } catch (ShoreshException e) {
      return e.getMessage().substringAfter(': ').removeEnd('.');
    }
    Assert.fail(
      'A name that is not there is refused, naming the ones there are.'
    );
    return null;
  }

  private static String namesOf(List<SObject> rows) {
    List<String> names = new List<String>();
    for (SObject row : rows) {
      names.add((String) row.get('Name'));
    }
    return String.join(names, ', ');
  }

  @IsTest
  static void anActivityWithNoSortOrderComesLastAsOnTheScreen() {
    System.runAs(ShoreshTestData.scheduler()) {
      Id seasonId = campWithGaps();
      String screen = namesOf(SeasonSetupReader.activitiesOf(seasonId));
      Assert.areEqual('Soccer, Gym games, Swim', screen);
      Test.startTest();
      String told = namesTheAiIsTold('activity');
      Test.stopTest();
      Assert.areEqual(screen, told);
    }
  }

  @IsTest
  static void locationsComeByTheirTypeFirstAsOnTheScreen() {
    System.runAs(ShoreshTestData.scheduler()) {
      Id seasonId = campWithGaps();
      String screen = namesOf(SeasonSetupReader.locationsOf(seasonId));
      // Field A has the season's only location type; the rest have none.
      Assert.areEqual('Field A, Archery range, Gym, Pool', screen);
      Test.startTest();
      String told = namesTheAiIsTold('location');
      Test.stopTest();
      Assert.areEqual(screen, told);
    }
  }

  @IsTest
  static void divisionsComeProgramByProgramAsOnTheScreen() {
    System.runAs(ShoreshTestData.scheduler()) {
      Id seasonId = campWithGaps();
      Id mainId = ShoreshTestData.lastSeasonIds.get('Main');
      // A second program whose name sorts first but whose sort order puts it after Main, and a
      // division in Main with no sort order whose name sorts first.
      Program__c later = new Program__c(
        Season__c = seasonId,
        Name = 'Aardvark',
        Friday__c = false,
        SortOrder__c = 2
      );
      Database.insert(later, AccessLevel.SYSTEM_MODE);
      ShoreshTestData.division(later.Id, 'Bears');
      Database.insert(
        new Division__c(Program__c = mainId, Name = 'Alphas'),
        AccessLevel.SYSTEM_MODE
      );
      List<String> screen = new List<String>();
      for (
        SeasonSetupReader.ProgramSetup program : SeasonSetupReader.readPrograms(
          seasonId
        )
      ) {
        for (SeasonSetupReader.DivisionSetup division : program.divisions) {
          if (division.division.NoDivision__c != true) {
            screen.add(division.division.Name);
          }
        }
      }
      Assert.areEqual('Juniors, Alphas, Bears', String.join(screen, ', '));
      Test.startTest();
      String told = namesTheAiIsTold('division');
      Test.stopTest();
      Assert.areEqual(String.join(screen, ', '), told);
    }
  }
}
