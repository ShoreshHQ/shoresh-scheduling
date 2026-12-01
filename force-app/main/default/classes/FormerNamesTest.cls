@IsTest
private class FormerNamesTest {
  private static final Date NEW_START = Date.newInstance(2027, 6, 28);

  // INGEST-2.22: a rename keeps the old name, newest first; capitals alone are no new name, and a
  // name given back is no longer a former one.
  @IsTest
  static void aRenameKeepsTheOldName() {
    Id campId = ShoreshTestData.camp('Camp Willow').Id;
    Id seasonId = ShoreshTestData.season(campId, 'Summer 2026').Id;
    Division__c division = ShoreshTestData.division(
      ShoreshTestData.program(seasonId, 'Main').Id,
      'Juniors'
    );
    Group__c grp = ShoreshTestData.groupIn(division.Id, 'Bunk 1');
    Activity__c activity = ShoreshTestData.activity(
      seasonId,
      'Gym games',
      null
    );
    Database.insert(activity, AccessLevel.SYSTEM_MODE);

    rename(activity, 'Gaga');
    rename(activity, 'Gaga ball');
    Assert.areEqual('Gaga\nGym games', formerOf(activity));
    rename(activity, 'GAGA Ball');
    Assert.areEqual('Gaga\nGym games', formerOf(activity), 'capitals only');
    rename(activity, 'Gym games');
    Assert.areEqual('GAGA Ball\nGaga', formerOf(activity), 'given back');

    rename(division, 'Cubs');
    rename(grp, 'Otters');
    Assert.areEqual(
      'Juniors',
      [SELECT FormerNames__c FROM Division__c WHERE Id = :division.Id]
      .FormerNames__c
    );
    Assert.areEqual(
      'Bunk 1',
      [SELECT FormerNames__c FROM Group__c WHERE Id = :grp.Id].FormerNames__c
    );
    // The import reads them with the setup.
    Assert.areEqual(
      'GAGA Ball\nGaga',
      SeasonSetupReader.activitiesOf(seasonId)[0].FormerNames__c
    );
  }

  // INGEST-2.22: next season's copy still knows last season's old names, so last year's file asks.
  @IsTest
  static void aCopiedSeasonKeepsTheOldNames() {
    Id campId = ShoreshTestData.camp('Camp Willow').Id;
    Id originalId = ShoreshTestData.fullSeason(campId).Id;
    ShoreshTestData.placesAndActivities(originalId);
    Activity__c activity = [
      SELECT Id, Name
      FROM Activity__c
      WHERE Season__c = :originalId
      ORDER BY Name
      LIMIT 1
    ];
    Division__c division = [
      SELECT Id, Name
      FROM Division__c
      WHERE Program__r.Season__c = :originalId
      ORDER BY Name
      LIMIT 1
    ];
    Group__c grp = [
      SELECT Id, Name
      FROM Group__c
      WHERE Division__r.Program__r.Season__c = :originalId
      ORDER BY Name
      LIMIT 1
    ];
    String activityWas = activity.Name;
    String divisionWas = division.Name;
    String groupWas = grp.Name;
    rename(activity, 'Renamed activity');
    rename(division, 'Renamed division');
    rename(grp, 'Renamed group');
    Test.startTest();
    Id copyId = new SeasonCopier(originalId, NEW_START).copy('Summer 2027');
    Test.stopTest();
    Assert.areEqual(
      activityWas,
      [
        SELECT FormerNames__c
        FROM Activity__c
        WHERE Season__c = :copyId AND Name = 'Renamed activity'
      ]
      .FormerNames__c
    );
    Assert.areEqual(
      divisionWas,
      [
        SELECT FormerNames__c
        FROM Division__c
        WHERE Program__r.Season__c = :copyId AND Name = 'Renamed division'
      ]
      .FormerNames__c
    );
    Assert.areEqual(
      groupWas,
      [
        SELECT FormerNames__c
        FROM Group__c
        WHERE
          Division__r.Program__r.Season__c = :copyId
          AND Name = 'Renamed group'
      ]
      .FormerNames__c
    );
  }

