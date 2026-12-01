/**
 * A list or worksheet changes an existing record only while each field and link it writes holds
 * what its review showed (docs/protocol/core.md CORE-6.29, ImportSeenRows). Every save here carries
 * the setup's stamp as it is, so only the per-record compare can refuse it. Made-up camp only.
 */
@IsTest
private class ImportSeenRowsTest {
  private static final String CHANGED = 'Changed by someone else since you opened the file: the review now shows the setup as it is. Look it over and save again.';

  /** A season with a gym, a pool, Archery at the gym and a 9:00 Period 1 on Main. */
  private class Camp {
    Season__c season;
    Id campId;
    Location__c gym;
    Location__c pool;
    Activity__c archery;
    TimeBlock__c period1;
    Week__c week1;
  }

  private static Camp camp() {
    Camp c = new Camp();
    Camp__c record = ShoreshTestData.camp('Pine Hollow (made up)');
    c.campId = record.Id;
    c.season = ShoreshTestData.season(record.Id, 'Summer 2031');
    Program__c main = ShoreshTestData.program(c.season.Id, 'Main');
    c.period1 = ShoreshTestData.timeBlock(main.Id, 'Period 1', 9);
    c.gym = new Location__c(
      Season__c = c.season.Id,
      Name = 'Gym',
      GroupsThatFit__c = 2
    );
    c.pool = new Location__c(
      Season__c = c.season.Id,
      Name = 'Pool',
      GroupsThatFit__c = 1
    );
    Database.insert(
      new List<Location__c>{ c.gym, c.pool },
      AccessLevel.USER_MODE
    );
    c.archery = ShoreshTestData.activity(c.season.Id, 'Archery', c.gym.Id);
    c.archery.TimesPerWeekMax__c = 3;
    c.archery.Outdoor__c = false;
    Database.insert(c.archery, AccessLevel.USER_MODE);
    c.week1 = ShoreshTestData.weeks(c.season.Id, 1)[0];
    return c;
  }

  /** A changed record with what its review showed. */
  private static Map<String, Object> changed(
    Id recordId,
    Map<String, Object> fields,
    Map<String, Object> seen
  ) {
    // The plan's kind: the object's local name without its suffix ("Activity").
    String kind = ShoreshSchema.localName(recordId.getSObjectType())
      .removeEnd('__c');
    Map<String, Object> record = ImportTestPlans.rec(kind, recordId, fields);
    record.put('seen', seen);
    return record;
  }

  private static Map<String, Object> seenOf(Map<String, Object> fields) {
    return new Map<String, Object>{
      'fields' => fields,
      'refs' => new Map<String, Object>()
    };
  }

  /** The save's refusal (null when it saved), with the setup's stamp as it is now. */
  private static String refusal(
    Camp c,
    List<Object> records,
    Boolean workbook
  ) {
    Map<String, Object> plan = workbook
      ? ImportTestPlans.workbookPlan(c.season.Id, records, new List<Object>())
      : ImportTestPlans.listPlan(c.season.Id, records);
    // The stamp as it is: only the record's own compare can refuse.
    plan.put('seen', AgentImportStamp.of(c.season.Id, c.campId));
    try {
      if (workbook) {
        ImportController.saveWorkbook(JSON.serialize(plan));
      } else {
        ImportController.saveList(JSON.serialize(plan));
      }
    } catch (AuraHandledException e) {
      return e.getMessage();
    }
    return null;
  }

  private static Decimal maxOf(Id activityId) {
    return [
      SELECT TimesPerWeekMax__c
      FROM Activity__c
      WHERE Id = :activityId
      WITH SYSTEM_MODE
    ]
    .TimesPerWeekMax__c;
  }

