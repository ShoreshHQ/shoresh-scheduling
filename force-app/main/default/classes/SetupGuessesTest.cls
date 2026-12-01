/**
 * Rules Shoresh guessed are marked for a look (Greg, decision 45; ADR 0006 §21): an import
 * remembers, for the camp, what it worked out rather than read, about each record by its Id; the
 * setup screens mark it until the director says it looks right or changes it, by any path.
 * Made-up camps only; every record is made by the scheduler, inside the same System.runAs.
 */
@IsTest
private class SetupGuessesTest {
  private static final Set<String> ALL_MARKS = new Set<String>{
    'Swim|often',
    'Swim|who',
    'Boating|often',
    'Boating|who',
    'Hall|fits',
    'Bunk 1|division|Juniors'
  };

  /** A new camp's week (ImportTestPlans.newCamp), with what the screen marks as guessed. */
  private static Map<String, Object> guessedPlan(Id seasonId) {
    Map<String, Object> plan = ImportTestPlans.newCamp(seasonId);
    plan.put(
      'guessed',
      new List<Object>{
        guessed('Activity', 'A|Swim', new List<Object>{ 'often', 'who' }),
        guessed('Activity', 'A|Boating', new List<Object>{ 'often', 'who' }),
        guessed('Location', 'L|Hall', new List<Object>{ 'fits' }),
        guessed('Group', 'G|Bunk 1', new List<Object>{ 'division' }),
        // A field that kind can't have guessed is not kept.
        guessed('Group', 'G|Bunk 2', new List<Object>{ 'often' })
      }
    );
    return plan;
  }

  private static Map<String, Object> guessed(
    String kind,
    String key,
    List<Object> fields
  ) {
    return new Map<String, Object>{
      'kind' => kind,
      'key' => key,
      'fields' => fields
    };
  }

  private static ImportSetupSaves.Result imported(Id seasonId) {
    return ImportController.saveSetup(JSON.serialize(guessedPlan(seasonId)));
  }

  /** The camp's guesses as remembered: question -> answer. */
  private static Map<String, String> answersOf(Id campId) {
    Map<String, String> result = new Map<String, String>();
    for (ImportAnswers.Answer answer : ImportController.getAnswers(campId)) {
      if (answer.key.startsWith(SetupGuessValues.PREFIX)) {
        result.put(answer.key, answer.answer);
      }
    }
    return result;
  }

  /** The guesses on What Shoresh has learned, as "<place>|<name>|<field>". */
  private static Set<String> learned(Id campId) {
    Set<String> result = new Set<String>();
    for (LearnedAnswers.Learned row : LearnedController.getLearned(campId)) {
      if (row.question.startsWith(SetupGuessValues.PREFIX)) {
        List<String> parts = row.question.split('\\|');
        result.add(parts[3] + '|' + parts[4] + '|' + parts[5]);
      }
    }
    return result;
  }

  /** The guesses the setup screen gets, as "<record name>|<field>[|<value>]". */
  private static Set<String> marks(Id seasonId) {
    SeasonSetupReader.SeasonSetup setup = SeasonSetupController.getSeasonSetup(
      seasonId
    );
    Map<Id, String> names = new Map<Id, String>();
    for (Activity__c row : setup.activities) {
      names.put(row.Id, row.Name);
    }
    for (Location__c row : setup.locations) {
      names.put(row.Id, row.Name);
    }
    for (SeasonSetupReader.ProgramSetup entry : setup.programs) {
      for (SeasonSetupReader.DivisionSetup d : entry.divisions) {
        for (Group__c g : d.groups) {
          names.put(g.Id, g.Name);
        }
      }
    }
    Set<String> result = new Set<String>();
    for (SetupGuesses.Guess guess : setup.guesses) {
      result.add(
        names.get(guess.recordId) +
          '|' +
          guess.field +
          (guess.value == null ? '' : '|' + guess.value)
      );
    }
    return result;
  }

  private static Id idOf(Id seasonId, String name) {
    for (Activity__c row : [
      SELECT Id
      FROM Activity__c
      WHERE Season__c = :seasonId AND Name = :name
      WITH USER_MODE
    ]) {
      return row.Id;
    }
    for (Location__c row : [
      SELECT Id
      FROM Location__c
      WHERE Season__c = :seasonId AND Name = :name
      WITH USER_MODE
    ]) {
      return row.Id;
    }
    return [
      SELECT Id
      FROM Group__c
      WHERE Division__r.Program__r.Season__c = :seasonId AND Name = :name
      WITH USER_MODE
    ]
    .Id;
  }

