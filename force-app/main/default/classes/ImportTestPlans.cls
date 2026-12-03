/**
 * Import plans for tests, built the way the import screen builds them (c/shoreshImportEngine
 * planFor). Made-up camp only.
 */
@IsTest
public class ImportTestPlans {
  public static final List<String> WEEK = new List<String>{
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday'
  };

  /**
   * A plan as the screen sends it once its review is read (CORE-6.29): the setup's stamp as it is
   * now (seen), and each camp word with what it shows now, unless the test said otherwise.
   */
  public static String asSeen(String planText) {
    Map<String, Object> plan = (Map<String, Object>) JSON.deserializeUntyped(
      planText
    );
    Id seasonId = (Id) (String) plan.get('seasonId');
    Id campId = [
      SELECT Camp__c
      FROM Season__c
      WHERE Id = :seasonId
      WITH SYSTEM_MODE
    ]
    .Camp__c;
    if (!plan.containsKey('seen')) {
      plan.put('seen', AgentImportStamp.of(seasonId, campId));
    }
    Object words = plan.get('campWords');
    if (words instanceof List<Object>) {
      Map<String, String> shown = new Map<String, String>();
      for (CampLabels.TermLabel row : CampLabels.forCamp(campId).all()) {
        shown.put(row.term, CampLabelSaves.shown(row));
      }
      for (Object word : (List<Object>) words) {
        Map<String, Object> entry = (Map<String, Object>) word;
        if (!entry.containsKey('seen')) {
          entry.put('seen', shown.get((String) entry.get('term')));
        }
      }
    }
    ImportTestSeen.fill(plan.get('records'));
    return JSON.serialize(plan);
  }

  /**
   * An Import last year plan as the screen sends it once its review is read (CORE-6.33): with the
   * stamp of the setup, weeks' schedules and special days' plans as they are now (seen), unless
   * the test said otherwise. Text that isn't a plan, or a season not found, is sent as it is.
   */
  public static String lastYearSeen(String planText) {
    Map<String, Object> plan;
    try {
      plan = (Map<String, Object>) JSON.deserializeUntyped(planText);
    } catch (Exception e) {
      return planText;
    }
    Object season = plan.get('seasonId');
    if (plan.containsKey('seen') || !(season instanceof String)) {
      return planText;
    }
    Id seasonId = (Id) (String) season;
    for (Season__c row : [
      SELECT Camp__c
      FROM Season__c
      WHERE Id = :seasonId
      WITH SYSTEM_MODE
    ]) {
      plan.put('seen', AgentImportStamp.withSchedules(seasonId, row.Camp__c));
    }
    return JSON.serialize(plan);
  }

  public static Map<String, Object> entry(List<Object> pairs) {
    Map<String, Object> result = new Map<String, Object>();
    for (Integer i = 0; i < pairs.size(); i += 2) {
      result.put((String) pairs[i], pairs[i + 1]);
    }
    return result;
  }

  public static Map<String, Object> emptyPlan(Id seasonId) {
    Map<String, Object> plan = new Map<String, Object>{
      'seasonId' => seasonId,
      'files' => 'maple-grove.xlsx'
    };
    for (
      String name : new List<String>{
        'programs',
        'timeBlocks',
        'divisions',
        'groups',
        'locations',
        'activities',
        'fixedActivities',
        'recurringActivities',
        'versions',
        // A week's day with its own time blocks, as a special day (INGEST-4.3).
        'specialDays',
        'remember',
        'forget'
      }
    ) {
      plan.put(name, new List<Object>());
    }
    return plan;
  }

  public static void add(Map<String, Object> plan, String name, Object value) {
    ((List<Object>) plan.get(name)).add(value);
  }

