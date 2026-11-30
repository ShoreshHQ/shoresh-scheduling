/**
 * One name per season in a camp (word walk W6: two seasons both called "WW-A (made up)" were
 * accepted, and the Season picker showed two rows that read the same). A new season, a rename
 * and a copy are refused, in the camp's word, when another season of the camp has the name;
 * capitals and spaces at either end don't make a name another one. Runs in user mode.
 */
public with sharing class SeasonNames {
  // "Summer 2026 (Camp Achva)": a season's name, then its camp's in brackets.
  private static final Pattern IN_CAMP = Pattern.compile(
    '^\\s*(.*\\S)\\s*\\(([^()]*)\\)\\s*$'
  );

  /**
   * The seasons among the records a screen saves, each refused if its name is taken: by another
   * season of its camp, or by another season named in the same save. One query, however many.
   */
  public static void refuseTaken(List<SObject> records) {
    List<Season__c> named = namedSeasons(records);
    if (named.isEmpty()) {
      return;
    }
    // A season this save renames keeps its camp, and its name now is not taken.
    Map<Id, Id> campBySaved = new Map<Id, Id>();
    Set<String> taken = takenBesides(named, campBySaved);
    for (Season__c season : named) {
      Id campId = season.Camp__c != null
        ? season.Camp__c
        : campBySaved.get(season.Id);
      if (campId != null && !taken.add(keyOf(campId, season.Name))) {
        refuse(season.Name.trim(), campId);
      }
    }
  }

  /**
   * The names other seasons have (keyOf), in one query; campBySaved gets the camp of each season
   * the save names that is already saved.
   */
  private static Set<String> takenBesides(
    List<Season__c> named,
    Map<Id, Id> campBySaved
  ) {
    Set<String> names = new Set<String>();
    Set<Id> ids = new Set<Id>();
    for (Season__c season : named) {
      names.add(season.Name.trim());
      if (season.Id != null) {
        ids.add(season.Id);
      }
    }
    Set<String> taken = new Set<String>();
    for (Season__c row : [
      SELECT Id, Name, Camp__c
      FROM Season__c
      WHERE Name IN :names OR Id IN :ids
      WITH USER_MODE
    ]) {
      if (ids.contains(row.Id)) {
        campBySaved.put(row.Id, row.Camp__c);
      } else {
        taken.add(keyOf(row.Camp__c, row.Name));
      }
    }
    return taken;
  }

  /** The name refused when another season of the camp (not itself) has it. */
  public static void refuseTaken(String name, Id campId, Id itself) {
    if (String.isBlank(name) || campId == null) {
      return;
    }
    String trimmed = name.trim();
    List<Season__c> same = [
      SELECT Id
      FROM Season__c
      WHERE Camp__c = :campId AND Name = :trimmed AND Id != :itself
      WITH USER_MODE
      LIMIT 1
    ];
    if (!same.isEmpty()) {
      refuse(trimmed, campId);
    }
  }

  /**
   * The seasons a name finds among the seasons the user can see, as every name is found
   * (FoundByName): spelled exactly so, else reading the same. A season's name is its camp's own
   * (WEEK-1.8), so one camp's season never stands in for another's: a name two camps' seasons
   * have finds both (asked, sameSaid), and "Summer 2026 (Camp Achva)", the way
   * OutgoingRows.seasonsSaid lists them, finds that camp's (API-1.175). One query when the name
   * finds one season, as most do; the seasons with their camps (OutgoingRows.seasonsSeen) only
   * otherwise.
   */
  public static List<Season__c> found(String name) {
    List<Season__c> found = (List<Season__c>) FoundByName.called(
      [SELECT Id, Name FROM Season__c WITH USER_MODE LIMIT 200],
      name
    );
    if (found.size() == 1) {
      return found;
    }
    List<Season__c> seen = OutgoingRows.seasonsSeen();
    found = (List<Season__c>) FoundByName.called(seen, name);
    Matcher withCamp = IN_CAMP.matcher(name == null ? '' : name);
    return found.isEmpty() && withCamp.matches()
      ? inCamp(seen, withCamp.group(1), withCamp.group(2))
      : found;
  }

  /** The seasons of the camp named (found as names are) that the season's name finds. */
  private static List<Season__c> inCamp(
    List<Season__c> seen,
    String season,
    String camp
  ) {
    List<String> camps = new List<String>();
    for (Season__c each : seen) {
      camps.add(each.Camp__r.Name);
    }
    Set<String> campsAsked = FoundByName.namesFound(camps, camp);
    List<Season__c> its = new List<Season__c>();
    for (Season__c each : seen) {
      if (campsAsked.contains(each.Camp__r.Name)) {
        its.add(each);
      }
    }
    return (List<Season__c>) FoundByName.called(its, season);
  }

  /**
   * The question two or more seasons found for one name ask, naming each, with its camp when they
   * are in different camps, so the answer can say it as written there.
   */
  public static String sameSaid(List<Season__c> found) {
    Set<Id> camps = new Set<Id>();
    for (Season__c season : found) {
      camps.add(season.Camp__c);
    }
    List<String> names = new List<String>();
    for (Season__c season : found) {
      names.add(
        season.Name + (camps.size() > 1 ? ' (' + season.Camp__r.Name + ')' : '')
      );
    }
    return FoundByName.sameNameSaid(names, 'seasons')
        .removeEnd(' Nothing was changed.') + ' Say which, as written here.';
  }

  /** The seasons a save names (a new one, or a rename), with a name that isn't blank. */
  private static List<Season__c> namedSeasons(List<SObject> records) {
    List<Season__c> result = new List<Season__c>();
    for (SObject record : records) {
      if (
        record instanceof Season__c &&
        record.getPopulatedFieldsAsMap().containsKey('Name') &&
        String.isNotBlank(((Season__c) record).Name)
      ) {
        result.add((Season__c) record);
      }
    }
    return result;
  }

  /** A camp and a name, as one: capitals and spaces at either end don't count. */
  private static String keyOf(Id campId, String name) {
    return String.valueOf(campId) + '|' + name.trim().toLowerCase();
  }

  private static void refuse(String trimmed, Id campId) {
    throw new ShoreshException(
      'There is already a ' +
        CampLabels.forCamp(campId).singularInSentence('Season') +
        ' called "' +
        trimmed.left(80) +
        '".'
    );
  }
}
