/**
 * The camp's words, the season itself and "Same location?" through an agent or the command line
 * (docs/protocol/api.md API-1.56 to API-1.58), on GeneratedTestData's synthetic camp: each the
 * screen's own save, refused with nothing saved when what the AI saw has changed, capitals and all.
 */
@IsTest
private class AgentCampSetupTest {
  private static Season__c season() {
    return [
      SELECT Id, Name, Camp__c, StartDate__c, EndDate__c
      FROM Season__c
      WHERE Id = :GeneratedTestData.ids.get('Season')
      WITH SYSTEM_MODE
    ];
  }

  // API-1.56
  @IsTest
  static void campWordsAreTheCampWordsScreensSaveWithTheWordsSeen() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Season__c season = season();
      Test.startTest();
      List<Object> read = AgentAskFirstTestCalls.ask(
        new AgentReadCampWords(),
        'GET',
        new Map<String, Object>{ 'season' => season.Name }
      );
      // Capitals count: the word read was "Group / Groups".
      List<Object> stale = AgentAskFirstTestCalls.ask(
        new AgentChangeCampWords(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'words' => new Map<String, Object>{ 'Group' => 'Bunk / Bunks' },
          'seen' => new Map<String, Object>{ 'Group' => 'group / groups' }
        }
      );
      Integer afterStale = [SELECT COUNT() FROM CampLabel__c WITH SYSTEM_MODE];
      List<Object> changed = AgentAskFirstTestCalls.ask(
        new AgentChangeCampWords(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'words' => new Map<String, Object>{ 'group' => 'Bunk / Bunks' },
          'seen' => new Map<String, Object>{ 'group' => 'Group / Groups' }
        }
      );
      List<Object> half = AgentAskFirstTestCalls.ask(
        new AgentChangeCampWords(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'words' => new Map<String, Object>{ 'Bunk' => 'Cabin' },
          'seen' => new Map<String, Object>{ 'Bunk' => 'Bunk / Bunks' }
        }
      );
      List<Object> back = AgentAskFirstTestCalls.ask(
        new AgentChangeCampWords(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'words' => new Map<String, Object>{ 'Group' => '(blank)' },
          'seen' => new Map<String, Object>{ 'Group' => 'Bunk / Bunks' }
        }
      );
      Test.stopTest();
      Assert.areEqual(200, read[0], String.valueOf(read[1]));
      Assert.isTrue(
        String.valueOf(read[1]).contains('; Group: Group / Groups;'),
        String.valueOf(read[1])
      );
      // Word walk W1: Seat / Seats; words no screen shows are left out.
      Assert.isTrue(
        String.valueOf(read[1]).contains('; Seat: Seat / Seats;'),
        String.valueOf(read[1])
      );
      Assert.isFalse(
        String.valueOf(read[1]).contains('Conflict:'),
        String.valueOf(read[1])
      );
      // Word walk W2: no screen says "Offering", so the AI isn't offered it either.
      Assert.isFalse(
        String.valueOf(read[1]).contains('Offering:'),
        String.valueOf(read[1])
      );
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(0, afterStale);
      Assert.areEqual(200, changed[0], String.valueOf(changed[1]));
      Assert.isTrue(
        String.valueOf(changed[1]).endsWith(': Group: Bunk / Bunks.'),
        String.valueOf(changed[1])
      );
      Assert.areEqual(400, half[0]);
      Assert.isTrue(
        String.valueOf(half[1])
          .startsWith('Camp words not saved. Give "Group" both'),
        String.valueOf(half[1])
      );
      Assert.areEqual(200, back[0], String.valueOf(back[1]));
      Assert.isTrue(
        String.valueOf(back[1])
          .endsWith(': Group: back to Shoresh\'s own, Group / Groups.'),
        String.valueOf(back[1])
      );
      Assert.areEqual(0, [SELECT COUNT() FROM CampLabel__c WITH SYSTEM_MODE]);
    }
  }

  // API-1.56, CORE-6.26: no words, a word said twice, or a word without what the AI read is
  // refused in plain words, nothing saved.
  @IsTest
  static void campWordsAskedBadlyAreRefusedInPlainWords() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Season__c season = season();
      Test.startTest();
      List<Object> none = AgentAskFirstTestCalls.ask(
        new AgentChangeCampWords(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'words' => new Map<String, Object>(),
          'seen' => new Map<String, Object>()
        }
      );
      List<Object> twice = AgentAskFirstTestCalls.ask(
        new AgentChangeCampWords(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'words' => new Map<String, Object>{
            'Group' => 'Bunk / Bunks',
            'Groups' => 'Cabin / Cabins'
          },
          'seen' => new Map<String, Object>{
            'Group' => 'Group / Groups',
            'Groups' => 'Group / Groups'
          }
        }
      );
      List<Object> unseen = AgentAskFirstTestCalls.ask(
        new AgentChangeCampWords(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'words' => new Map<String, Object>{ 'Group' => 'Bunk / Bunks' },
          'seen' => new Map<String, Object>()
        }
      );
      Test.stopTest();
      Assert.areEqual(400, none[0], String.valueOf(none[1]));
      Assert.isTrue(
        String.valueOf(none[1]).startsWith('Say which words to change'),
        String.valueOf(none[1])
      );
      Assert.areEqual(400, twice[0], String.valueOf(twice[1]));
      Assert.areEqual(
        'Camp words not saved. Say "Group" once.',
        String.valueOf(twice[1])
      );
      Assert.areEqual(400, unseen[0], String.valueOf(unseen[1]));
      Assert.areEqual(
        'Camp words not saved. Say what "Group" was when you read it with read_camp_words (seen).',
        String.valueOf(unseen[1])
      );
      Assert.areEqual(0, [SELECT COUNT() FROM CampLabel__c WITH SYSTEM_MODE]);
    }
  }

  // API-1.56: a word the Camp words screen never shows is refused, naming the words that can be set.
  @IsTest
  static void aWordTheScreenNeverShowsIsRefusedNamingTheWordsThatCanBeSet() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Season__c season = season();
      Test.startTest();
      List<Object> offering = AgentAskFirstTestCalls.ask(
        new AgentChangeCampWords(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'words' => new Map<String, Object>{ 'Offering' => 'Chug / Chugim' },
          'seen' => new Map<String, Object>{
            'Offering' => 'Offering / Offerings'
          }
        }
      );
      List<Object> conflict = AgentAskFirstTestCalls.ask(
        new AgentChangeCampWords(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'words' => new Map<String, Object>{ 'Conflict' => 'Clash / Clashes' },
          'seen' => new Map<String, Object>{
            'Conflict' => 'Conflict / Conflicts'
          }
        }
      );
      Test.stopTest();
      for (
        List<Object> refused : new List<List<Object>>{ offering, conflict }
      ) {
        String said = String.valueOf(refused[1]);
        Assert.areEqual(400, refused[0], said);
        Assert.isTrue(
          said.startsWith('Camp words not saved. Shoresh has no word "'),
          said
        );
        Assert.isTrue(said.contains('The words a camp can set: '), said);
        Set<String> settable = new Set<String>(
          said.substringAfter('can set: ').removeEnd('.').split(', ')
        );
        Assert.isTrue(settable.contains('Group'), said);
        Assert.isFalse(settable.contains('Offering'), said);
        Assert.isFalse(settable.contains('Conflict'), said);
      }
      Assert.areEqual(0, [SELECT COUNT() FROM CampLabel__c WITH SYSTEM_MODE]);
    }
  }

  // API-1.57
  @IsTest
  static void seasonIsTheSeasonFormsSaveWithWhatListSeasonsSaid() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Season__c season = season();
      Test.startTest();
      List<Object> stale = AgentAskFirstTestCalls.ask(
        new AgentChangeSeason(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'fields' => new Map<String, Object>{ 'name' => 'Summer two' },
          'seen' => new Map<String, Object>{
            'name' => season.Name.toUpperCase()
          }
        }
      );
      List<Object> unseen = AgentAskFirstTestCalls.ask(
        new AgentChangeSeason(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'fields' => new Map<String, Object>{ 'end_date' => '2026-08-14' },
          'seen' => new Map<String, Object>{ 'name' => season.Name }
        }
      );
      List<Object> changed = AgentAskFirstTestCalls.ask(
        new AgentChangeSeason(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'fields' => new Map<String, Object>{
            'name' => 'Summer two',
            'end_date' => '2026-08-14'
          },
          'seen' => new Map<String, Object>{
            'name' => season.Name,
            'end_date' => String.valueOf(season.EndDate__c)
          }
        }
      );
      Test.stopTest();
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(400, unseen[0], String.valueOf(unseen[1]));
      Assert.areEqual(200, changed[0], String.valueOf(changed[1]));
      Season__c now = season();
      Assert.areEqual('Summer two', now.Name);
      Assert.areEqual(Date.newInstance(2026, 8, 14), now.EndDate__c);
      Assert.areEqual(season.StartDate__c, now.StartDate__c);
    }
  }

  // API-1.142: a date that doesn't exist is refused through Change season, never moved to one that does.
  @IsTest
  static void changeSeasonRefusesADateThatDoesNotExist() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Season__c season = season();
      Test.startTest();
      List<Object> refused = AgentAskFirstTestCalls.ask(
        new AgentChangeSeason(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'fields' => new Map<String, Object>{ 'end_date' => '2026-02-30' },
          'seen' => new Map<String, Object>{
            'end_date' => String.valueOf(season.EndDate__c)
          }
        }
      );
      Test.stopTest();
      Assert.areEqual(400, refused[0], String.valueOf(refused[1]));
      Assert.isTrue(
        String.valueOf(refused[1]).contains('as a date like'),
        String.valueOf(refused[1])
      );
      Assert.areEqual(season.EndDate__c, season().EndDate__c);
    }
  }

  // API-1.58
  @IsTest
  static void mergeIsTheSameLocationQuestionsWithThePlacesSeen() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Season__c season = season();
      Id pool = GeneratedTestData.ids.get('Pool');
      // In this order in the table: "Pool" and "pool" sort alike by name.
      Database.update(
        new Location__c(Id = pool, SortOrder__c = 1),
        AccessLevel.SYSTEM_MODE
      );
      Location__c other = new Location__c(
        Season__c = season.Id,
        Name = 'pool',
        GroupsThatFit__c = 2,
        SortOrder__c = 2
      );
      Database.insert(other, AccessLevel.SYSTEM_MODE);
      Test.startTest();
      List<Object> read = AgentAskFirstTestCalls.ask(
        new AgentSameLocations(),
        'GET',
        new Map<String, Object>{ 'season' => season.Name, 'name' => 'POOL' }
      );
      // Capitals count: "POOL" is neither place's name.
      List<Object> stale = AgentAskFirstTestCalls.ask(
        new AgentMergeLocations(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'name' => 'Pool',
          'seen' => new Map<String, Object>{ 'Pool' => '1', 'POOL' => '2' }
        }
      );
      Integer afterStale = [
        SELECT COUNT()
        FROM Location__c
        WHERE Id = :other.Id
        WITH SYSTEM_MODE
      ];
      List<Object> merged = AgentAskFirstTestCalls.ask(
        new AgentMergeLocations(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'name' => 'Pool',
          'seen' => new Map<String, Object>{ 'Pool' => '1', 'pool' => '2' }
        }
      );
      Test.stopTest();
      Assert.areEqual(200, read[0], String.valueOf(read[1]));
      Assert.isTrue(
        String.valueOf(read[1])
          .contains(
            '"Pool" (groups that fit: 1, 1 activity here); "pool" (groups that fit: 2, 0 activities here). Camp Setup would keep "Pool" (groups that fit: 2).'
          ),
        String.valueOf(read[1])
      );
      Assert.areEqual(409, stale[0], String.valueOf(stale[1]));
      Assert.areEqual(1, afterStale);
      Assert.areEqual(200, merged[0], String.valueOf(merged[1]));
      Assert.isTrue(
        String.valueOf(merged[1])
          .startsWith(
            'Merged into "Pool" (groups that fit: 2): "pool" deleted, and everything there moved to it.'
          ),
        String.valueOf(merged[1])
      );
      Assert.areEqual(
        0,
        [SELECT COUNT() FROM Location__c WHERE Id = :other.Id WITH SYSTEM_MODE]
      );
      Assert.areEqual(
        2,
        [
          SELECT GroupsThatFit__c
          FROM Location__c
          WHERE Id = :pool
          WITH SYSTEM_MODE
        ]
        .GroupsThatFit__c
      );
    }
  }

  /** "Pool" (1 fits, Swim happens there) and "pool" (2 fit), in that order in the table. */
  private static Location__c twoPools(Season__c season, String otherName) {
    Database.update(
      new Location__c(Id = GeneratedTestData.ids.get('Pool'), SortOrder__c = 1),
      AccessLevel.SYSTEM_MODE
    );
    Location__c other = new Location__c(
      Season__c = season.Id,
      Name = otherName,
      GroupsThatFit__c = 2,
      SortOrder__c = 2
    );
    Database.insert(other, AccessLevel.SYSTEM_MODE);
    return other;
  }

  // API-1.58: the place asked to keep is kept, by its exact name; the ask and
  // the answer say how many activities move; a merge with no seen, or a keep that names neither,
  // is refused with nothing merged.
  @IsTest
  static void mergeKeepsThePlaceAskedForAndSaysWhatMoves() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Season__c season = season();
      Location__c other = twoPools(season, 'pool');
      Map<String, Object> seen = new Map<String, Object>{
        'Pool' => '1',
        'pool' => '2'
      };
      Map<String, Object> keepLower = new Map<String, Object>{
        'season' => season.Name,
        'name' => 'Pool',
        'seen' => seen,
        'keep' => 'pool'
      };
      Map<String, Object> keepNeither = new Map<String, Object>(keepLower);
      keepNeither.put('keep', 'POOL');
      Map<String, Object> noSeen = new Map<String, Object>(keepLower);
      noSeen.remove('seen');
      Test.startTest();
      List<Object> unseen = AgentAskFirstTestCalls.ask(
        new AgentMergeLocations(),
        'POST',
        noSeen
      );
      List<Object> neither = AgentAskFirstTestCalls.ask(
        new AgentMergeLocations(),
        'POST',
        keepNeither
      );
      RestContext.request = new RestRequest();
      RestContext.request.httpMethod = 'POST';
      RestContext.request.requestBody = Blob.valueOf(JSON.serialize(keepLower));
      RestContext.response = new RestResponse();
      AgentMergeLocations.post();
      String asked = RestContext.response.responseBody.toString();
      Integer afterAsk = [
        SELECT COUNT()
        FROM Location__c
        WHERE Season__c = :season.Id AND Name IN ('Pool', 'pool')
        WITH SYSTEM_MODE
      ];
      List<Object> merged = AgentAskFirstTestCalls.ask(
        new AgentMergeLocations(),
        'POST',
        keepLower
      );
      Test.stopTest();
      Assert.areEqual(400, unseen[0], String.valueOf(unseen[1]));
      Assert.areEqual(
        'Nothing was merged. Say each location as read_same_locations said it (seen: {exact name: groups_that_fit}).',
        unseen[1]
      );
      Assert.areEqual(400, neither[0], String.valueOf(neither[1]));
      Assert.areEqual(
        'Nothing was merged. Say which to keep by its exact name: "Pool", "pool".',
        neither[1]
      );
      Assert.isTrue(
        asked.contains(
          'This merges into \\"pool\\" (groups that fit: 2): \\"Pool\\" will be deleted, and everything there (1 activity) moves to it.'
        ),
        asked
      );
      Assert.areEqual(2, afterAsk, 'Nothing merged on the ask');
      Assert.areEqual(200, merged[0], String.valueOf(merged[1]));
      Assert.areEqual(
        'Merged into "pool" (groups that fit: 2): "Pool" deleted, and everything there (1 activity) moved to it.',
        merged[1]
      );
      Assert.areEqual(
        other.Id,
        [
          SELECT Location__c
          FROM Activity__c
          WHERE Id = :GeneratedTestData.ids.get('Swim')
          WITH SYSTEM_MODE
        ]
        .Location__c,
        'Swim moved to the place kept'
      );
      Assert.areEqual(
        0,
        [
          SELECT COUNT()
          FROM Location__c
          WHERE Id = :GeneratedTestData.ids.get('Pool')
          WITH SYSTEM_MODE
        ],
        '"Pool" deleted'
      );
    }
  }

  // API-1.58: two places called exactly the same can't be told apart by name,
  // so they are merged on Camp Setup instead; nothing is merged.
  @IsTest
  static void twoPlacesCalledExactlyTheSameAreNotMergedByName() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Season__c season = season();
      twoPools(season, 'Pool');
      Test.startTest();
      List<Object> refused = AgentAskFirstTestCalls.ask(
        new AgentMergeLocations(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'name' => 'Pool',
          'seen' => new Map<String, Object>{ 'Pool' => '1' }
        }
      );
      Test.stopTest();
      Assert.areEqual(400, refused[0], String.valueOf(refused[1]));
      Assert.areEqual(
        'Nothing was merged. Two locations are called exactly "Pool"; merge them on Camp Setup, where each is its own row.',
        refused[1]
      );
      Assert.areEqual(
        2,
        [
          SELECT COUNT()
          FROM Location__c
          WHERE Season__c = :season.Id AND Name = 'Pool'
          WITH SYSTEM_MODE
        ]
      );
    }
  }

  // CORE-1.0, CORE-1.34: "Same location?" says the camp's Location word and its groups that fit
  // in the camp's Group plural ("Edot that fit"), never the input's name groups_that_fit.
  @IsTest
  static void sameLocationsSayTheCampsOwnWords() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Season__c season = season();
      Database.insert(
        new List<SObject>{
          new Location__c(
            Season__c = season.Id,
            Name = 'pool',
            GroupsThatFit__c = 2,
            SortOrder__c = 99
          ),
          new CampLabel__c(
            Camp__c = season.Camp__c,
            ModelTerm__c = 'Group',
            Singular__c = 'Edah',
            Plural__c = 'Edot'
          ),
          new CampLabel__c(
            Camp__c = season.Camp__c,
            ModelTerm__c = 'Location',
            Singular__c = 'Migrash',
            Plural__c = 'Migrashim'
          )
        },
        AccessLevel.SYSTEM_MODE
      );
      Test.startTest();
      Map<String, Object> pool = new Map<String, Object>{
        'season' => season.Name,
        'name' => 'Pool'
      };
      // Read once a request (CLAUDE.md #60): this answer says the camp's words many times, and
      // they cost one query read cold and none when this request's CampLabels already has them.
      CampLabels.forget();
      Integer before = Limits.getQueries();
      List<Object> read = AgentAskFirstTestCalls.ask(
        new AgentSameLocations(),
        'GET',
        pool
      );
      Integer cold = Limits.getQueries() - before;
      before = Limits.getQueries();
      AgentAskFirstTestCalls.ask(new AgentSameLocations(), 'GET', pool);
      Integer warm = Limits.getQueries() - before;
      List<Object> one = AgentAskFirstTestCalls.ask(
        new AgentSameLocations(),
        'GET',
        new Map<String, Object>{ 'season' => season.Name, 'name' => 'Gym' }
      );
      List<Object> badFit = AgentAskFirstTestCalls.ask(
        new AgentMergeLocations(),
        'POST',
        new Map<String, Object>{
          'season' => season.Name,
          'name' => 'Pool',
          'groups_that_fit' => 'two',
          'seen' => new Map<String, Object>{ 'Pool' => '1', 'pool' => '2' }
        }
      );
      Test.stopTest();
      String said = String.valueOf(read[1]);
      Assert.isTrue(said.startsWith('The Migrashim whose names match'), said);
      Assert.isTrue(said.contains('"Pool" (Edot that fit: 1, '), said);
      Assert.isFalse(said.contains('groups_that_fit'), said);
      Assert.areEqual(
        'Fewer than two Migrashim are called "Gym", capitals and spacing aside, so there is nothing to merge.',
        one[1]
      );
      Assert.areEqual(
        'Nothing was merged. Give the Edot that fit (groups_that_fit) as a whole number, 1 or more.',
        badFit[1]
      );
      Assert.areEqual(1, cold - warm, 'camp words: one query, read once');
    }
  }
}
