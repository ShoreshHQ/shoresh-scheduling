/**
 * A made-up camp's import with what Camp Setup marks as guessed (ADR 0006 §21), and how the tests
 * of guess marks read it back: the marks Camp Setup gets, the lines What Shoresh has learned
 * lists, and the guesses remembered. For SetupGuessesTest and SetupGuessesFollowTest; made-up
 * camps only.
 */
@IsTest
public class GuessTestCamp {
  /** Every mark the guessed plan leaves, as "<record name>|<field>[|<value>]". */
  public static final Set<String> ALL_MARKS = new Set<String>{
    'Swim|often',
    'Swim|who',
    'Boating|often',
    'Boating|who',
    'Hall|fits',
    'Bunk 1|division|Juniors'
  };

  /** A new camp's week (ImportTestPlans.newCamp), with what the screen marks as guessed. */
  public static Map<String, Object> guessedPlan(Id seasonId) {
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

  /**
   * The same with nothing holding a place, division or group back from a delete: Lunch in no
   * place, Boating for everyone, no recurring activity (Restrict lookups).
   */
  public static Map<String, Object> deletablePlan(Id seasonId) {
    Map<String, Object> plan = guessedPlan(seasonId);
    for (Object row : (List<Object>) plan.get('fixedActivities')) {
      ((Map<String, Object>) row).remove('locationKey');
    }
    for (Object row : (List<Object>) plan.get('activities')) {
      ((Map<String, Object>) row).put('who', new List<Object>());
    }
    plan.put('recurringActivities', new List<Object>());
    return plan;
  }

  /** Two groups called "Cabin A" in program Main, one in each division, both guessed. */
  public static Map<String, Object> cabinsPlan(Id seasonId) {
    Map<String, Object> plan = guessedPlan(seasonId);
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
    return plan;
  }

  public static Map<String, Object> guessed(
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

  public static ImportSetupSaves.Result imported(Map<String, Object> plan) {
    return ImportController.saveSetup(JSON.serialize(plan));
  }

  /** The camp's guesses as remembered: question -> answer. */
  public static Map<String, String> answersOf(Id campId) {
    Map<String, String> result = new Map<String, String>();
    for (ImportAnswers.Answer answer : ImportController.getAnswers(campId)) {
      if (answer.key.startsWith(SetupGuessValues.PREFIX)) {
        result.put(answer.key, answer.answer);
      }
    }
    return result;
  }

  /** The guesses on What Shoresh has learned, as "<place>|<name>|<field>". */
  public static Set<String> learned(Id campId) {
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
  public static Set<String> marks(Id seasonId) {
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

  /** The season's activity, place or group of that name. */
  public static Id idOf(Id seasonId, String name) {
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
      LIMIT 1
    ]
    .Id;
  }

  public static Id divisionOf(Id seasonId, String name) {
    return [
      SELECT Id
      FROM Division__c
      WHERE Program__r.Season__c = :seasonId AND Name = :name
      WITH USER_MODE
    ]
    .Id;
  }

  public static Id programOf(Id seasonId) {
    return [
      SELECT Id
      FROM Program__c
      WHERE Season__c = :seasonId
      WITH USER_MODE
      LIMIT 1
    ]
    .Id;
  }

  /** One setup table row saved as the director leaves it (Camp Setup's own save). */
  public static void saveRow(SObject record, SObject seen) {
    RowSaves.Result result = SetupTablesController.saveRow(record, seen, null);
    Assert.isTrue(result.saved(), 'saved: ' + result.changed);
  }

  /** Guesses remembered, every camp's. */
  public static Integer guessRows() {
    return [
      SELECT COUNT()
      FROM ImportAnswer__c
      WHERE Guess__c != NULL
      WITH SYSTEM_MODE
    ];
  }

  /** Guesses forgotten and kept as events on What Shoresh has learned's history. */
  public static Integer guessesForgotten(Id campId) {
    Integer result = 0;
    for (
      LearnedEvents.Event event : LearnedController.getLearnedHistory(campId)
    ) {
      if (
        event.what == LearnedEvents.FORGOTTEN &&
        event.question.startsWith(SetupGuessValues.PREFIX)
      ) {
        result++;
      }
    }
    return result;
  }

  /**
   * A scheduler without access to the camp's remembered answers or their history: Shoresh
   * Scheduler's permissions but those two objects' (as an admin might narrow them).
   */
  public static User schedulerWithoutAnswers() {
    User user = ShoreshTestData.userWith(null);
    Set<String> left = new Set<String>{
      ImportAnswer__c.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED)
        .getName(),
      LearnedEvent__c.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED)
        .getName()
    };
    System.runAs(new User(Id = UserInfo.getUserId())) {
      PermissionSet narrowed = new PermissionSet(
        Name = 'Scheduler_without_answers',
        Label = 'Scheduler without answers'
      );
      Database.insert(narrowed, AccessLevel.SYSTEM_MODE);
      List<SObject> grants = new List<SObject>();
      for (ObjectPermissions row : [
        SELECT
          SobjectType,
          PermissionsCreate,
          PermissionsRead,
          PermissionsEdit,
          PermissionsDelete,
          PermissionsViewAllRecords,
          PermissionsModifyAllRecords
        FROM ObjectPermissions
        WHERE Parent.Name = 'Shoresh_Scheduler'
        WITH SYSTEM_MODE
      ]) {
        if (!left.contains(row.SobjectType)) {
          ObjectPermissions copy = row.clone(false, true);
          copy.ParentId = narrowed.Id;
          grants.add(copy);
        }
      }
      Database.insert(grants, AccessLevel.SYSTEM_MODE);
      List<FieldPermissions> fields = new List<FieldPermissions>();
      for (FieldPermissions row : [
        SELECT SobjectType, Field, PermissionsRead, PermissionsEdit
        FROM FieldPermissions
        WHERE Parent.Name = 'Shoresh_Scheduler'
        WITH SYSTEM_MODE
      ]) {
        if (!left.contains(row.SobjectType)) {
          FieldPermissions copy = row.clone(false, true);
          copy.ParentId = narrowed.Id;
          fields.add(copy);
        }
      }
      Database.insert(fields, AccessLevel.SYSTEM_MODE);
      Database.insert(
        new PermissionSetAssignment(
          AssigneeId = user.Id,
          PermissionSetId = narrowed.Id
        ),
        AccessLevel.SYSTEM_MODE
      );
    }
    return user;
  }
}