  /** A new camp's week: Main, three blocks, Juniors (Bunks 1-2) and Seniors (Bunks 3-4). */
  public static Map<String, Object> newCamp(Id seasonId) {
    Map<String, Object> plan = emptyPlan(seasonId);
    add(
      plan,
      'programs',
      entry(
        new List<Object>{
          'key',
          'P0',
          'name',
          'Main',
          'days',
          WEEK,
          'sortOrder',
          1
        }
      )
    );
    List<List<String>> blocks = new List<List<String>>{
      new List<String>{ 'Period 1', '09:00', '09:45', 'Morning' },
      new List<String>{ 'Lunch', '12:00', '12:45', 'Afternoon' },
      new List<String>{ 'Period 2', '13:00', '13:45', 'Afternoon' }
    };
    for (Integer i = 0; i < blocks.size(); i++) {
      add(
        plan,
        'timeBlocks',
        entry(
          new List<Object>{
            'key',
            'B|P0|' + i,
            'programKey',
            'P0',
            'name',
            blocks[i][0],
            'start',
            blocks[i][1],
            'end',
            blocks[i][2],
            'partOfDay',
            blocks[i][3],
            'sortOrder',
            i + 1
          }
        )
      );
    }
    add(
      plan,
      'divisions',
      entry(
        new List<Object>{
          'key',
          'D|P0|Juniors',
          'programKey',
          'P0',
          'name',
          'Juniors',
          'sortOrder',
          1
        }
      )
    );
    add(
      plan,
      'divisions',
      entry(
        new List<Object>{
          'key',
          'D|P0|Seniors',
          'programKey',
          'P0',
          'name',
          'Seniors',
          'sortOrder',
          2
        }
      )
    );
    for (Integer i = 1; i <= 4; i++) {
      add(
        plan,
        'groups',
        entry(
          new List<Object>{
            'key',
            'G|Bunk ' + i,
            'divisionKey',
            i <= 2 ? 'D|P0|Juniors' : 'D|P0|Seniors',
            'name',
            'Bunk ' + i,
            'sortOrder',
            i
          }
        )
      );
    }
    add(
      plan,
      'locations',
      entry(
        new List<Object>{ 'key', 'L|Hall', 'name', 'Hall', 'groupsThatFit', 4 }
      )
    );
    add(
      plan,
      'activities',
      entry(
        new List<Object>{
          'key',
          'A|Swim',
          'name',
          'Swim',
          'length',
          1,
          'min',
          1,
          'max',
          2,
          'groupsAtOnce',
          2,
          'who',
          new List<Object>(),
          'sortOrder',
          1
        }
      )
    );
    add(
      plan,
      'activities',
      entry(
        new List<Object>{
          'key',
          'A|Boating',
          'name',
          'Boating',
          'length',
          1,
          'min',
          0,
          'max',
          1,
          'groupsAtOnce',
          1,
          'who',
          new List<Object>{ 'D|P0|Seniors' },
          'sortOrder',
          2
        }
      )
    );
    add(
      plan,
      'fixedActivities',
      entry(
        new List<Object>{
          'key',
          'F|P0|Lunch',
          'programKey',
          'P0',
          'name',
          'Lunch',
          'blockKey',
          'B|P0|1',
          'length',
          1,
          'locationKey',
          'L|Hall'
        }
      )
    );
    add(
      plan,
      'recurringActivities',
      entry(
        new List<Object>{
          'key',
          'R|P0|Library',
          'programKey',
          'P0',
          'name',
          'Library',
          'blockKey',
          'B|P0|2',
          'length',
          1,
          'days',
          new List<Object>{ 'Wednesday' },
          'who',
          new List<Object>{ 'D|P0|Juniors' }
        }
      )
    );
    return plan;
  }

  /** Monday of a week as last year's version: Swim, Lunch, and a Zoo trip not set up yet. */
  public static void addVersion(Map<String, Object> plan, Week__c week) {
    Map<String, Object> grid = new Map<String, Object>{
      'b' => new List<Object>{
        new List<Object>{ 'B|P0|0', 'Period 1', '09:00', '09:45' },
        new List<Object>{ 'B|P0|1', 'Lunch', '12:00', '12:45' },
        new List<Object>{ 'B|P0|2', 'Period 2', '13:00', '13:45' }
      },
      'g' => new List<Object>{
        new List<Object>{ 'G|Bunk 1', 'Bunk 1' },
        new List<Object>{ 'G|Bunk 2', 'Bunk 2' },
        new List<Object>{ 'G|Bunk 3', 'Bunk 3' },
        new List<Object>{ 'G|Bunk 4', 'Bunk 4' }
      },
      'i' => new List<Object>{
        new List<Object>{ 'A', 'A|Swim', 'Swim' },
        new List<Object>{ 'F', 'F|P0|Lunch', 'Lunch' },
        new List<Object>{ 'T', '', 'Zoo trip' }
      },
      'r' => new List<Object>{ '1,2,', '1,2,', ',2,3', ',2,3' }
    };
    add(
      plan,
      'versions',
      entry(
        new List<Object>{
          'programKey',
          'P0',
          'weekId',
          week.Id,
          'name',
          'Imported from maple-grove.xlsx',
          'days',
          new List<Object>{
            new Map<String, Object>{
              'date' => String.valueOf(week.StartDate__c),
              'grid' => grid
            }
          }
        }
      )
    );
  }

  /**
   * A plan or an import's log as the namespaced package will spell it: every custom name (a key,
   * or text such as a log's object or field, ending in __c) given ShoreshSchema's prefix. Set
   * ShoreshSchema.simulatedPrefix = 'Shoresh__' first.
   */
  public static Object packaged(Object value) {
    return packagedValue(JSON.deserializeUntyped(JSON.serialize(value)));
  }

