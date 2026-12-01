/**
 * Nothing overwritten unseen, inside the shared saves (docs/protocol/core.md CORE-6.26 to
 * CORE-6.32; architecture review 2026-11-30 #4): each save of something someone else may have
 * changed carries what the person saw, and is refused, naming what it is now, when it changed
 * since. Made-up camp only; each test acts as a scheduler on records it made.
 */
@IsTest
private class UnseenOverwritesTest {
  /** words: "Tent/Tents"; seen: the word as it showed, "Group / Groups". */
  private static CampLabels.TermLabel word(
    String term,
    String words,
    String seen
  ) {
    CampLabels.TermLabel row = new CampLabels.TermLabel();
    row.term = term;
    row.singular = words.substringBefore('/');
    row.plural = words.substringAfter('/');
    row.seen = seen;
    return row;
  }

  /** Another person's (or the AI's) word for a term: words "Cabin/Cabins". */
  private static void someoneElsesWord(Id campId, String term, String words) {
    Database.insert(
      new CampLabel__c(
        Camp__c = campId,
        ModelTerm__c = term,
        Singular__c = words.substringBefore('/'),
        Plural__c = words.substringAfter('/')
      ),
      AccessLevel.SYSTEM_MODE
    );
    CampLabels.forget();
  }

  private static String refusal(Id campId, List<CampLabels.TermLabel> words) {
    try {
      SeasonSetupController.saveCampLabels(campId, words);
    } catch (AuraHandledException e) {
      return e.getMessage();
    }
    Assert.fail('Expected the words to be refused');
    return null;
  }

