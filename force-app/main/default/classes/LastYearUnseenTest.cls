/**
 * Import last year saves only while the setup is as its review read it (docs/protocol/core.md
 * CORE-6.33): the screen's save, like the AI's, compares Import last year's stamp inside the
 * shared save. Made-up camp only; each test acts as a scheduler on records it made.
 */
@IsTest
private class LastYearUnseenTest {
  private static final String CHANGED = 'Changed by someone else since you opened the file: the review now shows the setup as it is. Look it over and save again.';

  /** Import last year's save of plan, or what refused it. */
  private static String lastYearRefusal(String plan) {
    try {
      ImportController.saveSetup(plan);
    } catch (AuraHandledException e) {
      return e.getMessage();
    }
    return null;
  }

  // CORE-6.33: two saves from the same look at the setup (two people, or a person and the AI):
  // the first is saved, the second refused with nothing of it saved.
  @IsTest
  static void core633TwoImportsFromOneLookSaveOnceAndRefuseTheOther() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      // What the review reads when it starts: the setup with Import last year's stamp.
      SeasonSetupReader.SeasonSetup read = ImportController.getLastYearToReview(
        season.Id,
        camp.Id
      );
      Assert.areEqual(season.Id, read.season.Id);
      Assert.areEqual(
        AgentImportStamp.withSchedules(season.Id, camp.Id),
        read.seen,
        'the stamp the AI\'s Import last year reads'
      );
      Map<String, Object> asked = ImportTestPlans.newCamp(season.Id);
      asked.put('seen', read.seen);
      String plan = JSON.serialize(asked);
      Test.startTest();
      String first = lastYearRefusal(plan);
      String second = lastYearRefusal(plan);
      Test.stopTest();
      Assert.isNull(first, 'the first save is saved: ' + first);
      Assert.areEqual(CHANGED, second);
      Assert.areEqual(
        1,
        [SELECT COUNT() FROM Import__c WHERE Season__c = :season.Id],
        'one import saved, nothing of the second'
      );
    }
  }

  // CORE-6.33: a save that doesn't say what setup it was reviewed from is refused.
  @IsTest
  static void core633AnImportWithNothingSeenIsRefused() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      String plan = JSON.serialize(ImportTestPlans.newCamp(season.Id));
      Test.startTest();
      String said = lastYearRefusal(plan);
      Test.stopTest();
      Assert.areEqual(CHANGED, said);
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Import__c WHERE Season__c = :season.Id]
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Program__c WHERE Season__c = :season.Id]
      );
    }
  }

  // CORE-6.33: the stamp covers what only Import last year's review reads: a week's version
  // saved since the review started refuses the import.
  @IsTest
  static void core633AVersionSavedSinceTheReviewRefusesTheImport() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Id seasonId = ShoreshTestData.fullSeason(camp.Id).Id;
      Map<String, Id> made = ShoreshTestData.lastSeasonIds;
      Map<String, Object> asked = ImportTestPlans.emptyPlan(seasonId);
      asked.put(
        'seen',
        ImportController.getLastYearToReview(seasonId, camp.Id).seen
      );
      // A colleague keeps a version of Week 1 meanwhile: the setup's own stamp is unchanged.
      String setupBefore = AgentImportStamp.of(seasonId, camp.Id);
      ShoreshTestData.savedVersion(
        made.get('Main'),
        made.get('Week 1'),
        'Kept'
      );
      Assert.areEqual(setupBefore, AgentImportStamp.of(seasonId, camp.Id));
      Test.startTest();
      String said = lastYearRefusal(JSON.serialize(asked));
      Test.stopTest();
      Assert.areEqual(CHANGED, said);
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Import__c WHERE Season__c = :seasonId]
      );
    }
  }
}