  private static Object packagedValue(Object value) {
    if (value instanceof Map<String, Object>) {
      return packagedMap((Map<String, Object>) value);
    }
    if (value instanceof List<Object>) {
      List<Object> result = new List<Object>();
      for (Object item : (List<Object>) value) {
        result.add(packagedValue(item));
      }
      return result;
    }
    return value instanceof String ? packagedText((String) value) : value;
  }

  private static Map<String, Object> packagedMap(Map<String, Object> given) {
    Map<String, Object> result = new Map<String, Object>();
    for (String key : given.keySet()) {
      result.put(packagedText(key), packagedValue(given.get(key)));
    }
    return result;
  }

  private static String packagedText(String text) {
    String prefix = ShoreshSchema.prefix();
    Boolean customName = Pattern.matches('[A-Za-z][A-Za-z0-9_]*__c', text);
    return customName && !text.startsWith(prefix) ? prefix + text : text;
  }

  /**
   * The imports with Created__c and Changed__c each holding the whole of their half, read back
   * from all its fields (ImportLogged), for tests that read a log.
   */
  public static List<Import__c> wholeLogs(List<Import__c> imports) {
    for (Import__c done : imports) {
      String created = ImportLogged.createdOf(done);
      String changed = ImportLogged.changedOf(done);
      done.Created__c = created;
      done.Changed__c = changed;
    }
    return imports;
  }

  /**
   * Rewrites an import's log (in system mode: schedulers can't edit it) as the namespaced package
   * would report its fields, so Undo can be shown to read it the same.
   */
  public static Import__c packageLog(Id importId) {
    Import__c done = [
      SELECT
        Id,
        Created__c,
        Created2__c,
        Created3__c,
        Changed__c,
        Changed2__c,
        Changed3__c
      FROM Import__c
      WHERE Id = :importId
    ];
    // Read back whole and kept again across the fields as an import keeps it (ImportLogged).
    ImportLogged.fitting(
        JSON.serialize(
          packaged(JSON.deserializeUntyped(ImportLogged.createdOf(done)))
        ),
        JSON.serialize(
          packaged(JSON.deserializeUntyped(ImportLogged.changedOf(done)))
        ),
        'too big'
      )
      .putInto(done);
    Database.update(done, AccessLevel.SYSTEM_MODE);
    return done;
  }

  /** A camp workbook's plan, as the import screen sends it. */
  public static Map<String, Object> workbookPlan(
    Id seasonId,
    List<Object> records,
    List<Object> campWords
  ) {
    return new Map<String, Object>{
      'seasonId' => seasonId,
      'files' => 'camp.xlsx',
      'records' => records,
      'campWords' => campWords,
      'remember' => new List<Object>(),
      'forget' => new List<Object>()
    };
  }

  public static Map<String, Object> linked(
    Map<String, Object> record,
    Map<String, Object> refs
  ) {
    record.put('refs', refs);
    return record;
  }

  public static Map<String, Object> rec(
    String kind,
    String keyOrId,
    Map<String, Object> fields
  ) {
    Map<String, Object> r = new Map<String, Object>{
      'kind' => kind,
      'fields' => fields,
      'refs' => new Map<String, Object>()
    };
    r.put(keyOrId.contains(':') ? 'key' : 'id', keyOrId);
    return r;
  }

  public static Map<String, Object> word(
    String term,
    String singular,
    String plural
  ) {
    return new Map<String, Object>{
      'kind' => 'CampLabel',
      'term' => term,
      'fields' => new Map<String, Object>{
        'Singular__c' => singular,
        'Plural__c' => plural
      }
    };
  }

  /** A setup list's plan (activities screen), as the import screen sends it. */
  public static Map<String, Object> listPlan(
    Id seasonId,
    List<Object> records
  ) {
    return new Map<String, Object>{
      'seasonId' => seasonId,
      'screen' => 'activities',
      'files' => 'activities.csv (Activities)',
      'records' => records,
      'remember' => new List<Object>(),
      'forget' => new List<Object>()
    };
  }

  public static Map<String, Object> newActivity(
    String name,
    Map<String, Object> refs,
    List<Object> who
  ) {
    return new Map<String, Object>{
      'kind' => 'Activity',
      'key' => 'Activity:' + name,
      'fields' => new Map<String, Object>{
        'Name' => name,
        'Length__c' => 1,
        'TimesPerWeekMin__c' => 2,
        'TimesPerWeekMax__c' => 3,
        'NoWeeklyMax__c' => false,
        'Priority__c' => 'High',
        // Board games is a rain plan in these lists, so it is indoors (a rain plan has to be).
        'Outdoor__c' => name != 'Board games',
        'GroupsAtOnce__c' => 1,
        'NoGroupLimit__c' => false
      },
      'refs' => refs,
      'who' => who
    };
  }
}
