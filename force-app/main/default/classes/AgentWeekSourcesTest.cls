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
      Schedule__c.SObjectType.getDescribe().getKeyPrefix() +
      String.valueOf(made).leftPad(12, '0')
    );
  }

  private static ManualBuildViews.WeekSource source(
    String weekName,
    String name,
    Boolean isVersion,
    Boolean isPublished
  ) {
    ManualBuildViews.WeekSource result = new ManualBuildViews.WeekSource();
    result.id = scheduleId();
    result.weekName = weekName;
    result.name = name;
    result.isVersion = isVersion;
    result.isPublished = isPublished;
    return result;
  }

  private static List<ManualBuildViews.WeekSource> weekOne() {
    return new List<ManualBuildViews.WeekSource>{
      source('Week 1', 'Generated Schedule', false, false),
      source('Week 1', 'Published Jun 22, 9:00 AM', false, true),
      source('Week 1', 'Before the trip', true, false)
    };
  }

  // API-1.180: the published schedule by the camp's word, a version by its name.
  @IsTest
  static void oneIsFoundByItsWeekAndName() {
    List<ManualBuildViews.WeekSource> sources = weekOne();
    CampLabels labels = CampLabels.modelTermsOnly();
    Assert.areEqual(
      sources[1].id,
      AgentWeekSources.find(
          sources,
          'Week 1',
          'Published schedule',
          labels,
          'copy'
        )
        .id
    );
    Assert.areEqual(
      sources[2].id,
      AgentWeekSources.find(
          sources,
          'week 1',
          'before the trip',
          labels,
          'copy'
        )
        .id
    );
    Assert.areEqual(
      'Week 1 · Before the trip (version)',
      AgentWeekSources.labelOf(sources[2], labels)
    );
  }

  // API-1.180: a week with several and no name is asked about, naming each, never guessed.
  @IsTest
  static void severalAreRefusedAskingWhich() {
    try {
      AgentWeekSources.find(
        weekOne(),
        'Week 1',
        null,
        CampLabels.modelTermsOnly(),
        'copy'
      );
      Assert.fail('Expected a refusal');
    } catch (ShoreshException e) {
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
      AgentWeekSources.find(
        new List<ManualBuildViews.WeekSource>(),
        'Week 1',
        null,
        CampLabels.modelTermsOnly(),
        'start from'
      );
      Assert.fail('Expected a refusal');
    } catch (ShoreshException e) {
      Assert.areEqual(
        'There is nothing called "Week 1" to start from. There is nothing to start from yet.',
        e.getMessage()
      );
    }
  }
}