  private static Id divisionOf(Id seasonId, String name) {
    return [
      SELECT Id
      FROM Division__c
      WHERE Program__r.Season__c = :seasonId AND Name = :name
      WITH USER_MODE
    ]
    .Id;
  }

  /** One setup table row saved as the director leaves it (Camp Setup's own save). */
  private static void saveRow(SObject record, SObject seen) {
    RowSaves.Result result = SetupTablesController.saveRow(record, seen, null);
    Assert.isTrue(result.saved(), 'saved: ' + result.changed);
  }

  private static Integer guessRows() {
    Integer result = 0;
    for (ImportAnswer__c row : [
      SELECT QuestionKey__c
      FROM ImportAnswer__c
      WITH SYSTEM_MODE
    ]) {
      if (row.QuestionKey__c.startsWith(SetupGuessValues.PREFIX)) {
        result++;
      }
    }
    return result;
  }

  // MEMO-8.1
  @IsTest
  static void anImportRemembersWhatItGuessedAndSetupMarksIt() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      imported(season.Id);

      String inSeason = 'guessed|' + season.Id + '|';
      Id swim = idOf(season.Id, 'Swim');
      Id boating = idOf(season.Id, 'Boating');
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
          idOf(season.Id, 'Hall') => '4',
          inSeason +
          'Group|Main|Bunk 1|division|' +
          idOf(season.Id, 'Bunk 1') => 'Juniors'
        },
        answersOf(camp.Id),
        'each guess with the value saved, named for the list and ending in its record'
      );

      Test.startTest();
      Integer before = Limits.getQueries();
      Set<String> shown = marks(season.Id);
      Integer queries = Limits.getQueries() - before;
      Test.stopTest();
      Assert.areEqual(ALL_MARKS, shown);
      Assert.isTrue(
        queries < 25,
        'Reading the season with its marks stays well under 100 queries: ' +
        queries
      );
    }
  }

  /**
   * N2: a rename of the record, of the division and program around it, or of a division its who
   * names, keeps every mark, and What Shoresh has learned calls it by its name now.
   */
  // MEMO-8.1
  @IsTest
  static void aMarkFollowsItsRecordThroughARename() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      imported(season.Id);
      Id swim = idOf(season.Id, 'Swim');
      Id hall = idOf(season.Id, 'Hall');
      Id juniors = divisionOf(season.Id, 'Juniors');
      Id seniors = divisionOf(season.Id, 'Seniors');
      Id main = [
        SELECT Id
        FROM Program__c
        WHERE Season__c = :season.Id
        WITH USER_MODE
      ]
      .Id;

      Test.startTest();
      saveRow(
        new Activity__c(Id = swim, Name = 'Pool time'),
        new Activity__c(Id = swim, Name = 'Swim')
      );
      saveRow(
        new Location__c(Id = hall, Name = 'Big hall'),
        new Location__c(Id = hall, Name = 'Hall')
      );
      saveRow(
        new Division__c(Id = juniors, Name = 'Younger'),
        new Division__c(Id = juniors, Name = 'Juniors')
      );
      saveRow(
        new Division__c(Id = seniors, Name = 'Older'),
        new Division__c(Id = seniors, Name = 'Seniors')
      );
      saveRow(
        new Program__c(Id = main, Name = 'Day camp'),
        new Program__c(Id = main, Name = 'Main')
      );
      Set<String> shown = marks(season.Id);
      Test.stopTest();

      Assert.areEqual(
        new Set<String>{
          'Pool time|often',
          'Pool time|who',
          'Boating|often',
          'Boating|who',
          'Big hall|fits',
          'Bunk 1|division|Younger'
        },
        shown,
        'every mark stays on its record, renamed'
      );
      Assert.areEqual(
        new Set<String>{
          '|Pool time|often',
          '|Pool time|who',
          '|Boating|often',
          '|Boating|who',
          '|Big hall|fits',
          'Day camp|Bunk 1|division'
        },
        learned(camp.Id),
        'What Shoresh has learned names each by its name now'
      );
    }
  }

  /**
   * N3: two groups of one name in one program, each in its own division, each guessed: both are
   * marked, and Looks right on one leaves the other marked.
   */
  // MEMO-8.1
  @IsTest
  static void twoGroupsOfOneNameEachKeepTheirOwnMark() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      Map<String, Object> plan = guessedPlan(season.Id);
      List<Object> guesses = (List<Object>) plan.get('guessed');
      for (String division : new List<String>{ 'Juniors', 'Seniors' }) {
        ImportTestPlans.add(
          plan,
          'groups',
          ImportTestPlans.entry(
            new List<Object>{
              'key',
              'G|Cabin A ' + division,
              'divisionKey',
              'D|P0|' + division,
              'name',
              'Cabin A',
              'sortOrder',
              9
            }
          )
        );
        guesses.add(
          guessed(
            'Group',
            'G|Cabin A ' + division,
            new List<Object>{ 'division' }
          )
        );
      }
      ImportController.saveSetup(JSON.serialize(plan));
      Id inJuniors = [
        SELECT Id
        FROM Group__c
        WHERE Name = 'Cabin A' AND Division__r.Name = 'Juniors'
        WITH USER_MODE
      ]
      .Id;

      Test.startTest();
      Set<String> both = marks(season.Id);
      SetupGuessesController.confirmGuess(inJuniors, 'division');
      Set<String> after = marks(season.Id);
      Test.stopTest();

      Assert.isTrue(both.contains('Cabin A|division|Juniors'), '' + both);
      Assert.isTrue(both.contains('Cabin A|division|Seniors'), '' + both);
      Assert.isFalse(after.contains('Cabin A|division|Juniors'), '' + after);
      Assert.isTrue(
        after.contains('Cabin A|division|Seniors'),
        'the other Cabin A is still marked: ' + after
      );
    }
  }

  /** N5: a camp with more than 5,000 answers remembered before still sees every mark. */
  // MEMO-8.4
  @IsTest
  static void everyMarkShowsHoweverManyAnswersTheCampHas() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      // Answers remembered before (saved straight, as an import's would be, without their events).
      List<ImportAnswer__c> earlier = new List<ImportAnswer__c>();
      for (Integer i = 0; i < 5001; i++) {
        String question = 'kind|Made-up activity ' + i;
        earlier.add(
          new ImportAnswer__c(
            Camp__c = camp.Id,
            Key__c = ImportAnswers.keyOf(camp.Id, question),
            QuestionKey__c = question,
            Answer__c = 'activity'
          )
        );
      }
      Database.insert(earlier, AccessLevel.USER_MODE);
      imported(season.Id);
      // The guesses are the newest answers: made after the 5,001 before them.
      for (ImportAnswer__c row : [
        SELECT Id, QuestionKey__c
        FROM ImportAnswer__c
        WHERE Camp__c = :camp.Id AND Guess__c != NULL
        WITH USER_MODE
      ]) {
        Test.setCreatedDate(row.Id, Datetime.now().addMinutes(5));
      }

      Test.startTest();
      Set<String> shown = marks(season.Id);
      Test.stopTest();
      Assert.areEqual(ALL_MARKS, shown);
    }
  }

  @IsTest
  static void aChangeAnywhereClearsTheMark() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      imported(season.Id);
      Id swim = idOf(season.Id, 'Swim');
      Id boating = idOf(season.Id, 'Boating');
      Id hall = idOf(season.Id, 'Hall');
      Id bunk = idOf(season.Id, 'Bunk 1');
      Id juniors = divisionOf(season.Id, 'Juniors');
      Id seniors = divisionOf(season.Id, 'Seniors');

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
      Set<String> shown = marks(season.Id);
      Test.stopTest();

      Assert.areEqual(
        new Set<String>{ 'Swim|who', 'Boating|often' },
        shown,
        'only what no one changed is marked'
      );
    }
  }

  /**
   * A value changed and set back to exactly what was guessed is the director's: never marked
   * again (the desktop's "the last write was the director's").
   */
  // MEMO-8.2
  @IsTest
  static void aValueChangedThenSetBackIsNotMarkedAgain() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      imported(season.Id);
      Id swim = idOf(season.Id, 'Swim');
      Id hall = idOf(season.Id, 'Hall');
      Id bunk = idOf(season.Id, 'Bunk 1');
      Id boating = idOf(season.Id, 'Boating');
      Id juniors = divisionOf(season.Id, 'Juniors');
      Id seniors = divisionOf(season.Id, 'Seniors');

      Test.startTest();
      saveRow(
        new Activity__c(Id = swim, TimesPerWeekMax__c = 3),
        new Activity__c(Id = swim, TimesPerWeekMax__c = 2)
      );
      saveRow(
        new Activity__c(Id = swim, TimesPerWeekMax__c = 2),
        new Activity__c(Id = swim, TimesPerWeekMax__c = 3)
      );
      saveRow(
        new Location__c(Id = hall, GroupsThatFit__c = 5),
        new Location__c(Id = hall, GroupsThatFit__c = 4)
      );
      saveRow(
        new Location__c(Id = hall, GroupsThatFit__c = 4),
        new Location__c(Id = hall, GroupsThatFit__c = 5)
      );
      Database.update(
        new Group__c(Id = bunk, Division__c = seniors),
        AccessLevel.USER_MODE
      );
      Database.update(
        new Group__c(Id = bunk, Division__c = juniors),
        AccessLevel.USER_MODE
      );
      ActivityEligibility__c added = new ActivityEligibility__c(
        Activity__c = boating,
        Division__c = juniors
      );
      Database.insert(added, AccessLevel.USER_MODE);
      Database.delete(added, AccessLevel.USER_MODE);
      Set<String> shown = marks(season.Id);
      Test.stopTest();

      Assert.areEqual(
        new Set<String>{ 'Swim|who' },
        shown,
        'each value back as guessed, and none of them marked'
      );
      Assert.areEqual(
        new Set<String>{ '|Swim|who' },
        learned(camp.Id),
        'forgotten, not kept as guesses'
      );
    }
  }

  /** "Same location?": the number that fits is the director's pick, even the one guessed. */
  // MEMO-8.2
  @IsTest
  static void aMergedPlaceIsTheDirectors() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      imported(season.Id);
      Id hall = idOf(season.Id, 'Hall');
      Location__c twin = new Location__c(
        Season__c = season.Id,
        Name = 'hall',
        GroupsThatFit__c = 2
      );
      Database.insert(twin, AccessLevel.USER_MODE);

      Test.startTest();
      SetupTablesController.mergeLocations(hall, new List<Id>{ twin.Id }, 4);
      Set<String> shown = marks(season.Id);
      Test.stopTest();

      Assert.isFalse(shown.contains('Hall|fits'), '' + shown);
    }
  }

  @IsTest
  static void looksRightForgetsJustThatGuess() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      imported(season.Id);
      Id swim = idOf(season.Id, 'Swim');
      Id bunk = idOf(season.Id, 'Bunk 1');

      Test.startTest();
      Integer before = Limits.getQueries();
      SetupGuessesController.confirmGuess(swim, 'often');
      Integer queries = Limits.getQueries() - before;
      SetupGuessesController.confirmGuess(bunk, 'division');
      Test.stopTest();

      Assert.isTrue(queries <= 3, 'Looks right: ' + queries + ' queries');
      Set<String> expected = new Set<String>(ALL_MARKS);
      expected.remove('Swim|often');
      expected.remove('Bunk 1|division|Juniors');
      Assert.areEqual(expected, marks(season.Id));
      Assert.isFalse(
        answersOf(camp.Id)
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
      imported(first.Id);
      SetupGuessesController.confirmGuess(idOf(first.Id, 'Hall'), 'fits');
      // The second import guesses Swim differently: 1 to 3 times a week.
      Map<String, Object> plan = guessedPlan(second.Id);
      for (Object row : (List<Object>) plan.get('activities')) {
        Map<String, Object> activity = (Map<String, Object>) row;
        if (activity.get('name') == 'Swim') {
          activity.put('max', 3);
        }
      }

      Test.startTest();
      ImportController.saveSetup(JSON.serialize(plan));
      SetupGuessesController.confirmGuess(idOf(second.Id, 'Boating'), 'often');
      Test.stopTest();

      Set<String> firstMarks = new Set<String>(ALL_MARKS);
      firstMarks.remove('Hall|fits');
      Assert.areEqual(
        firstMarks,
        marks(first.Id),
        'the first season: Swim still marked, Boating not looked at, Hall still looked at'
      );
      Set<String> secondMarks = new Set<String>(ALL_MARKS);
      secondMarks.remove('Boating|often');
      Assert.areEqual(
        secondMarks,
        marks(second.Id),
        'the second season: its own guesses, Boating looked at'
      );
      Map<String, String> answers = answersOf(camp.Id);
      Assert.areEqual(
        '1-2',
        answers.get(
          'guessed|' +
            first.Id +
            '|Activity||Swim|often|' +
            idOf(first.Id, 'Swim')
        )
      );
      Assert.areEqual(
        '1-3',
        answers.get(
          'guessed|' +
            second.Id +
            '|Activity||Swim|often|' +
            idOf(second.Id, 'Swim')
        )
      );
    }
  }

  /** Copy season: the copies are the director's, and the season copied keeps its marks. */
  // MEMO-8.1
  @IsTest
  static void aCopiedSeasonIsNotMarked() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      imported(season.Id);

      Test.startTest();
      Id copyId = SeasonSetupController.copySeason(
        season.Id,
        'Summer 2028',
        Date.newInstance(2027, 6, 28)
      );
      Test.stopTest();

      Assert.areEqual(new Set<String>(), marks(copyId));
      Assert.areEqual(ALL_MARKS, marks(season.Id));
    }
  }

  /**
   * Deleted on Camp Setup, or with its program: its guesses are forgotten (kept as events), not
   * listed on What Shoresh has learned, and the same name set up again by hand is the director's.
   */
  // MEMO-8.3
  @IsTest
  static void aDeletedThingKeepsNoMark() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      imported(season.Id);
      Id swim = idOf(season.Id, 'Swim');

      Test.startTest();
      SeasonSetupController.deleteRecord(swim);
      Activity__c again = ShoreshTestData.activity(season.Id, 'Swim', null);
      again.TimesPerWeekMin__c = 1;
      again.TimesPerWeekMax__c = 2;
      Database.insert(again, AccessLevel.USER_MODE);
      Set<String> shown = marks(season.Id);
      Test.stopTest();

      Set<String> expected = new Set<String>(ALL_MARKS);
      expected.remove('Swim|often');
      expected.remove('Swim|who');
      Assert.areEqual(expected, shown, 'Swim set up again is not marked');
      Assert.areEqual(4, guessRows(), 'Swim\'s two guesses are forgotten');
      Assert.isFalse(learned(camp.Id).contains('|Swim|often'));
      Integer kept = 0;
      for (
        LearnedEvents.Event event : LearnedController.getLearnedHistory(camp.Id)
      ) {
        if (
          event.what == LearnedEvents.FORGOTTEN &&
          event.question.startsWith(SetupGuessValues.PREFIX)
        ) {
          kept++;
        }
      }
      Assert.areEqual(2, kept, 'each guess forgotten is kept as an event');
    }
  }

  /**
   * A division deleted on Salesforce's record page takes its groups with it, whose own trigger
   * never runs, and their guesses with them.
   */
  // MEMO-8.3
  @IsTest
  static void aDivisionDeletedTakesItsGroupsGuesses() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      imported(season.Id);
      Id juniors = divisionOf(season.Id, 'Juniors');
      // Library covers Juniors, which would hold the division back (Restrict).
      Database.delete(
        [
          SELECT Id
          FROM Coverage__c
          WHERE Division__c = :juniors
          WITH USER_MODE
        ],
        AccessLevel.USER_MODE
      );

      Test.startTest();
      Database.delete(new Division__c(Id = juniors), AccessLevel.USER_MODE);
      Test.stopTest();

      Assert.isFalse(
        learned(camp.Id).contains('Main|Bunk 1|division'),
        '' + learned(camp.Id)
      );
      Assert.areEqual(5, guessRows(), 'only Bunk 1\'s guess goes');
    }
  }

  /** Undo last import takes away what it added, and what it guessed about them. */
  // MEMO-8.3
  @IsTest
  static void undoingTheImportForgetsItsGuesses() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp__c camp = ShoreshTestData.camp('Maple Grove (made up)');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2027');
      ImportSetupSaves.Result result = imported(season.Id);

      Test.startTest();
      ImportController.undoImport(result.importId);
      Test.stopTest();

      Assert.areEqual(0, guessRows());
      Assert.areEqual(new Set<String>(), learned(camp.Id));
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
      Group__c.SObjectType.getDescribe().getKeyPrefix() + '000000000001'
    );
    String question = SetupGuessValues.question(
      recordId,
      'Group',
      'Main | East',
      'Bunk\\1',
      SetupGuessValues.DIVISION,
      recordId
    );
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
      ImportController.saveSetup(
        JSON.serialize(ImportTestPlans.newCamp(season.Id))
      );
      Assert.isTrue(answersOf(camp.Id).isEmpty());
      Assert.isTrue(marks(season.Id).isEmpty());
    }
  }
}
