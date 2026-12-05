/**
 * Another week's schedule named by an AI as a screen's list names it (ScheduleSourceList):
 * the week (from_week, or week), then Manual Build or Generated Schedule, the published schedule
 * or a version's name (from; left out when the week has only one). start_manual_week starts from
 * one (API-1.46) and apply_to_other_weeks copies one (API-1.180). Never guessed: a name that
 * finds none, or several, is refused naming the ones there are.
 */
public with sharing class AgentWeekSources {
  private CampLabels labels;
  // What is done with the source, in a refusal ("start from", "copy").
  private String verb;
  private List<String> offered = new List<String>();

  public AgentWeekSources(CampLabels labels, String verb) {
    this.labels = labels;
    this.verb = verb;
  }

  /** The one source the list offers under that week and name. */
  public ManualBuildViews.WeekSource find(
    List<ManualBuildViews.WeekSource> sources,
    String fromWeek,
    String fromName
  ) {
    offered.clear();
    List<String> weeks = new List<String>();
    for (ManualBuildViews.WeekSource source : sources) {
      offered.add(labelOf(source, labels));
      weeks.add(source.weekName);
    }
    // The week, then the source in it, each as every name is found (FoundByName).
    List<ManualBuildViews.WeekSource> inWeek = new List<ManualBuildViews.WeekSource>();
    List<String> names = new List<String>();
    for (Integer i : FoundByName.called(weeks, fromWeek)) {
      inWeek.add(sources[i]);
      names.add(nameOf(sources[i], labels));
    }
    List<ManualBuildViews.WeekSource> found = inWeek;
    if (String.isNotBlank(fromName)) {
      found = new List<ManualBuildViews.WeekSource>();
      for (Integer i : FoundByName.called(names, fromName)) {
        found.add(inWeek[i]);
      }
    }
    if (found.size() == 1) {
      return found[0];
    }
    throw new SchedulingException(refusal(found.size(), fromWeek, fromName));
  }

  /** The source's name as the list says it: the published schedule in the camp's word. */
  private static String nameOf(
    ManualBuildViews.WeekSource source,
    CampLabels labels
  ) {
    return source.isPublished == true
      ? labels.singular('PublishedSchedule')
      : source.name;
  }

  /** "Week 2 · Manual Build", "Week 1 · Published schedule", "Week 1 · Before the trip (version)". */
  public static String labelOf(
    ManualBuildViews.WeekSource source,
    CampLabels labels
  ) {
    Boolean version = source.isVersion == true && source.isPublished != true;
    return source.weekName +
      ' · ' +
      nameOf(source, labels) +
      (version ? ' (' + labels.singularInSentence('Version') + ')' : '');
  }

  /** Why no one source was found, naming what there is. */
  private String refusal(Integer found, String fromWeek, String fromName) {
    String said = offered.isEmpty()
      ? 'There is nothing to ' + verb + ' yet.'
      : 'What it can ' + verb + ': ' + String.join(offered, '; ') + '.';
    if (found > 1) {
      return 'Say which of ' +
        fromWeek.left(40) +
        '\'s schedules to ' +
        verb +
        ' (from). ' +
        said;
    }
    return 'There is nothing called "' +
      (fromWeek + (String.isBlank(fromName) ? '' : ' · ' + fromName))
        .left(120) +
      '" to ' +
      verb +
      '. ' +
      said;
  }
}