  // INGEST-2.22, API-4.9: the one answer to "was this renamed?": names match as imports match
  // them (capitals, spacing and punctuation aside); of two that had the name, the one that had it
  // most recently; a name no one had is no rename.
  @IsTest
  static void renamedFromFindsWhoHadTheNameMostRecently() {
    Activity__c gaga = new Activity__c(
      Name = 'Gaga',
      FormerNames__c = 'Gym games'
    );
    Activity__c dodgeball = new Activity__c(
      Name = 'Dodgeball',
      FormerNames__c = 'Ball games\nGym games'
    );
    List<SObject> both = new List<SObject>{ dodgeball, gaga };
    Assert.areEqual(gaga, FormerNames.renamedFrom('GYM-GAMES', both));
    Assert.areEqual(dodgeball, FormerNames.renamedFrom('ball games', both));
    Assert.isNull(FormerNames.renamedFrom('Archery', both));
    Assert.isNull(FormerNames.renamedFrom('  ', both));
    Assert.isNull(
      FormerNames.renamedFrom(
        'Gym games',
        new List<SObject>{ new Activity__c(Name = 'Gym games') }
      )
    );
  }

  // INGEST-2.22, API-4.9: two that had the name as recently are told apart the same way every
  // time: the first by name, then the first by Id, whichever order they come in.
  @IsTest
  static void renamedFromTellsTwoThatHadTheNameAsRecentlyApartTheSameWay() {
    Id campId = ShoreshTestData.camp('Camp Willow').Id;
    Id seasonId = ShoreshTestData.season(campId, 'Summer 2026').Id;
    Id programId = ShoreshTestData.program(seasonId, 'Main').Id;
    Group__c otters = ShoreshTestData.groupIn(
      ShoreshTestData.division(programId, 'Juniors').Id,
      'Bunk 1'
    );
    Group__c beavers = ShoreshTestData.groupIn(
      ShoreshTestData.division(programId, 'Seniors').Id,
      'Bunk 1'
    );
    Group__c alsoOtters = ShoreshTestData.groupIn(
      ShoreshTestData.division(programId, 'Inters').Id,
      'Bunk 1'
    );
    rename(otters, 'Otters');
    rename(beavers, 'Beavers');
    rename(alsoOtters, 'Otters');
    Map<Id, Group__c> renamed = new Map<Id, Group__c>(
      [SELECT Id, Name, FormerNames__c FROM Group__c]
    );
    Group__c o = renamed.get(otters.Id);
    Group__c b = renamed.get(beavers.Id);
    Group__c a = renamed.get(alsoOtters.Id);
    // By name: Beavers before Otters, either way round.
    Assert.areEqual(
      b,
      FormerNames.renamedFrom('Bunk 1', new List<SObject>{ o, b })
    );
    Assert.areEqual(
      b,
      FormerNames.renamedFrom('Bunk 1', new List<SObject>{ b, o })
    );
    // The same name: the first by Id, either way round.
    Group__c first = String.valueOf(o.Id).compareTo(String.valueOf(a.Id)) < 0
      ? o
      : a;
    Assert.areEqual(
      first,
      FormerNames.renamedFrom('bunk 1', new List<SObject>{ o, a })
    );
    Assert.areEqual(
      first,
      FormerNames.renamedFrom('bunk 1', new List<SObject>{ a, o })
    );
  }

  private static void rename(SObject record, String name) {
    SObject renamed = record.getSObjectType().newSObject(record.Id);
    renamed.put('Name', name);
    Database.update(renamed, AccessLevel.USER_MODE);
  }

  private static String formerOf(Activity__c activity) {
    return [SELECT FormerNames__c FROM Activity__c WHERE Id = :activity.Id]
    .FormerNames__c;
  }
}