  // CORE-6.29: a seen that isn't what the record holds is refused, with no colleague edit since
  // the stamp was read (so only the record's own compare can refuse it).
  @IsTest
  static void aSeenThatIsNotTheRecordIsRefused() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp c = camp();
      Test.startTest();
      String refused = refusal(
        c,
        new List<Object>{
          changed(
            c.archery.Id,
            new Map<String, Object>{ 'TimesPerWeekMax__c' => 4 },
            seenOf(new Map<String, Object>{ 'TimesPerWeekMax__c' => 2 })
          )
        },
        false
      );
      Test.stopTest();
      Assert.areEqual(CHANGED, refused);
      Assert.areEqual(3, maxOf(c.archery.Id));
    }
  }

  // CORE-6.29: someone else having made the same change is no refusal.
  @IsTest
  static void someoneElsesSameChangeIsNoRefusal() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp c = camp();
      Database.update(
        new Activity__c(Id = c.archery.Id, TimesPerWeekMax__c = 4),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      String refused = refusal(
        c,
        new List<Object>{
          changed(
            c.archery.Id,
            new Map<String, Object>{ 'TimesPerWeekMax__c' => 4 },
            seenOf(new Map<String, Object>{ 'TimesPerWeekMax__c' => 3 })
          )
        },
        false
      );
      Test.stopTest();
      Assert.isNull(refused);
      Assert.areEqual(4, maxOf(c.archery.Id));
    }
  }

  // CORE-6.29: a field written that the record's seen doesn't mention is refused.
  @IsTest
  static void aWrittenFieldItsSeenDoesNotSayIsRefused() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp c = camp();
      Test.startTest();
      String refused = refusal(
        c,
        new List<Object>{
          changed(
            c.archery.Id,
            new Map<String, Object>{
              'TimesPerWeekMax__c' => 4,
              'Notes__c' => 'Bring arm guards'
            },
            seenOf(new Map<String, Object>{ 'TimesPerWeekMax__c' => 3 })
          )
        },
        false
      );
      Test.stopTest();
      Assert.areEqual('These screens can\'t save that.', refused);
      Assert.areEqual(3, maxOf(c.archery.Id));
    }
  }

  // CORE-6.29: tick boxes and links as the record holds them are saved.
  @IsTest
  static void tickBoxesAndLinksAsTheRecordHoldsThemAreSaved() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp c = camp();
      Map<String, Object> asSeen = changed(
        c.archery.Id,
        new Map<String, Object>{ 'Outdoor__c' => true },
        new Map<String, Object>{
          'fields' => new Map<String, Object>{ 'Outdoor__c' => false },
          'refs' => new Map<String, Object>{ 'Location__c' => c.gym.Id }
        }
      );
      asSeen.put('refs', new Map<String, Object>{ 'Location__c' => c.pool.Id });
      Test.startTest();
      String saved = refusal(c, new List<Object>{ asSeen }, false);
      Test.stopTest();
      Assert.isNull(saved);
      Activity__c now = [
        SELECT Outdoor__c, Location__c
        FROM Activity__c
        WHERE Id = :c.archery.Id
        WITH SYSTEM_MODE
      ];
      Assert.isTrue(now.Outdoor__c);
      Assert.areEqual(c.pool.Id, now.Location__c);
    }
  }

  // CORE-6.29: a tick box or a link someone else changed before the stamp was read is refused.
  @IsTest
  static void aTickBoxOrALinkChangedIsRefused() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp c = camp();
      // Someone else makes it outdoors at the pool.
      Database.update(
        new Activity__c(
          Id = c.archery.Id,
          Outdoor__c = true,
          Location__c = c.pool.Id
        ),
        AccessLevel.USER_MODE
      );
      Map<String, Object> staleTick = changed(
        c.archery.Id,
        new Map<String, Object>{ 'Outdoor__c' => false },
        seenOf(new Map<String, Object>{ 'Outdoor__c' => false })
      );
      Map<String, Object> staleLink = changed(
        c.archery.Id,
        new Map<String, Object>(),
        new Map<String, Object>{
          'fields' => new Map<String, Object>(),
          'refs' => new Map<String, Object>{ 'Location__c' => c.gym.Id }
        }
      );
      staleLink.put(
        'refs',
        new Map<String, Object>{ 'Location__c' => c.gym.Id }
      );
      Test.startTest();
      String tick = refusal(c, new List<Object>{ staleTick }, false);
      String link = refusal(c, new List<Object>{ staleLink }, false);
      Test.stopTest();
      Assert.areEqual(CHANGED, tick);
      Assert.areEqual(CHANGED, link);
      Activity__c now = [
        SELECT Outdoor__c, Location__c
        FROM Activity__c
        WHERE Id = :c.archery.Id
        WITH SYSTEM_MODE
      ];
      Assert.isTrue(now.Outdoor__c);
      Assert.areEqual(c.pool.Id, now.Location__c);
    }
  }

  // CORE-6.29: times are compared, seen as "HH:mm".
  @IsTest
  static void timesAreCompared() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp c = camp();
      String nine = String.valueOf(startOf(c.period1.Id)).left(5);
      Test.startTest();
      String wrong = refusal(
        c,
        new List<Object>{
          changed(
            c.period1.Id,
            new Map<String, Object>{ 'StartTime__c' => '08:30' },
            seenOf(new Map<String, Object>{ 'StartTime__c' => '07:00' })
          )
        },
        false
      );
      String asText = refusal(
        c,
        new List<Object>{
          changed(
            c.period1.Id,
            new Map<String, Object>{ 'StartTime__c' => '08:30' },
            seenOf(new Map<String, Object>{ 'StartTime__c' => nine })
          )
        },
        false
      );
      Test.stopTest();
      Assert.areEqual(CHANGED, wrong);
      Assert.isNull(asText);
    }
  }

  // CORE-6.29: a time seen as the screens hold it (milliseconds since midnight) is read as one.
  @IsTest
  static void aTimeSeenInMillisecondsIsCompared() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp c = camp();
      Time start = startOf(c.period1.Id);
      Integer ms = (start.hour() * 60 + start.minute()) * 60 * 1000;
      Test.startTest();
      String asMilliseconds = refusal(
        c,
        new List<Object>{
          changed(
            c.period1.Id,
            new Map<String, Object>{ 'StartTime__c' => '08:30' },
            seenOf(new Map<String, Object>{ 'StartTime__c' => ms })
          )
        },
        false
      );
      Test.stopTest();
      Assert.isNull(asMilliseconds);
      Assert.areEqual('08:30', String.valueOf(startOf(c.period1.Id)).left(5));
    }
  }

  private static Time startOf(Id blockId) {
    return [
      SELECT StartTime__c
      FROM TimeBlock__c
      WHERE Id = :blockId
      WITH SYSTEM_MODE
    ]
    .StartTime__c;
  }

  // CORE-6.29: a worksheet's week dates are compared.
  @IsTest
  static void datesAreCompared() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp c = camp();
      Date endsNow = [
        SELECT EndDate__c
        FROM Week__c
        WHERE Id = :c.week1.Id
        WITH SYSTEM_MODE
      ]
      .EndDate__c;
      String now = String.valueOf(endsNow).left(10);
      String before = String.valueOf(endsNow.addDays(-1)).left(10);
      Test.startTest();
      String wrong = refusal(
        c,
        new List<Object>{
          changed(
            c.week1.Id,
            new Map<String, Object>{ 'EndDate__c' => before },
            // Seen a day later than it ends.
            seenOf(
              new Map<String, Object>{
                'EndDate__c' => String.valueOf(endsNow.addDays(1)).left(10)
              }
            )
          )
        },
        true
      );
      String asSeen = refusal(
        c,
        new List<Object>{
          changed(
            c.week1.Id,
            new Map<String, Object>{ 'EndDate__c' => before },
            seenOf(new Map<String, Object>{ 'EndDate__c' => now })
          )
        },
        true
      );
      Test.stopTest();
      Assert.areEqual(CHANGED, wrong);
      Assert.isNull(asSeen);
    }
  }

  // CORE-6.29: a link written after a record new in the same list (a rain plan) is compared too,
  // even when it is the record's only change.
  @IsTest
  static void aLinkWrittenLaterIsCompared() {
    System.runAs(ShoreshTestData.scheduler()) {
      Camp c = camp();
      Map<String, Object> indoor = ImportTestPlans.newActivity(
        'Board games',
        new Map<String, Object>(),
        new List<Object>()
      );
      Map<String, Object> rainPlan = changed(
        c.archery.Id,
        new Map<String, Object>(),
        new Map<String, Object>{
          'fields' => new Map<String, Object>(),
          // Seen with a rain plan it doesn't have.
          'refs' => new Map<String, Object>{ 'RainPlan__c' => c.archery.Id }
        }
      );
      rainPlan.put(
        'refs',
        new Map<String, Object>{ 'RainPlan__c' => 'Activity:Board games' }
      );
      Test.startTest();
      String refused = refusal(c, new List<Object>{ indoor, rainPlan }, false);
      ((Map<String, Object>) ((Map<String, Object>) rainPlan.get('seen'))
          .get('refs'))
        .put('RainPlan__c', null);
      String saved = refusal(c, new List<Object>{ indoor, rainPlan }, false);
      Test.stopTest();
      Assert.areEqual(CHANGED, refused);
      Assert.isNull(saved);
      Assert.areEqual(
        'Board games',
        [
          SELECT RainPlan__r.Name
          FROM Activity__c
          WHERE Id = :c.archery.Id
          WITH SYSTEM_MODE
        ]
        .RainPlan__r.Name
      );
    }
  }
}