  // CORE-6.26: the create-only save never changes a saved record.
  @IsTest
  static void core626ASavedRecordIsNeverChangedBlind() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      Test.startTest();
      try {
        SeasonSetupController.saveRecords(
          new List<SObject>{ new Season__c(Id = season.Id, Name = 'Summer') }
        );
        Assert.fail('A saved record changed with nothing seen');
      } catch (AuraHandledException e) {
        Assert.areEqual('These screens can\'t save that.', e.getMessage());
      }
      Test.stopTest();
      Assert.areEqual(
        'Summer 2026',
        [SELECT Name FROM Season__c WHERE Id = :season.Id WITH SYSTEM_MODE].Name
      );
    }
  }

  // CORE-6.26: a row save that changes a saved row must say what was seen; ticks alone need none.
  @IsTest
  static void core626ARowChangeWithNothingSeenIsRefused() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      Test.startTest();
      try {
        SetupTablesController.saveRow(
          new Season__c(Id = season.Id, Name = 'Summer'),
          null,
          null
        );
        Assert.fail('A row changed with nothing seen');
      } catch (AuraHandledException e) {
        Assert.areEqual('These screens can\'t save that.', e.getMessage());
      }
      Test.stopTest();
      Assert.areEqual(
        'Summer 2026',
        [SELECT Name FROM Season__c WHERE Id = :season.Id WITH SYSTEM_MODE].Name
      );
    }
  }

  // CORE-6.27: changed since it showed, nothing is saved and the refusal says what it is now.
  @IsTest
  static void core627AWordChangedSinceIsRefusedNamingItNow() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      someoneElsesWord(camp.Id, 'Group', 'Cabin/Cabins');
      Test.startTest();
      String refused = refusal(
        camp.Id,
        new List<CampLabels.TermLabel>{
          word('Group', 'Tent/Tents', 'Group / Groups'),
          word('Division', 'Unit/Units', 'Division / Divisions')
        }
      );
      // Capitals count: "cabin / cabins" is not what it shows.
      String lower = refusal(
        camp.Id,
        new List<CampLabels.TermLabel>{
          word('Group', 'Tent/Tents', 'cabin / cabins')
        }
      );
      // Someone else having made the same change is no refusal.
      SeasonSetupController.saveCampLabels(
        camp.Id,
        new List<CampLabels.TermLabel>{
          word('Group', 'Cabin/Cabins', 'Group / Groups')
        }
      );
      List<CampLabels.TermLabel> now = SeasonSetupController.saveCampLabels(
        camp.Id,
        new List<CampLabels.TermLabel>{
          word('Group', 'Tent/Tents', 'Cabin / Cabins')
        }
      );
      Test.stopTest();
      Assert.areEqual(
        'Changed by someone else since you opened it: "Group" is now "Cabin / Cabins".',
        refused
      );
      Assert.areEqual(refused, lower);
      // Nothing of the refused saves was written, not even the word that was as seen.
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM CampLabel__c
          WHERE ModelTerm__c = 'Division'
          WITH SYSTEM_MODE
        ]
      );
      Map<String, CampLabels.TermLabel> byTerm = new Map<String, CampLabels.TermLabel>();
      for (CampLabels.TermLabel row : now) {
        byTerm.put(row.term, row);
      }
      // The answer is the camp's words as they are now.
      Assert.areEqual('Tent', byTerm.get('Group').singular);
      Assert.areEqual('Division', byTerm.get('Division').singular);
    }
  }

  // CORE-6.27: a word not sent is never saved over (the AI's change stays).
  @IsTest
  static void core627AWordNotSentIsNeverSavedOver() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      someoneElsesWord(camp.Id, 'Group', 'Cabin/Cabins');
      Test.startTest();
      SeasonSetupController.saveCampLabels(
        camp.Id,
        new List<CampLabels.TermLabel>{
          word('Division', 'Unit/Units', 'Division / Divisions')
        }
      );
      Test.stopTest();
      CampLabels words = CampLabels.forCamp(camp.Id);
      Assert.areEqual('Cabin', words.singular('Group'));
      Assert.areEqual('Unit', words.singular('Division'));
    }
  }

  // CORE-6.28: a following word typed back to its standard word on a worksheet is kept.
  @IsTest
  static void core628AFollowingWordTypedBackOnAWorksheetIsKept() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      someoneElsesWord(camp.Id, 'Elective', 'Chug/Chugim');
      Assert.areEqual(
        'Chug',
        CampLabels.forCamp(camp.Id).singular('ElectiveSet')
      );
      // The review read Elective set as "Chug / Chugim" (it follows Elective).
      String plan = ImportTestPlans.asSeen(
        JSON.serialize(
          ImportTestPlans.workbookPlan(
            season.Id,
            new List<Object>(),
            new List<Object>{
              ImportTestPlans.word(
                'ElectiveSet',
                'Elective set',
                'Elective sets'
              )
            }
          )
        )
      );
      Test.startTest();
      ImportSetupSaves.Result result = ImportController.saveWorkbook(plan);
      Test.stopTest();
      Assert.areEqual(1, result.added.get('CampLabel'));
      CampLabels.forget();
      Assert.areEqual(
        'Elective set',
        CampLabels.forCamp(camp.Id).singular('ElectiveSet')
      );
      Assert.areEqual('Chug', CampLabels.forCamp(camp.Id).singular('Elective'));
    }
  }

  // CORE-6.29: a list saved after the setup changed since its review is refused, nothing saved.
  @IsTest
  static void core629AListSavedAfterTheSetupChangedIsRefused() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      Map<String, Object> asked = ImportTestPlans.listPlan(
        season.Id,
        new List<Object>{
          ImportTestPlans.newActivity(
            'Canoeing',
            new Map<String, Object>(),
            new List<Object>()
          )
        }
      );
      // What the screen reads with the setup: the stamp the review keeps.
      String seen = SeasonSetupController.getSeasonSetupInCamp(
          camp.Id,
          season.Id
        )
        .seen;
      Assert.isNotNull(seen);
      asked.put('seen', seen);
      String plan = JSON.serialize(asked);
      // A colleague adds a place meanwhile.
      Database.insert(
        new Location__c(Season__c = season.Id, Name = 'Lake'),
        AccessLevel.USER_MODE
      );
      asked.remove('seen');
      String unseen = JSON.serialize(asked);
      Test.startTest();
      List<String> refused = new List<String>();
      for (String sent : new List<String>{ plan, unseen }) {
        try {
          ImportController.saveList(sent);
          Assert.fail('Saved over a change made since the review');
        } catch (AuraHandledException e) {
          refused.add(e.getMessage());
        }
      }
      Test.stopTest();
      for (String said : refused) {
        Assert.areEqual(
          'Changed by someone else since you opened the file: the review now shows the setup as it is. Look it over and save again.',
          said
        );
      }
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM Activity__c
          WHERE Name = 'Canoeing'
          WITH SYSTEM_MODE
        ]
      );
    }
  }

  // CORE-6.30: the season box is a row save with what each field showed.
  @IsTest
  static void core630TheSeasonBoxIsARowSaveWithWhatItShowed() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      // Renamed by someone else while the box showed "Summer 2026".
      Database.update(
        new Season__c(Id = season.Id, Name = 'Summer 2027'),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      RowSaves.Result stale = SetupTablesController.saveRow(
        new Season__c(Id = season.Id, Name = 'Camp 2026'),
        new Season__c(Id = season.Id, Name = 'Summer 2026'),
        null
      );
      String afterStale = [
        SELECT Name
        FROM Season__c
        WHERE Id = :season.Id
        WITH SYSTEM_MODE
      ]
      .Name;
      RowSaves.Result saved = SetupTablesController.saveRow(
        new Season__c(Id = season.Id, Name = 'Camp 2026'),
        new Season__c(Id = season.Id, Name = 'Summer 2027'),
        null
      );
      Test.stopTest();
      Assert.isFalse(stale.saved());
      Assert.areEqual(new List<String>{ 'Name' }, stale.changed);
      Assert.areEqual('Summer 2027', stale.theirs.get('Name'));
      Assert.areEqual('Summer 2027', afterStale);
      Assert.isTrue(saved.saved());
      Assert.areEqual(
        'Camp 2026',
        [SELECT Name FROM Season__c WHERE Id = :season.Id WITH SYSTEM_MODE].Name
      );
    }
  }

  // CORE-6.32: a merge of a place changed since the question showed it is refused, nothing merged.
  @IsTest
  static void core632AMergeOfAPlaceChangedSinceIsRefused() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      Location__c pool = new Location__c(
        Season__c = season.Id,
        Name = 'Pool',
        GroupsThatFit__c = 1
      );
      Location__c other = new Location__c(
        Season__c = season.Id,
        Name = 'pool',
        GroupsThatFit__c = 1
      );
      Database.insert(
        new List<Location__c>{ pool, other },
        AccessLevel.USER_MODE
      );
      List<Location__c> seen = new List<Location__c>{
        new Location__c(Id = pool.Id, Name = 'Pool', GroupsThatFit__c = 1),
        new Location__c(Id = other.Id, Name = 'pool', GroupsThatFit__c = 1)
      };
      // A colleague says three groups fit at the Pool meanwhile.
      Database.update(
        new Location__c(Id = pool.Id, GroupsThatFit__c = 3),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      String refused;
      try {
        SetupTablesController.mergeLocations(pool.Id, 2, seen);
      } catch (AuraHandledException e) {
        refused = e.getMessage();
      }
      Test.stopTest();
      Assert.areEqual(
        'Changed by someone else since you opened it: "Pool". These locations show as they are now.',
        refused
      );
      Assert.areEqual(
        2,
        [
          SELECT COUNT()
          FROM Location__c
          WHERE Season__c = :season.Id
          WITH SYSTEM_MODE
        ]
      );
      Assert.areEqual(
        3,
        [
          SELECT GroupsThatFit__c
          FROM Location__c
          WHERE Id = :pool.Id
          WITH SYSTEM_MODE
        ]
        .GroupsThatFit__c
      );
    }
  }
}
