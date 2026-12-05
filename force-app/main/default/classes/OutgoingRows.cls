/**
 * What every outgoing capability shares (OutgoingDoors and the four capabilities): the season
 * and week asked for, found by the names the camp uses, and rows as a CSV file.
 */
public with sharing class OutgoingRows {
  /**
   * The one season of this name the user can see (as an incoming batch finds it). No name: the
   * season Shoresh's screens open on (seasonToOpen). A name that isn't there is refused with the
   * names that are, so no one has to guess (API-1.25).
   */
  public static Season__c seasonCalled(String name) {
    used = String.isBlank(name) ? seasonToOpen() : seasonNamed(name);
    return used;
  }

  /**
   * The season this request found (null before one is found), so its answer can say which
   * season it used (API-1.108).
   */
  public static Season__c used { get; private set; }

  /** A season just made is the one this request used, so its answer says so (API-1.108). */
  public static void usedIs(Season__c season) {
    used = season;
  }

  /** An AI answer: its message, and which season it used, named or not (API-1.108). */
  public static Map<String, String> answered(String message) {
    Map<String, String> result = new Map<String, String>{
      'message' => message
    };
    Season__c season = used ?? SeasonAsked.found();
    if (season != null) {
      result.put('season', season.Name);
    }
    return result;
  }

  /**
   * The season of that name the user can see, as every name is found, its camp's own
   * (SeasonsNamed.found, API-1.175); refused naming the seasons when none is, asked naming each
   * when two are.
   */
  private static Season__c seasonNamed(String name) {
    String given = name.normalizeSpace();
    List<Season__c> found = SeasonsNamed.found(given);
    if (found.size() == 1) {
      return found[0];
    }
    throw new SchedulingException(
      found.isEmpty()
        ? 'There is no season called "' +
          given.left(80) +
          '" that ' +
          whoSees() +
          ' can see. ' +
          seasonsSaid()
        : SeasonsNamed.sameSaid(found, given)
    );
  }

  /**
   * The seasons the user can see, as the screens list them: camp by name, newest first. Which
   * seasons is the user's own sharing; their camp and dates are read for ordering and naming only,
   * in system mode on purpose, since a key may be given the season's name and nothing else.
   */
  public static List<Season__c> seasonsSeen() {
    Map<Id, Season__c> seen = new Map<Id, Season__c>(
      [SELECT Id FROM Season__c WITH USER_MODE ORDER BY Name, Id LIMIT 200]
    );
    Set<Id> ids = seen.keySet();
    return [
      SELECT
        Id,
        Name,
        Camp__c,
        Camp__r.Name,
        StartDate__c,
        EndDate__c,
        ShrinkShortWeek__c,
        Archived__c
      FROM Season__c
      WHERE Id IN :ids
      WITH SYSTEM_MODE
      ORDER BY Camp__r.Name, StartDate__c DESC NULLS LAST, Name
    ];
  }

  /**
   * Which camp each of these seasons (already found in user mode) is in, to tell same-named
   * seasons apart (SeasonsNamed). In system mode on purpose: a key need not read a season's camp;
   * only the Ids come back, and a camp's name is said only where the user can read it.
   */
  public static Map<Id, Id> campsOf(Set<Id> seasonIds) {
    Map<Id, Id> result = new Map<Id, Id>();
    for (Season__c season : [
      SELECT Id, Camp__c
      FROM Season__c
      WHERE Id IN :seasonIds
      WITH SYSTEM_MODE
    ]) {
      result.put(season.Id, season.Camp__c);
    }
    return result;
  }

  /** The season Shoresh's screens open on, or refused (SeasonToOpen, API-1.24). */
  public static Season__c seasonToOpen() {
    return SeasonToOpen.find();
  }

  /**
   * Who is told what they can see: "you" to a person's AI, "this connection" to a key or Flow on
   * an outgoing door (API-1.105).
   */
  public static String whoSees() {
    return AgentRefusal.say('this connection', 'you');
  }

  /** "Seasons you can see: Summer 2026, Summer 2025." (to a key or Flow: "this connection") */
  public static String seasonsSaid() {
    List<Season__c> seen = seasonsSeen();
    Set<Id> camps = new Set<Id>();
    for (Season__c season : seen) {
      camps.add(season.Camp__c);
    }
    List<String> names = new List<String>();
    for (Season__c season : seen) {
      // WEEK-1.11: an archived season is still named, said as archived.
      names.add(
        season.Name +
          (camps.size() > 1 ? ' (' + season.Camp__r.Name + ')' : '') +
          (season.Archived__c ? ' (archived)' : '')
      );
    }
    return names.isEmpty()
      ? 'Shoresh has no season ' + whoSees() + ' can see yet.'
      : 'Seasons ' + whoSees() + ' can see: ' + String.join(names, ', ') + '.';
  }

  /**
   * The season's week of that name, as every name is found (FoundByName), or refused with the
   * season's weeks (API-1.25) in the camp's Week words (CORE-1.0), read only when refusing.
   */
  public static Week__c weekIn(Season__c season, String week) {
    requireWeek(week);
    List<Week__c> weeks = [
      SELECT Id, Name
      FROM Week__c
      WHERE Season__c = :season.Id
      WITH USER_MODE
      ORDER BY StartDate__c, SortOrder__c, Id
    ];
    List<String> names = new List<String>();
    for (Week__c each : weeks) {
      names.add(each.Name);
    }
    List<Integer> found = FoundByName.called(names, week.normalizeSpace());
    if (found.size() == 1) {
      return weeks[found[0]];
    }
    CampLabels words = IncomingSeason.labelsOf(season.Id);
    String weekWords = words.pluralInSentence('Week');
    if (found.size() > 1) {
      // As every name is found (FoundByName): two that read the same are asked about.
      FoundByName.at(names, week.normalizeSpace(), weekWords);
    }
    throw new SchedulingException(
      'There is no ' +
        words.singularInSentence('Week') +
        ' called "' +
        week.normalizeSpace().left(80) +
        '" in ' +
        season.Name +
        '. ' +
        (names.isEmpty()
          ? 'It has no ' + weekWords + ' yet.'
          : 'Its ' + weekWords + ': ' + String.join(names, ', ') + '.')
    );
  }

  /** The rows as a CSV file: a header of the plain field names, then one line per record. */
  public static String csvOf(
    List<String> fields,
    List<Map<String, Object>> rows
  ) {
    List<String> lines = new List<String>{ String.join(fields, ',') };
    for (Map<String, Object> row : rows) {
      List<String> cells = new List<String>();
      for (String field : fields) {
        Object value = row.get(field);
        String text = value == null ? '' : String.valueOf(value);
        // A cell a spreadsheet would run as a formula is kept as text, by the screens' own rule
        // (c/shoreshLists cells.js FORMULA_START; API-6.8).
        if (text.length() > 0 && '=+-@\t\r\n'.contains(text.left(1))) {
          text = '\'' + text;
        }
        cells.add(
          text.containsAny(',"\n\r')
            ? '"' + text.replace('"', '""') + '"'
            : text
        );
      }
      lines.add(String.join(cells, ','));
    }
    return String.join(lines, '\n') + '\n';
  }

  /** The week as the camp names it, spacing and capitals aside (as incoming batches match). */
  public static Boolean sameWeek(String a, String b) {
    return IncomingBatch.fold(a) == IncomingBatch.fold(b);
  }

  /** Every capability needs a week except offerings; asked for in plain words. */
  public static void requireWeek(String week) {
    if (String.isBlank(week)) {
      throw new SchedulingException('Say which week (week).');
    }
  }
}
