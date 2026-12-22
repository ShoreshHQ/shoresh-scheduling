/**
 * The names a season has set up, as the "What Shoresh has learned" screen reads them to tell
 * whether a name is the camp's (c/learned view.js speller isCamp, setupRecords): programs, time
 * blocks, set-time and recurring items, divisions (not the holding record of "no division",
 * DIV-1.1), groups, location types, locations, activities and weeks. Names are compared the way
 * the screen compares them (loose): ignoring capitals and spacing. A blank name is no name.
 * A name that is blank once loosened is left out: the screen reads a blank "camp name" as none
 * (kinds.js `if (camp)`), so a pair of blank names is not one with a camp name.
 * Read only when a question needs it (LearnedChoices).
 */
public with sharing class SetupNames {
  // JavaScript's \s and trim(): the Java \s set and the Unicode spaces JavaScript adds.
  private static final String SPACE = '[\\s\\x{00A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]';

  /** The season's names, each in its loose form (none: no names). */
  public static Set<String> loose(Id seasonId) {
    Set<String> names = new Set<String>();
    if (seasonId == null) {
      return names;
    }
    add(
      names,
      [SELECT Name FROM Program__c WHERE Season__c = :seasonId WITH USER_MODE]
    );
    add(
      names,
      [
        SELECT Name
        FROM TimeBlock__c
        WHERE Program__r.Season__c = :seasonId
        WITH USER_MODE
      ]
    );
    add(
      names,
      [
        SELECT Name
        FROM FixedActivity__c
        WHERE Program__r.Season__c = :seasonId
        WITH USER_MODE
      ]
    );
    add(
      names,
      [
        SELECT Name
        FROM RecurringActivity__c
        WHERE Program__r.Season__c = :seasonId
        WITH USER_MODE
      ]
    );
    add(
      names,
      [
        SELECT Name
        FROM Division__c
        WHERE Program__r.Season__c = :seasonId AND NoDivision__c = FALSE
        WITH USER_MODE
      ]
    );
    add(
      names,
      [
        SELECT Name
        FROM Group__c
        WHERE Division__r.Program__r.Season__c = :seasonId
        WITH USER_MODE
      ]
    );
    add(
      names,
      [
        SELECT Name
        FROM LocationType__c
        WHERE Season__c = :seasonId
        WITH USER_MODE
      ]
    );
    add(
      names,
      [SELECT Name FROM Location__c WHERE Season__c = :seasonId WITH USER_MODE]
    );
    add(
      names,
      [SELECT Name FROM Activity__c WHERE Season__c = :seasonId WITH USER_MODE]
    );
    add(
      names,
      [SELECT Name FROM Week__c WHERE Season__c = :seasonId WITH USER_MODE]
    );
    return names;
  }

  /**
   * A name with capitals and spacing aside, as c/learned view.js `loose` writes it: trimmed, each
   * run of white space one space, lower case. White space is JavaScript's, not Java's.
   */
  public static String loose(String name) {
    return name == null
      ? ''
      : name.replaceAll('^' + SPACE + '+|' + SPACE + '+$', '')
          .replaceAll(SPACE + '+', ' ')
          .toLowerCase('en_US');
  }

  private static void add(Set<String> names, List<SObject> rows) {
    for (SObject row : rows) {
      String loose = loose((String) row.get('Name'));
      if (loose != '') {
        names.add(loose);
      }
    }
  }
}
