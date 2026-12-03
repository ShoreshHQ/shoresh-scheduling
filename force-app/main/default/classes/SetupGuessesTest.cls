/**
 * Rules Shoresh guessed are marked for a look (Greg, decision 45; ADR 0006 §21): an import
 * remembers, for the camp, what it worked out rather than read, about each record by its Id; the
 * setup screens mark it until the director says it looks right or changes it. How a mark follows
 * its record is SetupGuessesFollowTest. Made-up camps only (GuessTestCamp); every record is made
 * by the scheduler, inside the same System.runAs.
 */
@IsTest
private class SetupGuessesTest {
  // MEMO-8.1
  @IsTest
  static void anImportRemembersWhatItGuessedAndSetupMarksIt() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));

      String inSeason = 'guessed|' + season.Id + '|';
      Id swim = GuessTestCamp.idOf(season.Id, 'Swim');
      Id boating = GuessTestCamp.idOf(season.Id, 'Boating');
      Assert.areEqual(
        new Map<String, String>{
          inSeason +
          'Activity||Swim|often|' +
          swim => '1-2',
          inSeason +
          'Activity||Swim|who|' +
          swim => 'everyone',
          inSeason +
          'Activity||Boating|often|' +
          boating => '0-1',
          inSeason +
          'Activity||Boating|who|' +
          boating => 'main/seniors',
          inSeason +
          'Location||Hall|fits|' +
          GuessTestCamp.idOf(season.Id, 'Hall') => '4',
          inSeason +
          'Group|Main|Bunk 1|division|' +
          GuessTestCamp.idOf(season.Id, 'Bunk 1') => 'Juniors'
        },
        GuessTestCamp.answersOf(camp.Id),
        'each guess with the value saved, named for the list and ending in its record'
      );

      Test.startTest();
      Integer before = Limits.getQueries();
      Set<String> shown = GuessTestCamp.marks(season.Id);
      Integer queries = Limits.getQueries() - before;
      Test.stopTest();
      Assert.areEqual(GuessTestCamp.ALL_MARKS, shown);
      Assert.isTrue(
        queries < 25,
        'Reading the season with its marks stays well under 100 queries: ' +
        queries
      );
    }
  }

  // MEMO-8.2
  @IsTest
  static void aChangeAnywhereClearsTheMark() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
      Id swim = GuessTestCamp.idOf(season.Id, 'Swim');
      Id boating = GuessTestCamp.idOf(season.Id, 'Boating');
      Id hall = GuessTestCamp.idOf(season.Id, 'Hall');
      Id bunk = GuessTestCamp.idOf(season.Id, 'Bunk 1');
      Id juniors = GuessTestCamp.divisionOf(season.Id, 'Juniors');
      Id seniors = GuessTestCamp.divisionOf(season.Id, 'Seniors');

      Test.startTest();
      // Edited as Salesforce's own record page would: no screen involved.
      Database.update(
        new List<SObject>{
          new Activity__c(Id = swim, TimesPerWeekMax__c = 3),
          new Location__c(Id = hall, GroupsThatFit__c = 5),
          new Group__c(Id = bunk, Division__c = seniors)
        },
        AccessLevel.USER_MODE
      );
      Database.insert(
        new ActivityEligibility__c(
          Activity__c = boating,
          Division__c = juniors
        ),
        AccessLevel.USER_MODE
      );
      Set<String> shown = GuessTestCamp.marks(season.Id);
      Test.stopTest();

      Assert.areEqual(
        new Set<String>{ 'Swim|who', 'Boating|often' },
        shown,
        'only what no one changed is marked'
      );
      Assert.areEqual(
        4,
        GuessTestCamp.guessesForgotten(camp.Id),
        'each guess forgotten is kept as an event'
      );
    }
  }

  @IsTest
  static void looksRightForgetsJustThatGuess() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
      Id swim = GuessTestCamp.idOf(season.Id, 'Swim');
      Id bunk = GuessTestCamp.idOf(season.Id, 'Bunk 1');

      Test.startTest();
      Integer before = Limits.getQueries();
      SetupGuessesController.confirmGuess(swim, 'often');
      Integer queries = Limits.getQueries() - before;
      SetupGuessesController.confirmGuess(bunk, 'division');
      Test.stopTest();

      Assert.isTrue(queries <= 3, 'Looks right: ' + queries + ' queries');
      Set<String> expected = new Set<String>(GuessTestCamp.ALL_MARKS);
      expected.remove('Swim|often');
      expected.remove('Bunk 1|division|Juniors');
      Assert.areEqual(expected, GuessTestCamp.marks(season.Id));
      Assert.isFalse(
        GuessTestCamp.answersOf(camp.Id)
          .containsKey(
            'guessed|' + season.Id + '|Activity||Swim|often|' + swim
          ),
        'forgotten, not kept as an answer'
      );
    }
  }

  /**
   * A camp that imports into two seasons: each season keeps its own guesses. A second import that
   * guesses differently, a Looks right in one season, or a guess already looked at in the other
   * never changes what the other season marks.
   */
  @IsTest
  static void eachSeasonKeepsItsOwnGuesses() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c first = ShoreshTestData.season(camp.Id, 'Summer 2027');
      Season__c second = ShoreshTestData.season(camp.Id, 'Summer 2028');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(first.Id));
      SetupGuessesController.confirmGuess(
        GuessTestCamp.idOf(first.Id, 'Hall'),
        'fits'
      );
      // The second import guesses Swim differently: 1 to 3 times a week.
      Map<String, Object> plan = GuessTestCamp.guessedPlan(second.Id);
      for (Object row : (List<Object>) plan.get('activities')) {
        Map<String, Object> activity = (Map<String, Object>) row;
        if (activity.get('name') == 'Swim') {
          activity.put('max', 3);
        }
      }

      String sent = ImportTestStamps.lastYearSeen(JSON.serialize(plan));
      Test.startTest();
      ImportController.saveSetup(sent);
      SetupGuessesController.confirmGuess(
        GuessTestCamp.idOf(second.Id, 'Boating'),
        'often'
      );

      // Read back inside the block too: the two imports before it fill the test's own limits.
      Set<String> firstMarks = new Set<String>(GuessTestCamp.ALL_MARKS);
      firstMarks.remove('Hall|fits');
      Assert.areEqual(
        firstMarks,
        GuessTestCamp.marks(first.Id),
        'the first season: Swim still marked, Boating not looked at, Hall still looked at'
      );
      Set<String> secondMarks = new Set<String>(GuessTestCamp.ALL_MARKS);
      secondMarks.remove('Boating|often');
      Assert.areEqual(
        secondMarks,
        GuessTestCamp.marks(second.Id),
        'the second season: its own guesses, Boating looked at'
      );
      Map<String, String> answers = GuessTestCamp.answersOf(camp.Id);
      Assert.areEqual(
        '1-2',
        answers.get(
          'guessed|' +
            first.Id +
            '|Activity||Swim|often|' +
            GuessTestCamp.idOf(first.Id, 'Swim')
        )
      );
      Assert.areEqual(
        '1-3',
        answers.get(
          'guessed|' +
            second.Id +
            '|Activity||Swim|often|' +
            GuessTestCamp.idOf(second.Id, 'Swim')
        )
      );
      Test.stopTest();
    }
  }

  @IsTest
  static void looksRightOnSomethingThatCannotBeGuessedIsRefused() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      Program__c program = ShoreshTestData.program(season.Id, 'Main');
      TimeBlock__c block = ShoreshTestData.timeBlock(program.Id, 'Period 1', 9);
      Activity__c archery = ShoreshTestData.activity(
        season.Id,
        'Archery',
        null
      );
      Database.insert(archery, AccessLevel.SYSTEM_MODE);
      for (
        List<Object> call : new List<List<Object>>{
          new List<Object>{ archery.Id, 'fits' },
          new List<Object>{ block.Id, 'often' },
          new List<Object>{ null, 'often' }
        }
      ) {
        try {
          SetupGuessesController.confirmGuess((Id) call[0], (String) call[1]);
          Assert.fail('refused: ' + call);
        } catch (AuraHandledException e) {
          Assert.areEqual(
            'That can\'t be marked as looked at.',
            e.getMessage()
          );
        }
      }
    }
  }

  @IsTest
  static void looksRightOnSomethingDeletedSaysSo() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(GuessTestCamp.guessedPlan(season.Id));
      Id swim = GuessTestCamp.idOf(season.Id, 'Swim');
      Database.delete(swim, AccessLevel.USER_MODE);
      String refusal;
      Test.startTest();
      try {
        SetupGuessesController.confirmGuess(swim, 'often');
      } catch (AuraHandledException e) {
        refusal = e.getMessage();
      }
      Test.stopTest();
      Assert.areEqual('That was not found. It may have been deleted.', refusal);
    }
  }

  @IsTest
  static void aLongWhoListIsKeptAsItsDigest() {
    List<String> targets = new List<String>();
    for (Integer i = 0; i < 40; i++) {
      targets.add('main/bunk number ' + i);
    }
    String digest = SetupGuessValues.who(targets);
    Assert.isTrue(digest.startsWith('sha256:'), digest);
    Assert.isTrue(digest.length() <= 255);
    List<String> reversed = new List<String>();
    for (Integer i = targets.size() - 1; i >= 0; i--) {
      reversed.add(targets[i]);
    }
    Assert.areEqual(
      digest,
      SetupGuessValues.who(reversed),
      'the same who in any order'
    );
    Assert.areEqual('everyone', SetupGuessValues.who(new List<String>()));
  }

  @IsTest
  static void aNameWithABarIsKeptWholeInItsQuestion() {
    Id recordId = Id.valueOf(
      Group__c.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED)
        .getKeyPrefix() + '000000000001'
    );
    SetupGuessRecords.Now record = new SetupGuessRecords.Now(
      new Group__c(Id = recordId, Name = 'Bunk\\1'),
      'Group'
    );
    record.place = 'Main | East';
    String question = record.question(SetupGuessValues.DIVISION);
    Assert.isTrue(
      question.contains('|Main \\| East|Bunk\\\\1|division|'),
      question
    );
    Assert.areEqual(
      SetupGuessValues.guessOf(recordId, SetupGuessValues.DIVISION),
      SetupGuessValues.guessOf(question)
    );
    Assert.isNull(SetupGuessValues.guessOf('kind|Lunch'));
    Assert.isNull(SetupGuessValues.guessOf('guessed|s|Activity||Swim|often'));
  }

  @IsTest
  static void aCampWithNothingGuessedReadsAsBefore() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      GuessTestCamp.imported(ImportTestPlans.newCamp(season.Id));
      Assert.isTrue(GuessTestCamp.answersOf(camp.Id).isEmpty());
      Assert.isTrue(GuessTestCamp.marks(season.Id).isEmpty());
    }
  }
}
