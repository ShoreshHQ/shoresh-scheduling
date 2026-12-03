/**
 * Nothing overwritten unseen, inside the shared saves (docs/protocol/core.md CORE-6.26 to
 * CORE-6.33; architecture review 2026-11-30 #4): each save of something someone else may have
 * changed carries what the person saw, and is refused, naming what it is now, when it changed
 * since. Made-up camp only; each test acts as a scheduler on records it made.
 */
@IsTest
private class UnseenOverwritesTest {
  private static final String LIST_CHANGED = 'Changed by someone else since you opened the file: the review now shows the setup as it is. Look it over and save again.';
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
      // What the review reads when it starts: the setup with its stamp.
      String seen = ImportController.getSetupToReview(season.Id, camp.Id).seen;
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

  /** A changed record of a plan, with what its review showed of the fields it changes. */
  private static Map<String, Object> seenAs(
    Map<String, Object> record,
    Map<String, Object> fields
  ) {
    record.put(
      'seen',
      new Map<String, Object>{
        'fields' => fields,
        'refs' => new Map<String, Object>()
      }
    );
    return record;
  }

  /** A list save's refusal, as the screen hears it; null when it saved. */
  private static String listRefusal(String plan) {
    try {
      ImportController.saveList(plan);
    } catch (AuraHandledException e) {
      return e.getMessage();
    }
    return null;
  }

