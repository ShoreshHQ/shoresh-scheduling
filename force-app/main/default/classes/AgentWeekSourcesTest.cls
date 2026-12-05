/**
 * Another week's schedule named by an AI as the screen's list names it (AgentWeekSources, API-1.46
 * and API-1.180): one found by its week and name, several refused asking which, none refused
 * naming what there is. Made-up sources only; nothing is saved.
 */
@IsTest
private class AgentWeekSourcesTest {
  private static Integer made = 0;

  private static Id scheduleId() {
    made++;
    return Id.valueOf(
      Schedule__c.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED)
        .getKeyPrefix() + String.valueOf(made).leftPad(12, '0')
    );
  }

  /** kind: 'draft', 'published' or 'version'. */
  private static ManualBuildViews.WeekSource source(String name, String kind) {
    ManualBuildViews.WeekSource result = new ManualBuildViews.WeekSource();
    result.id = scheduleId();
    result.weekName = 'Week 1';
    result.name = name;
    result.isVersion = kind == 'version';
    result.isPublished = kind == 'published';
    return result;
  }

  private static List<ManualBuildViews.WeekSource> weekOne() {
    return new List<ManualBuildViews.WeekSource>{
      source('Generated Schedule', 'draft'),
      source('Published Jun 22, 9:00 AM', 'published'),
      source('Before the trip', 'version')
    };
  }

  private static AgentWeekSources finder(String verb) {
    return new AgentWeekSources(CampLabels.modelTermsOnly(), verb);
  }

  // API-1.180: the published schedule by the camp's word, a version by its name.
  @IsTest
  static void oneIsFoundByItsWeekAndName() {
    List<ManualBuildViews.WeekSource> sources = weekOne();
    Assert.areEqual(
      sources[1].id,
      finder('copy').find(sources, 'Week 1', 'Published schedule').id
    );
    Assert.areEqual(
      sources[2].id,
      finder('copy').find(sources, 'week 1', 'before the trip').id
    );
    Assert.areEqual(
      'Week 1 · Before the trip (version)',
      AgentWeekSources.labelOf(sources[2], CampLabels.modelTermsOnly())
    );
  }

  // API-1.180: a week with several and no name is asked about, naming each, never guessed.
  @IsTest
  static void severalAreRefusedAskingWhich() {
    try {
      finder('copy').find(weekOne(), 'Week 1', null);
      Assert.fail('Expected a refusal');
    } catch (SchedulingException e) {
      Assert.areEqual(
        'Say which of Week 1\'s schedules to copy (from). What it can copy: Week 1 · Generated Schedule; Week 1 · Published schedule; Week 1 · Before the trip (version).',
        e.getMessage()
      );
    }
  }

  // API-1.46: with nothing to start from, it says so.
  @IsTest
  static void noneAtAllSaysThereIsNothing() {
    try {
      finder('start from')
        .find(new List<ManualBuildViews.WeekSource>(), 'Week 1', null);
      Assert.fail('Expected a refusal');
    } catch (SchedulingException e) {
      Assert.areEqual(
        'There is nothing called "Week 1" to start from. There is nothing to start from yet.',
        e.getMessage()
      );
    }
  }
}
