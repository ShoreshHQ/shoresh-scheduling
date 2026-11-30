/**
 * A large camp (CORE-6.22), for LargeCampLimitsTest and LargeCampClearTest: Generated Schedule's limit-test camp
 * (GeneratedLimitsTest.bigCamp, 8 groups x 8 time blocks) at a large camp's size, 40 groups x 10
 * time blocks x 5 days. Synthetic camp.
 */
@IsTest
public class LargeCampTestData {
  // A large camp's size (CORE-6.22): groups in four divisions, time blocks, and activities, each
  // at a place that fits two groups, so 40 groups fill every time block with no clash.
  public static final Integer LARGE_GROUPS = 40;
  public static final Integer LARGE_BLOCKS = 10;
  public static final Integer LARGE_ACTIVITIES = 20;

  /**
   * The large camp: Main runs Monday to Friday with 40 groups in
   * four divisions and 10 time blocks, Flagpole (fixed) every morning, in a numbered-days season of
   * two weeks; 20 activities ("Activity 1" to "Activity 20"), each at its own place that fits two
   * groups. Made by whoever runs it (a scheduler, in System.runAs).
   */
  public static Map<String, Id> camp() {
    SetTimeGuard.defer();
    try {
      Camp__c camp = ShoreshTestData.camp('Camp Large');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      Database.update(
        new Season__c(Id = season.Id, NumberedDays__c = true),
        AccessLevel.SYSTEM_MODE
      );
      List<Week__c> weeks = ShoreshTestData.weeks(season.Id, 2);
      Program__c program = ShoreshTestData.program(season.Id, 'Main');
      Database.update(
        new Program__c(Id = program.Id, Friday__c = true),
        AccessLevel.SYSTEM_MODE
      );
      List<TimeBlock__c> blocks = new List<TimeBlock__c>();
      for (Integer b = 0; b < LARGE_BLOCKS; b++) {
        blocks.add(
          new TimeBlock__c(
            Program__c = program.Id,
            Name = 'Period ' + (b + 1),
            StartTime__c = Time.newInstance(8 + b, 0, 0, 0),
            EndTime__c = Time.newInstance(8 + b, 45, 0, 0),
            PartOfDay__c = 8 + b < 12 ? 'Morning' : 'Afternoon',
            SortOrder__c = b + 1
          )
        );
      }
      Database.insert(blocks, AccessLevel.SYSTEM_MODE);
      List<Division__c> divisions = new List<Division__c>();
      for (Integer d = 1; d <= 4; d++) {
        divisions.add(
          new Division__c(
            Program__c = program.Id,
            Name = 'Division ' + d,
            SortOrder__c = d
          )
        );
      }
      Database.insert(divisions, AccessLevel.SYSTEM_MODE);
      List<Group__c> groups = new List<Group__c>();
      for (Integer g = 0; g < LARGE_GROUPS; g++) {
        groups.add(
          new Group__c(
            Division__c = divisions[g / (LARGE_GROUPS / 4)].Id,
            Name = 'Bunk ' + (g + 1),
            Availability__c = 'AllDay',
            SortOrder__c = g
          )
        );
      }
      Database.insert(groups, AccessLevel.SYSTEM_MODE);
      Map<String, Id> ids = new Map<String, Id>{
        'Camp' => camp.Id,
        'Season' => season.Id,
        'Main' => program.Id,
        'Week 1' => weeks[0].Id,
        'Week 2' => weeks[1].Id
      };
      largeActivities(ids);
      Database.insert(
        new FixedActivity__c(
          Program__c = program.Id,
          Name = 'Flagpole',
          TimeBlock__c = blocks[0].Id,
          Length__c = 1
        ),
        AccessLevel.SYSTEM_MODE
      );
      SetTimeGuard.checkPending();
      GeneratedTestData.ids = ids;
      return ids;
    } finally {
      SetTimeGuard.resume();
    }
  }

  /**
   * The activity a large week has in a cell: two groups to an activity in each time block (each
   * place fits two), and each group's activities move on day by day.
   */
  public static String activityAt(Integer g, Integer b, Integer d) {
    return 'Activity ' + (Math.mod(g + b + 9 * d, LARGE_ACTIVITIES) + 1);
  }

  /** The large camp's activities, each at its own place that fits two groups. */
  private static void largeActivities(Map<String, Id> ids) {
    List<Location__c> places = new List<Location__c>();
    for (Integer a = 1; a <= LARGE_ACTIVITIES; a++) {
      places.add(
        new Location__c(
          Season__c = ids.get('Season'),
          Name = 'Place ' + a,
          GroupsThatFit__c = 2
        )
      );
    }
    Database.insert(places, AccessLevel.SYSTEM_MODE);
    List<Activity__c> activities = new List<Activity__c>();
    for (Integer a = 0; a < LARGE_ACTIVITIES; a++) {
      Activity__c activity = ShoreshTestData.activity(
        ids.get('Season'),
        'Activity ' + (a + 1),
        places[a].Id
      );
      activity.GroupsAtOnce__c = 2;
      activity.TimesPerWeekMax__c = 3;
      activities.add(activity);
    }
    Database.insert(activities, AccessLevel.SYSTEM_MODE);
    for (Activity__c activity : activities) {
      ids.put(activity.Name, activity.Id);
    }
  }
}