  // CORE-6.29: a special event a colleague edits after the review is read refuses the list: its
  // record is compared field by field with what the review showed (whether or not the stamp,
  // kept to the second, has moved).
  @IsTest
  static void core629ASpecialEventEditedSinceRefusesTheList() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      SpecialEvent__c colorWar = new SpecialEvent__c(
        Season__c = season.Id,
        Name = 'Color War'
      );
      Database.insert(colorWar, AccessLevel.USER_MODE);
      Map<String, Object> asked = ImportTestPlans.listPlan(
        season.Id,
        new List<Object>{
          seenAs(
            ImportTestPlans.rec(
              'SpecialEvent',
              colorWar.Id,
              new Map<String, Object>{ 'Notes__c' => 'Bring shirts' }
            ),
            new Map<String, Object>{ 'Notes__c' => null }
          )
        }
      );
      asked.put(
        'seen',
        ImportController.getSetupToReview(season.Id, camp.Id).seen
      );
      // A colleague edits it meanwhile.
      Database.update(
        new SpecialEvent__c(Id = colorWar.Id, Notes__c = 'Two teams'),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      String refused = listRefusal(JSON.serialize(asked));
      Test.stopTest();
      Assert.areEqual(LIST_CHANGED, refused);
      Assert.areEqual(
        'Two teams',
        [
          SELECT Notes__c
          FROM SpecialEvent__c
          WHERE Id = :colorWar.Id
          WITH SYSTEM_MODE
        ]
        .Notes__c
      );
    }
  }

  // CORE-6.29: a When it runs box a colleague already removed is refused as changed since, never
  // a raw error.
  @IsTest
  static void core629AnOffTimeBoxRemovedSinceRefusesTheList() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      Program__c program = ShoreshTestData.program(season.Id, 'Main');
      TimeBlock__c block = ShoreshTestData.timeBlock(program.Id, 'Period 1', 9);
      Location__c gym = new Location__c(
        Season__c = season.Id,
        Name = 'Gym',
        GroupsThatFit__c = 2
      );
      Database.insert(gym, AccessLevel.USER_MODE);
      Activity__c archery = ShoreshTestData.activity(
        season.Id,
        'Archery',
        gym.Id
      );
      Database.insert(archery, AccessLevel.USER_MODE);
      ActivityOffTime__c tuesday = new ActivityOffTime__c(
        Activity__c = archery.Id,
        TimeBlock__c = block.Id,
        Day__c = 'Tuesday'
      );
      Database.insert(tuesday, AccessLevel.USER_MODE);
      Map<String, Object> asked = ImportTestPlans.listPlan(
        season.Id,
        new List<Object>{
          new Map<String, Object>{
            'kind' => 'ActivityOffTime',
            'id' => tuesday.Id,
            'remove' => true,
            'fields' => new Map<String, Object>()
          }
        }
      );
      asked.put(
        'seen',
        ImportController.getSetupToReview(season.Id, camp.Id).seen
      );
      // A colleague puts the box back on first.
      Database.delete(tuesday, AccessLevel.USER_MODE);
      Test.startTest();
      String refused = listRefusal(JSON.serialize(asked));
      Test.stopTest();
      Assert.areEqual(LIST_CHANGED, refused);
    }
  }

  // CORE-6.26: a linked choice's name and who it applies to are saved only as seen.
  @IsTest
  static void core626ALinkedChoiceChangedSinceIsRefusedNamingItNow() {
    System.runAs(ShoreshTestData.scheduler()) {
      LinkedChoicesMenu menu = new LinkedChoicesMenu();
      LinkedChoiceSaves.Edit first = new LinkedChoiceSaves.Edit();
      first.offeringId = menu.dramaId;
      first.name = 'Drama';
      first.periodsOn.add(menu.period('Monday', 'Period 1'));
      Id choiceId = LinkedChoicesController.saveLinkedChoice(
        JSON.serialize(first)
      );
      // A colleague renames it meanwhile.
      Database.update(
        new LinkedChoice__c(Id = choiceId, Name = 'Drama double'),
        AccessLevel.USER_MODE
      );
      LinkedChoiceSaves.Edit rename = new LinkedChoiceSaves.Edit();
      rename.id = choiceId;
      rename.name = 'Drama twice';
      rename.seenName = 'Drama';
      LinkedChoiceSaves.Edit unseen = new LinkedChoiceSaves.Edit();
      unseen.id = choiceId;
      unseen.appliesTo = 'OnlyThese';
      LinkedChoiceSaves.Edit same = new LinkedChoiceSaves.Edit();
      same.id = choiceId;
      same.name = 'Drama double';
      same.seenName = 'Drama';
      Test.startTest();
      List<String> refused = new List<String>();
      for (
        LinkedChoiceSaves.Edit edit : new List<LinkedChoiceSaves.Edit>{
          rename,
          unseen
        }
      ) {
        try {
          LinkedChoicesController.saveLinkedChoice(JSON.serialize(edit));
          refused.add(null);
        } catch (AuraHandledException e) {
          refused.add(e.getMessage());
        }
      }
      // Someone else having made the same change is no refusal.
      LinkedChoicesController.saveLinkedChoice(JSON.serialize(same));
      Test.stopTest();
      Assert.areEqual(
        'Changed by someone else since you opened it: it is now called "Drama double".',
        refused[0]
      );
      Assert.areEqual('These screens can\'t save that.', refused[1]);
      LinkedChoice__c now = [
        SELECT Name, AppliesTo__c
        FROM LinkedChoice__c
        WHERE Id = :choiceId
        WITH SYSTEM_MODE
      ];
      Assert.areEqual('Drama double', now.Name);
      Assert.areEqual('All', now.AppliesTo__c);
    }
  }

  // CORE-6.26: the weeks' Undo puts them back only while they have the dates following gave them.
  @IsTest
  static void core626AWeekMovedSinceStopsTheWeeksUndo() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = new Season__c(
        Name = 'Summer 2026',
        Camp__c = camp.Id,
        StartDate__c = Date.newInstance(2026, 6, 29),
        EndDate__c = Date.newInstance(2026, 7, 11)
      );
      Database.insert(season, AccessLevel.USER_MODE);
      Program__c main = new Program__c(
        Season__c = season.Id,
        Name = 'Main',
        Monday__c = true,
        Tuesday__c = true,
        Wednesday__c = true,
        Thursday__c = true,
        Friday__c = true
      );
      Database.insert(main, AccessLevel.USER_MODE);
      SeasonSetupController.addWeeksFromSeasonDates(season.Id);
      Database.update(
        new Program__c(Id = main.Id, Saturday__c = true),
        AccessLevel.USER_MODE
      );
      SeasonWeeksFollow.Followed followed = SeasonWeeksFollow.followProgramDays(
        season.Id
      );
      Assert.areEqual(2, followed.moved.size(), followed.said);
      // A colleague moves Week 2's last day meanwhile (to neither its old nor its new last day).
      Database.update(
        new Week__c(
          Id = followed.moved[1].weekId,
          EndDate__c = Date.newInstance(2026, 7, 9)
        ),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      String refused;
      try {
        SeasonSetupController.putWeeksBack(JSON.serialize(followed.moved));
      } catch (AuraHandledException e) {
        refused = e.getMessage();
      }
      Test.stopTest();
      Assert.areEqual(
        'Changed by someone else since you opened it: "Week 2" now runs Mon, Jul 6, 2026 to Thu, Jul 9, 2026. Nothing was put back.',
        refused
      );
      // Week 1 stays on the dates following gave it: nothing was put back.
      Assert.areEqual(
        Date.newInstance(2026, 7, 4),
        [
          SELECT EndDate__c
          FROM Week__c
          WHERE Id = :followed.moved[0].weekId
          WITH SYSTEM_MODE
        ]
        .EndDate__c
      );
    }
  }

  // CORE-6.26: a row save refuses a field its seen doesn't say; a field seen blank is said.
  @IsTest
  static void core626ARowFieldWithNothingSeenIsRefused() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      Location__c pool = new Location__c(
        Season__c = season.Id,
        Name = 'Pool',
        GroupsThatFit__c = 1
      );
      Database.insert(pool, AccessLevel.USER_MODE);
      Test.startTest();
      String refused;
      try {
        SetupTablesController.saveRow(
          new Location__c(Id = pool.Id, Name = 'Lake', Notes__c = 'Deep'),
          new Location__c(Id = pool.Id, Name = 'Pool'),
          null
        );
      } catch (AuraHandledException e) {
        refused = e.getMessage();
      }
      // As a screen sends it: the blank field named, with null (JSON), as Salesforce reads a
      // screen's record.
      Location__c seenBlank = (Location__c) JSON.deserialize(
        JSON.serialize(
          new Map<String, Object>{
            'attributes' => new Map<String, Object>{
              'type' => ShoreshSchema.queryName(Location__c.SObjectType)
            },
            'Id' => pool.Id,
            'Name' => 'Pool',
            ShoreshSchema.queryName(Location__c.Notes__c) => null
          }
        ),
        Location__c.class
      );
      RowSaves.Result saved = SetupTablesController.saveRow(
        new Location__c(Id = pool.Id, Name = 'Lake', Notes__c = 'Deep'),
        seenBlank,
        null
      );
      Test.stopTest();
      Assert.areEqual('These screens can\'t save that.', refused);
      Assert.isTrue(saved.saved());
      Assert.areEqual(
        'Deep',
        [SELECT Notes__c FROM Location__c WHERE Id = :pool.Id WITH SYSTEM_MODE]
        .Notes__c
      );
    }
  }

  // CORE-6.32: a merge must keep one of the places the question showed.
  @IsTest
  static void core632AMergeKeepingAPlaceNotShownIsRefused() {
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
      Test.startTest();
      String refused;
      try {
        SetupTablesController.mergeLocations(
          pool.Id,
          1,
          new List<Location__c>{
            new Location__c(Id = other.Id, Name = 'pool', GroupsThatFit__c = 1)
          }
        );
      } catch (AuraHandledException e) {
        refused = e.getMessage();
      }
      Test.stopTest();
      Assert.areEqual('These screens can\'t save that.', refused);
      Assert.areEqual(
        2,
        [
          SELECT COUNT()
          FROM Location__c
          WHERE Season__c = :season.Id
          WITH SYSTEM_MODE
        ]
      );
    }
  }

  // CORE-6.27: the standard words typed when someone already put the word back are the same
  // change; a following word changed since is said as it reads, never as Shoresh's own.
  @IsTest
  static void core627SameWordsAreNoRefusalAndAFollowingWordIsSaidAsItReads() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      // Group was put back by someone else; Elective set follows Elective's Chug.
      someoneElsesWord(camp.Id, 'Elective', 'Chug/Chugim');
      Test.startTest();
      SeasonSetupController.saveCampLabels(
        camp.Id,
        new List<CampLabels.TermLabel>{
          word('Group', 'Group/Groups', 'Cabin / Cabins')
        }
      );
      String refused = refusal(
        camp.Id,
        new List<CampLabels.TermLabel>{
          word('ElectiveSet', 'Club/Clubs', 'Elective set / Elective sets')
        }
      );
      Test.stopTest();
      Assert.areEqual(
        'Changed by someone else since you opened it: "Elective set" is now "Chug / Chugim".',
        refused
      );
      Assert.areEqual(
        1,
        [
          SELECT COUNT()
          FROM CampLabel__c
          WHERE Camp__c = :camp.Id
          WITH SYSTEM_MODE
        ]
      );
    }
  }

  // CORE-6.29: the setup a review starts from, read without the camp said (the season's own),
  // gives the same stamp; a season that is gone is said as a read that failed.
  @IsTest
  static void core629TheSetupToReviewIsTheSeasonsOwnOrSaidAsNotRead() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Camp Willow');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      Season__c gone = ShoreshTestData.season(camp.Id, 'Summer 2025');
      Database.delete(gone, AccessLevel.USER_MODE);
      Test.startTest();
      SeasonSetupReader.SeasonSetup withCamp = ImportController.getSetupToReview(
        season.Id,
        camp.Id
      );
      SeasonSetupReader.SeasonSetup ownCamp = ImportController.getSetupToReview(
        season.Id,
        null
      );
      String notRead;
      try {
        ImportController.getSetupToReview(gone.Id, null);
      } catch (AuraHandledException e) {
        notRead = e.getMessage();
      }
      Test.stopTest();
      Assert.isNotNull(withCamp.seen);
      Assert.areEqual(withCamp.seen, ownCamp.seen);
      Assert.areEqual(season.Id, ownCamp.season.Id);
      Assert.isNotNull(notRead, 'A season that is gone is said, never read');
    }
  }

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
      Assert.areEqual(LIST_CHANGED, second);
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
      Assert.areEqual(LIST_CHANGED, said);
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
      Assert.areEqual(LIST_CHANGED, said);
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Import__c WHERE Season__c = :seasonId]
      );
    }
  }
}
