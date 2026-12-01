/**
 * The seasons a season's name finds, for an AI, the command line, a Flow or another system
 * (docs/protocol/api/connector.md API-1.175). A season's name is its camp's own (WEEK-1.8:
 * capitals and spaces at either end don't make it another), and one org may hold several camps,
 * each with its "Summer 2026":
 * - every season of that name, capitals aside, in every camp the user can see, uncapped: two
 *   are asked about, never one picked by its capitals or by another camp's;
 * - with none, the one that reads the same (FoundByName: spaces and punctuation aside);
 * - with none, "Summer 2026 (Camp Willow)", the way OutgoingRows.seasonsSaid lists them, names
 *   that camp's season, for a camp the user can read.
 * Seasons are read in user mode. Which camp a season is in is read through OutgoingRows.campsOf
 * (system mode: a key need not read camps); a camp's name is only ever said, or matched, when
 * the user can read that camp (user mode).
 */
public with sharing class SeasonsNamed {
  // "Summer 2026 (Camp Willow)": a season's name, then its camp's in brackets.
  private static final Pattern IN_CAMP = Pattern.compile(
    '^\\s*(.*\\S)\\s*\\(([^()]*)\\)\\s*$'
  );

  /** The seasons the name finds (one is the season; two or more are asked about, sameSaid). */
  public static List<Season__c> found(String name) {
    String given = name == null ? '' : name.normalizeSpace();
    List<Season__c> same = [
      SELECT Id, Name
      FROM Season__c
      WHERE Name = :given
      WITH USER_MODE
      ORDER BY Name, Id
    ];
    if (!same.isEmpty() || String.isBlank(given)) {
      return same;
    }
    List<Season__c> all = [
      SELECT Id, Name
      FROM Season__c
      WITH USER_MODE
      ORDER BY Name, Id
      LIMIT 2000
    ];
    List<Season__c> alike = (List<Season__c>) FoundByName.called(all, given);
    Matcher withCamp = IN_CAMP.matcher(given);
    return alike.isEmpty() && withCamp.matches()
      ? inCamp(all, withCamp.group(1), withCamp.group(2))
      : alike;
  }

  /** The seasons of the camp named (found as names are, among camps the user can read). */
  private static List<Season__c> inCamp(
    List<Season__c> all,
    String season,
    String camp
  ) {
    Map<Id, String> campNames = campNamesOf(all);
    List<Season__c> readable = new List<Season__c>();
    List<String> camps = new List<String>();
    for (Season__c each : all) {
      if (campNames.containsKey(each.Id)) {
        readable.add(each);
        camps.add(campNames.get(each.Id));
      }
    }
    Set<String> asked = FoldedNames.namesFound(camps, camp);
    List<Season__c> its = new List<Season__c>();
    for (Integer i = 0; i < readable.size(); i++) {
      if (asked.contains(camps[i])) {
        its.add(readable[i]);
      }
    }
    return (List<Season__c>) FoundByName.called(its, season);
  }

  /** Each season's camp's name, for the seasons whose camp the user can read. */
  private static Map<Id, String> campNamesOf(List<Season__c> seasons) {
    Map<Id, Id> campOf = OutgoingRows.campsOf(
      new Map<Id, Season__c>(seasons).keySet()
    );
    Map<Id, String> readable = new Map<Id, String>();
    try {
      Set<Id> campIds = new Set<Id>(campOf.values());
      for (Camp__c camp : [
        SELECT Id, Name
        FROM Camp__c
        WHERE Id IN :campIds
        WITH USER_MODE
      ]) {
        readable.put(camp.Id, camp.Name);
      }
    } catch (Exception e) {
      // A connection that can't read camps (no access to them): no camp is named.
      return new Map<Id, String>();
    }
    Map<Id, String> result = new Map<Id, String>();
    for (Id seasonId : campOf.keySet()) {
      if (readable.containsKey(campOf.get(seasonId))) {
        result.put(seasonId, readable.get(campOf.get(seasonId)));
      }
    }
    return result;
  }

  /**
   * The question two or more seasons found for one name ask: in one camp, each named in the
   * camp's own word; in several camps the user can read, each with its camp, to be said as
   * written; otherwise only how many camps, never a camp the user can't read, with the way forward
   * (asked: the name as sent).
   */
  public static String sameSaid(List<Season__c> found, String asked) {
    Set<Id> camps = new Set<Id>(
      OutgoingRows.campsOf(new Map<Id, Season__c>(found).keySet()).values()
    );
    Map<Id, String> campNames = camps.size() > 1
      ? campNamesOf(found)
      : new Map<Id, String>();
    List<String> names = new List<String>();
    for (Season__c season : found) {
      names.add(
        season.Name +
        (campNames.isEmpty() ? '' : ' (' + campNames.get(season.Id) + ')')
      );
    }
    if (camps.size() > 1 && campNames.size() < found.size()) {
      return AgentRefusal.withFix(
        '"' +
          asked.left(80) +
          '" is the name of a season in ' +
          camps.size() +
          ' camps, so Shoresh can\'t tell which you mean.',
        'Rename one in Shoresh, or share only one with this connection, then send this again.'
      );
    }
    String seasons = camps.size() == 1
      ? IncomingSeason.labelsOf(found[0].Id).pluralInSentence('Season')
      : 'seasons';
    return FoundByName.sameNameSaid(names, seasons)
        .removeEnd(' Nothing was changed.') + ' Say which, as written here.';
  }
}
