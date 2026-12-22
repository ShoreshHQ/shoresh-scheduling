/**
 * MEMO-4.4: a pair of similar names with one the camp's is changed only to the one "same" the
 * screen offers and "different" (c/learned kinds.js similar); a pair with neither keeps all three.
 * Which names are the camp's is the open season's, compared as the screen compares them: capitals
 * and spacing aside. Made-up camp only. The rulebook's allows cases (LearnedCasesTest) hold the
 * answers; these hold the reading of the names.
 */
@IsTest
private class LearnedSimilarNamesTest {
  private static final String PAIR = 'similar|activity|swim|swimmin|swim|Swimmin';

  // The screen's `loose`: trim, one space for each run of white space, lower case.
  @IsTest
  static void aNameIsLooseWithCapitalsAndSpacingAside() {
    Assert.areEqual(
      'arts and crafts',
      SetupNames.loose('  Arts \t and\n CRAFTS ')
    );
    Assert.areEqual('swim', SetupNames.loose(' Swim　'), 'JavaScript spaces');
    Assert.areEqual('', SetupNames.loose('   '));
    Assert.areEqual('', SetupNames.loose((String) null));
    Assert.areEqual('a-b', SetupNames.loose('A-B'), 'punctuation counts');
  }

  // MEMO-4.4: the names come from the pair's own key, escapes and all.
  @IsTest
  static void thePairsNamesAreReadFromItsKey() {
    Set<String> camps = new Set<String>{ 'swim', 'a|b' };
    Assert.areEqual(
      LearnedChoices.PairNames.ONE_IS_CAMPS,
      LearnedChoices.namesOf(PAIR, camps),
      'the first name'
    );
    Assert.areEqual(
      LearnedChoices.PairNames.ONE_IS_CAMPS,
      LearnedChoices.namesOf('similar|activity|x|y|Swimmin|SWIM', camps),
      'the second, in other capitals'
    );
    Assert.areEqual(
      LearnedChoices.PairNames.ONE_IS_CAMPS,
      LearnedChoices.namesOf('similar|activity|x|y|A\\|B|Other', camps),
      'a name with a bar in it'
    );
    Assert.areEqual(
      LearnedChoices.PairNames.NEITHER,
      LearnedChoices.namesOf('similar|activity|x|y|Archery|Archry', camps)
    );
    // Without the file's own names the folds are the names (kinds.js: p[4] || p[2]).
    Assert.areEqual(
      LearnedChoices.PairNames.ONE_IS_CAMPS,
      LearnedChoices.namesOf('similar|activity|swim|swimmin||', camps)
    );
    Assert.areEqual(
      LearnedChoices.PairNames.ONE_IS_CAMPS,
      LearnedChoices.namesOf('similar|activity|swim|swimmin', camps)
    );
    // A blank name is no name, and a question that isn't a pair has none.
    Assert.areEqual(
      LearnedChoices.PairNames.NEITHER,
      LearnedChoices.namesOf('similar|activity||||', new Set<String>{ '' })
    );
    Assert.areEqual(
      LearnedChoices.PairNames.NEITHER,
      LearnedChoices.namesOf('kind|swim', camps)
    );
    Assert.areEqual(
      LearnedChoices.PairNames.NEITHER,
      LearnedChoices.namesOf(null, camps)
    );
  }

  // MEMO-4.4: what the season has set up, and nothing from another season.
  @IsTest
  static void theSeasonsNamesAreRead() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Pine Hollow (made up)');
      Season__c season = TestData.fullSeason(camp.Id);
      TestData.placesAndActivities(season.Id);
      Program__c program = [
        SELECT Id
        FROM Program__c
        WHERE Season__c = :season.Id
        LIMIT 1
      ];
      List<TimeBlock__c> blocks = [
        SELECT Id
        FROM TimeBlock__c
        WHERE Program__c = :program.Id
        ORDER BY Name
        LIMIT 2
      ];
      Division__c holding = TestData.division(program.Id, 'Holding Pen');
      holding.NoDivision__c = true;
      Database.update(holding, AccessLevel.SYSTEM_MODE);
      TestData.groupIn(holding.Id, 'Floaters');
      Database.insert(
        new List<SObject>{
          new FixedActivity__c(
            Program__c = program.Id,
            TimeBlock__c = blocks[0].Id,
            Name = 'Flag Raising'
          ),
          new RecurringActivity__c(
            Program__c = program.Id,
            TimeBlock__c = blocks[1].Id,
            Tuesday__c = true,
            Name = 'Shabbat Dinner'
          )
        },
        AccessLevel.SYSTEM_MODE
      );
      Season__c other = TestData.season(camp.Id, 'Summer 2027 (made up)');
      TestData.activity(other.Id, 'Archery', null);

