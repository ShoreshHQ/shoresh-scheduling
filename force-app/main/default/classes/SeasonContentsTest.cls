/**
 * Delete season's question (SeasonContents) names every kind the season map (SeasonRecords) holds:
 * API-1.141, "each kind it takes in the camp's words".
 */
@IsTest
private class SeasonContentsTest {
  // API-1.141: every kind inside a season is named in the question or goes with a named record
  // that holds it, so a kind added to the season map can't be left out of the question unseen.
  @IsTest
  static void everyKindInTheSeasonMapIsNamedOrGoesWithItsHolder() {
    Set<Schema.SObjectType> covered = SeasonContents.named();
    covered.addAll(SeasonContents.GO_WITH_THEIR_HOLDER);
    Assert.areEqual(SeasonRecords.kinds(), covered);
    Set<Schema.SObjectType> both = SeasonContents.named();
    both.retainAll(SeasonContents.GO_WITH_THEIR_HOLDER);
    Assert.isTrue(both.isEmpty(), String.valueOf(both));
  }

  // API-1.141: the AI's question (the screen's own) names campers, their choices, seats, elective
  // sets, electives, location types and special days placed on days, each counted.
  @IsTest
  static void theQuestionNamesCampersChoicesSeatsElectiveSetsLocationTypesAndSpecialDates() {
    System.runAs(ShoreshTestData.scheduler()) {
      AgentElectivesTestData.camp();
      AgentElectivesTestData.assigned();
      Map<String, Id> ids = AgentElectivesTestData.ids;
      Id seasonId = ids.get('Season');
      SpecialDay__c colorWar = new SpecialDay__c(
        Season__c = seasonId,
        Name = 'Color War'
      );
      Database.insert(
        new List<SObject>{
          colorWar,
          new LocationType__c(Season__c = seasonId, Name = 'Field')
        },
        AccessLevel.USER_MODE
      );
      Database.insert(
        new SpecialDate__c(
          Season__c = seasonId,
          SpecialDay__c = colorWar.Id,
          Week__c = ids.get('Week 2'),
          Day__c = 'Wednesday'
        ),
        AccessLevel.USER_MODE
      );
      String name = [SELECT Name FROM Season__c WHERE Id = :seasonId].Name;
      Test.startTest();
      String asked = new AgentDeleteSeason()
        .preview(new Map<String, Object>{ 'season' => name });
      Test.stopTest();
      for (
        String line : new List<String>{
          '1 Location type,',
          '1 Special day,',
          '1 Special day or special event placed on a day,',
          '1 Elective set,',
          '2 Electives,',
          '2 Campers,',
          'choices of 2 campers,',
          '2 Seats,'
        }
      ) {
        Assert.isTrue(asked.contains(line), line + ' in: ' + asked);
      }
      Assert.isTrue(
        asked.indexOf('Special day or') < asked.indexOf('Elective set') &&
          asked.indexOf('Campers') < asked.indexOf('Seats') &&
          asked.indexOf('Seats') < asked.indexOf('saved schedule'),
        asked
      );
    }
  }
}
