/**
 * What a person's AI names when it makes or changes a linked choice (docs/protocol/api.md API-1.131
 * to API-1.134), as the records the linked choices editor's gestures send: the set, the offering,
 * the linked choice, and the periods and divisions the editor offers. The editor only offers a
 * period where the set sits and a division there, so anything else is refused here. Read in user
 * mode: the person's own access.
 */
public with sharing class AgentLinkedChoiceRefs {
  private static final String NOTHING = ' Nothing was changed.';
  private static final Map<String, String> APPLIES_TO = new Map<String, String>{
    'all' => 'All',
    'only these' => 'OnlyThese',
    'onlythese' => 'OnlyThese',
    'all except' => 'AllExcept',
    'allexcept' => 'AllExcept'
  };

  public Season__c season;
  public ElectiveSet__c electiveSet;
  public CampLabels labels;
  private LinkedChoicePlaces.Places placesRead;
  private String word;

  /** The season and the set asked for (season, elective_set). */
  public AgentLinkedChoiceRefs(Map<String, Object> body) {
    season = OutgoingRows.seasonCalled(AgentFields.text(body, 'season'));
    DayWords.use(season.Id);
    labels = CampLabels.forCamp(
      [SELECT Camp__c FROM Season__c WHERE Id = :season.Id WITH USER_MODE]
      .Camp__c
    );
    word = labels.singularInSentence('LinkedChoice');
    electiveSet = setOf(AgentFields.text(body, 'elective_set'));
  }

  /** Where the set sits: read once, and only when asked, since it reads the season's schedules. */
  public LinkedChoicePlaces.Places places() {
    placesRead = placesRead ?? LinkedChoicePlaces.of(electiveSet.Id);
    return placesRead;
  }

  /** Where the set sits, if something has read it already; null otherwise. */
  public LinkedChoicePlaces.Places placesIfRead() {
    return placesRead;
  }

  /** The camp's word for a linked choice, in a sentence. */
  public String word() {
    return word;
  }

  private ElectiveSet__c setOf(String asked) {
    List<ElectiveSet__c> sets = [
      SELECT Id, Name
      FROM ElectiveSet__c
      WHERE Season__c = :season.Id
      WITH USER_MODE
      ORDER BY Name, Id
    ];
    String what = labels.singularInSentence('ElectiveSet');
    if (sets.isEmpty()) {
      throw new ShoreshException(
        season.Name + ' has no ' + what + '.' + NOTHING
      );
    }
    if (String.isBlank(asked) && sets.size() == 1) {
      return sets[0];
    }
    // As every name is found (FoundByName): two that read the same are asked about, never the first.
    ElectiveSet__c named = (ElectiveSet__c) FoundByName.oneOrNone(
      sets,
      asked,
      labels.pluralInSentence('ElectiveSet')
    );
    if (named != null) {
      return named;
    }
    List<String> names = new List<String>();
    for (ElectiveSet__c each : sets) {
      names.add(each.Name);
    }
    throw new ShoreshException(
      (String.isBlank(asked)
          ? 'Say which ' + what + ' (elective_set).'
          : 'No ' + what + ' called "' + asked.left(80) + '".') +
        ' There are: ' +
        String.join(names, ', ') +
        '.'
    );
  }

  /** The set's offering of this activity. */
  public Offering__c offeringOf(String activity) {
    List<Offering__c> offerings = [
      SELECT Id, NoSeatLimit__c, Activity__r.Name
      FROM Offering__c
      WHERE ElectiveSet__c = :electiveSet.Id
      WITH USER_MODE
      ORDER BY Activity__r.Name, Id
    ];
    List<String> names = new List<String>();
    for (Offering__c each : offerings) {
      names.add(each.Activity__r.Name);
    }
    // As every name is found (FoundByName): two that read the same are asked about, never the first.
    Integer at = FoundByName.at(
      names,
      activity,
      labels.pluralInSentence('Activity')
    );
    if (at >= 0) {
      return offerings[at];
    }
    throw new ShoreshException(
      (String.isBlank(activity)
          ? 'Say which ' +
            labels.singularInSentence('Activity') +
            ' (activity).'
          : electiveSet.Name + ' doesn\'t offer "' + activity.left(80) + '".') +
        ' It offers: ' +
        String.join(names, ', ') +
        '.'
    );
  }

  /** The one linked choice of the set with this name (name), and of this activity if said. */
  public LinkedChoice__c choiceOf(Map<String, Object> body) {
    String name = AgentFields.text(body, 'name');
    String activity = AgentFields.text(body, 'activity');
    List<LinkedChoice__c> rows = [
      SELECT
        Id,
        Name,
        AppliesTo__c,
        Offering__r.Activity__r.Name,
        (SELECT Weekday__c, TimeBlock__c FROM Times__r),
        (SELECT Division__c FROM Coverages__r)
      FROM LinkedChoice__c
      WHERE ElectiveSet__c = :electiveSet.Id
      WITH USER_MODE
      ORDER BY SortOrder__c NULLS LAST, Name, Id
    ];
    List<String> names = new List<String>();
    for (LinkedChoice__c each : rows) {
      names.add(each.Name);
    }
    List<LinkedChoice__c> found = new List<LinkedChoice__c>();
    // Those of this name under another activity than the one asked for.
    List<LinkedChoice__c> others = new List<LinkedChoice__c>();
    // As every name is found (FoundByName): spelled exactly so wins over a look-alike.
    for (Integer i : FoundByName.called(names, name)) {
      LinkedChoice__c each = rows[i];
      Boolean ofIt =
        String.isBlank(activity) ||
        FoundByName.fold(each.Offering__r.Activity__r.Name) ==
        FoundByName.fold(activity);
      (ofIt ? found : others).add(each);
    }
    if (found.size() == 1) {
      return found[0];
    }
    if (found.isEmpty()) {
      throw new ShoreshException(
        others.isEmpty()
          ? noSuch(name, names) // There, but under another activity: '"Drama" is linked to Drama, not "Archery".'
          : '"' +
            others[0].Name +
            '" is linked to ' +
            others[0].Offering__r.Activity__r.Name +
            ', not "' +
            activity.left(80) +
            '".' +
            NOTHING
      );
    }
    throw new ShoreshException(twoCalled(found, activity));
  }

  private String noSuch(String name, List<String> names) {
    String start = String.isBlank(name)
      ? 'Say which ' + word + ' (name).'
      : electiveSet.Name +
        ' has no ' +
        word +
        ' called "' +
        name.left(80) +
        '".';
    return names.isEmpty()
      ? start
      : start + ' It has: ' + String.join(names, ', ') + '.';
  }

  private String twoCalled(List<LinkedChoice__c> found, String activity) {
    String start =
      found.size() +
      ' of ' +
      electiveSet.Name +
      '\'s ' +
      labels.pluralInSentence('LinkedChoice') +
      ' are called "' +
      found[0].Name +
      '"';
    return String.isBlank(activity)
      ? start +
        ', so Shoresh can\'t tell which you mean (activity says whose).' +
        NOTHING
      : start +
        ', of the same ' +
        labels.singularInSentence('Activity') +
        ', so Shoresh can\'t tell which you mean.' +
        NOTHING;
  }

  /** "OnlyThese" from "Only these", or null when it isn't said. */
  public static String appliesToOf(Map<String, Object> body) {
    String asked = AgentFields.text(body, 'applies_to');
    if (String.isBlank(asked)) {
      return null;
    }
    String value = APPLIES_TO.get(asked.toLowerCase());
    if (value == null) {
      throw new ShoreshException(
        'It applies to All, Only these or All except (applies_to).'
      );
    }
    return value;
  }

  /** A name is at most what the editor's field takes. */
  public static void refuseLongName(String name) {
    if (name != null && name.length() > 80) {
      throw new ShoreshException(
        '"' + name.left(80) + '…" is longer than 80 characters.' + NOTHING
      );
    }
  }
}