      Test.startTest();
      Set<String> names = SetupNames.loose(season.Id);
      Test.stopTest();

      for (
        String name : new List<String>{
          'main',
          'period 1',
          'lunch',
          'juniors',
          'group a',
          'field',
          'pool',
          'gym',
          'swim',
          'week 1',
          'flag raising',
          'shabbat dinner',
          'floaters'
        }
      ) {
        Assert.isTrue(names.contains(name), name);
      }
      Assert.isFalse(
        names.contains('holding pen'),
        'DIV-1.1: no division is no name'
      );
      Assert.isFalse(names.contains('archery'), 'another season\'s name');
      Assert.isTrue(
        SetupNames.loose((Id) null).isEmpty(),
        'no season, no names'
      );

      // The whole of it: a pair with one of the season's names, however it is written.
      Assert.areEqual(
        LearnedChoices.PairNames.ONE_IS_CAMPS,
        LearnedChoices.namesOf(
          'similar|activity|x|y|Swimmin|  SWIM ',
          season.Id
        )
      );
      Assert.areEqual(
        LearnedChoices.PairNames.NEITHER,
        LearnedChoices.namesOf(
          'similar|activity|x|y|Archery|Archry',
          season.Id
        ),
        'only this season\'s names'
      );
      Assert.areEqual(
        LearnedChoices.PairNames.NEITHER,
        LearnedChoices.namesOf(PAIR, (Id) null),
        'no season open'
      );
    }
  }

  // MEMO-4.4: Change refuses the other "same" for a pair with a camp name, and takes the screen's.
  @IsTest
  static void changeTakesOnlyTheScreensChoices() {
    System.runAs(TestData.scheduler()) {
      Camp__c camp = TestData.camp('Pine Hollow (made up)');
      Season__c season = TestData.fullSeason(camp.Id);
      TestData.placesAndActivities(season.Id);
      ImportAnswers.rememberEach(
        camp.Id,
        new Map<String, String>{ PAIR => 'a' }
      );
      Camp__c elsewhere = TestData.camp('Cedar Point (made up)');
      Season__c theirs = TestData.season(elsewhere.Id, 'Summer 2031 (made up)');
      Test.startTest();
      Id answerId = idOf(camp.Id);
      // Another camp's season finds no such answer in that camp: nothing is changed.
      Id otherCamp = LearnedController.changeLearnedIn(
        theirs.Id,
        answerId,
        'a'
      );
      String refusal = '';
      try {
        LearnedController.changeLearnedIn(season.Id, answerId, 'b');
      } catch (Exception e) {
        refusal = e.getMessage();
      }
      Id other = idOf(camp.Id);
      // With no season open the screen has no camp names, so it offers all three.
      Id three = LearnedController.changeLearned(camp.Id, answerId, 'b');
      Integer queries = Limits.getQueries();
      Test.stopTest();
      // Two changes: each reads the season's ten kinds of names once, and a few more.
      Assert.isTrue(queries < 60, 'queries: ' + queries);
      Assert.isNull(otherCamp, 'another camp\'s season is not this camp\'s');
      Assert.isTrue(refusal.contains('can\'t be given'), refusal);
      Assert.areEqual(answerId, other, 'nothing was changed');
      Assert.isNotNull(three);
      Assert.areEqual('b', answerOf(camp.Id));
      // Now "b" is its own "same"; "different" is offered, "a" is not.
      Id different = LearnedController.changeLearnedIn(
        season.Id,
        three,
        'different'
      );
      Assert.areEqual('different', answerOf(camp.Id));
      Boolean refusedA = false;
      try {
        LearnedController.changeLearnedIn(season.Id, different, 'a');
      } catch (Exception e) {
        refusedA = true;
      }
      Assert.isTrue(
        refusedA,
        'from different the screen offers b and different'
      );
    }
  }

  private static Id idOf(Id campId) {
    return [SELECT Id FROM ImportAnswer__c WHERE Camp__c = :campId LIMIT 1].Id;
  }

  private static String answerOf(Id campId) {
    return [
      SELECT Answer__c
      FROM ImportAnswer__c
      WHERE Camp__c = :campId
      LIMIT 1
    ]
    .Answer__c;
  }
}
