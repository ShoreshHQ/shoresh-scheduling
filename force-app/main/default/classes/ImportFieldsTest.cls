/**
 * What an import writes, one description per kind (ImportFields; architecture review 2026-11-30,
 * #1): Undo, the writer and the AI's stamp read the same description, the writer refuses a field
 * Undo couldn't read back before anything is saved, and an import or copy too big to be undone
 * saves nothing and says so. Made-up camp; records are made inside the scheduler's runAs.
 */
@IsTest
private class ImportFieldsTest {
  // INGEST-5.10: each kind says what Undo does with it, through links of its own object or into it.
  @IsTest
  static void everyKindDescribesItselfThroughItsOwnLinks() {
    Set<String> terms = new Set<String>();
    for (ImportKind kind : ImportFields.kinds()) {
      Assert.isTrue(terms.add(kind.term), 'named once: ' + kind.term);
      Assert.areEqual(kind, ImportFields.ofKind(kind.term));
      Assert.areEqual(kind, ImportFields.kindOf(kind.type));
      Map<String, Schema.SObjectField> own = kind.type.getDescribe()
        .fields.getMap();
      for (Schema.SObjectField field : kind.fields) {
        Assert.isTrue(own.values().contains(field), kind.term + ' ' + field);
      }
      Assert.areEqual(
        kind.undo == ImportKind.UndoRole.WITH_ITEM,
        !kind.items.isEmpty(),
        kind.term + ' names its items only if it goes with them'
      );
      for (Schema.SObjectField link : kind.items) {
        Assert.isTrue(kind.fields.contains(link), kind.term + ' ' + link);
      }
      for (
        Schema.SObjectField link : kind.keptBy ??
          new List<Schema.SObjectField>()
      ) {
        Assert.isTrue(
          link.getDescribe().getReferenceTo().contains(kind.type),
          link + ' points at ' + kind.term
        );
      }
      if (kind.under != null) {
        Assert.isTrue(own.values().contains(kind.under), kind.term);
      }
    }
    Assert.isTrue(terms.contains('Season'), 'Copy season\'s new season');
  }

  // INGEST-5.10: a field an import writes that Undo couldn't read back is refused as it writes,
  // before anything is saved (Shoresh's own mistake: a test of any import or copy fails at once).
  @IsTest
  static void ingest510AFieldUndoCouldNotReadIsRefusedAsItIsWritten() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Cedar Brook (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      ImportWriter writer = new ImportWriter(null);
      Test.startTest();
      try {
        writer.writeTracked(
          'Season',
          new List<SObject>(),
          new List<SObject>{ new Season__c(Id = season.Id, Archived__c = true) }
        );
        Assert.fail('refused');
      } catch (IllegalArgumentException e) {
        Assert.isTrue(e.getMessage().contains('Archived__c'), e.getMessage());
      }
      try {
        writer.saveTracked(
          'Activity',
          new List<SObject>{
            new Activity__c(
              Season__c = season.Id,
              Name = 'Archery',
              FormerNames__c = 'Bows'
            )
          }
        );
      } catch (IllegalArgumentException e) {
        Assert.fail(
          'an activity\'s former names are listed: ' + e.getMessage()
        );
      }
      Test.stopTest();
      Assert.isFalse(
        [SELECT Archived__c FROM Season__c WHERE Id = :season.Id].Archived__c
      );
    }
  }

  // INGEST-5.10: Copy season too big to be undone later copies nothing and says so plainly.
  @IsTest
  static void ingest510ACopyTooBigToUndoCopiesNothingAndSaysSo() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Cedar Brook (made up)');
      Season__c season = ShoreshTestData.fullSeason(camp.Id);
      ImportLog.logLimit = 100;
      Test.startTest();
      try {
        SeasonSetupController.copySeason(
          season.Id,
          'Summer 2027',
          season.StartDate__c.addDays(364)
        );
        Assert.fail('refused');
      } catch (AuraHandledException e) {
        Assert.areEqual(
          'This season is too big to copy and still undo later, so nothing was copied.',
          e.getMessage()
        );
      }
      Test.stopTest();
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Season__c WHERE Name = 'Summer 2027']
      );
    }
  }

  // INGEST-5.10: Import last year's files too big to be undone later save nothing and say so.
  @IsTest
  static void ingest510FilesTooBigToUndoSaveNothingAndSaySo() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Cedar Brook (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      ImportLog.logLimit = 100;
      Test.startTest();
      try {
        ImportController.saveSetup(
          JSON.serialize(ImportTestPlans.newCamp(season.Id))
        );
        Assert.fail('refused');
      } catch (AuraHandledException e) {
        Assert.areEqual(
          'These files are too big to be undone later, so nothing was saved. Import fewer of them at a time.',
          e.getMessage()
        );
      }
      Test.stopTest();
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Program__c WHERE Season__c = :season.Id]
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Import__c WHERE Season__c = :season.Id]
      );
    }
  }
}
