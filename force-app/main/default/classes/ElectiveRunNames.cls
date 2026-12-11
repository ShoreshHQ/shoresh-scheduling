/**
 * An elective run's campers, times and electives, found by the names an AI says them by (as
 * read_elective_seats_now says them), never guessed: an AI's move or lock of one seat finds them in
 * the run it changes (ElectiveRunSeats.names), so the run is read once. Refused in the camp's words
 * (CORE-1.0).
 */
public with sharing class ElectiveRunNames {
  private final List<Preference__c> preferences;
  private final List<ElectivePeriod> times;
  private final List<Offering__c> offerings;
  private final CampLabels words;

  public ElectiveRunNames(ElectiveRunState state) {
    this(state.shown.periods, state.labels());
    preferences.addAll(state.preferences);
    offerings.addAll(state.offerings);
  }

  /** Only these times, in these words (a test's). */
  @TestVisible
  private ElectiveRunNames(List<ElectivePeriod> times, CampLabels words) {
    this.times = times;
    this.words = words;
    preferences = new List<Preference__c>();
    offerings = new List<Offering__c>();
  }

  /**
   * The camper by name or number, as read_elective_seats_now says them; never guessed. Refused in
   * the camp's words (CORE-1.0).
   */
  public ElectiveSeats.CamperInfo camper(String asked) {
    List<String> names = new List<String>();
    for (Preference__c pref : preferences) {
      names.add(pref.Camper__r.Name);
    }
    // By name as every name is found (FoundByName), or by number.
    Set<Integer> named = new Set<Integer>(FoundByName.called(names, asked));
    List<Preference__c> found = new List<Preference__c>();
    for (Integer i = 0; i < preferences.size(); i++) {
      Preference__c pref = preferences[i];
      if (named.contains(i) || numbered(pref, asked)) {
        found.add(pref);
      }
    }
    if (found.size() == 1) {
      return ElectiveSeats.camperInfo(found[0]);
    }
    throw new SchedulingException(
      found.isEmpty()
        ? 'There is no ' +
          words.singularInSentence('Camper') +
          ' called "' +
          asked.left(80) +
          '" in these ' +
          words.pluralInSentence('Seats') +
          '. Read them with read_elective_seats_now.'
        : 'Two ' +
          words.pluralInSentence('Camper') +
          ' are called "' +
          asked.left(80) +
          '". Say which by number, like #12.'
    );
  }

  /** Whether the camper is the one asked by number ("#12" or "12"). */
  private static Boolean numbered(Preference__c pref, String asked) {
    String camperNumber = pref.Camper__r.CamperNumber__c;
    return String.isNotBlank(camperNumber) &&
      FoundByName.fold('#' + camperNumber) ==
      FoundByName.fold(asked.startsWith('#') ? asked : '#' + asked);
  }

  /**
   * The run's time on that day (Monday, or 2026-06-29) at that time block's name, as the screen
   * shows its times; refused in the camp's Elective word (CORE-1.0).
   */
  public ElectivePeriod time(String day, String block) {
    List<String> said = new List<String>();
    List<ElectivePeriod> onDay = new List<ElectivePeriod>();
    List<String> blocks = new List<String>();
    for (ElectivePeriod each : times) {
      String weekday = WeekCalendar.weekdayName(each.day);
      if (
        FoundByName.fold(weekday) == FoundByName.fold(day) ||
        FoundByName.fold(DayWords.say(each.day)) == FoundByName.fold(day) ||
        String.valueOf(each.day) == day
      ) {
        onDay.add(each);
        blocks.add(each.blockName);
      }
      said.add(each.words());
    }
    // The time block as every name is found (FoundByName): two that read the same are asked.
    Integer at = FoundByName.at(blocks, block, 'times');
    if (at >= 0) {
      return onDay[at];
    }
    throw new SchedulingException(
      'There is no ' +
        words.singularInSentence('Elective') +
        ' time on ' +
        day.left(40) +
        ' at ' +
        block.left(40) +
        '. ' +
        AgentWeeks.namesSaid('times', said)
    );
  }

  /** The set's offering of that activity's name; refused in the camp's words. */
  public ElectiveSeats.OfferingInfo elective(String asked) {
    List<String> names = new List<String>();
    for (Offering__c each : offerings) {
      names.add(each.Activity__r.Name);
    }
    Integer at = FoundByName.at(
      names,
      asked,
      words.pluralInSentence('Elective')
    );
    if (at < 0) {
      throw new SchedulingException(
        'There is no ' +
          words.singularInSentence('Elective') +
          ' called "' +
          asked.left(80) +
          '" in these ' +
          words.pluralInSentence('Seats') +
          '. ' +
          AgentWeeks.namesSaid(words.pluralInSentence('Elective'), names)
      );
    }
    return ElectiveSeats.offeringInfo(offerings[at]);
  }
}
