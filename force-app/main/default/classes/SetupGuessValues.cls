/**
 * Keys and values for what an import guessed (SetupGuesses, ADR 0006 §21). A guess is about one
 * field of one record, by its Id ("<record Id>|<field>", ImportAnswer__c.Guess__c), so it follows
 * the record through a rename, two records of one name each have their own, and a record made
 * later by hand never takes another's (MEMO-8.1). Its question names the season by Id and the rest
 * by names, for "What Shoresh has learned", with the record's Id last:
 * "guessed|<season Id>|<kind>|<program, for a group; set, for a linked choice>|<name>|<field>|<record Id>",
 * each name escaped as every key part is (c/shoreshPatterns keyParts).
 * A value is what the field held when it was guessed, in camp words, as the list shows it.
 */
public with sharing class SetupGuessValues {
  public static final String PREFIX = 'guessed|';
  public static final String OFTEN = 'often';
  public static final String WHO = 'who';
  public static final String FITS = 'fits';
  public static final String DIVISION = 'division';
  public static final String PERIODS = 'periods';
  // A who list longer than an answer holds is kept as its digest.
  private static final Integer ANSWER_ROOM = 255;
  // The fields an import can guess, by kind.
  private static final Map<Schema.SObjectType, Set<String>> FIELDS_OF = new Map<Schema.SObjectType, Set<String>>{
    Activity__c.SObjectType => new Set<String>{ OFTEN, WHO },
    Location__c.SObjectType => new Set<String>{ FITS },
    Group__c.SObjectType => new Set<String>{ DIVISION },
    // A double period read as a linked choice (electives slice E9).
    LinkedChoice__c.SObjectType => new Set<String>{ PERIODS }
  };

  /** The fields this record's kind can have guessed; empty for any other kind. */
  public static Set<String> fieldsFor(Id recordId) {
    Set<String> fields = recordId == null
      ? null
      : FIELDS_OF.get(recordId.getSObjectType());
    return fields == null ? new Set<String>() : fields;
  }

  /**
   * The question a guess is remembered under: the record named as the list shows it, the field,
   * then the record's Id, so each record's guess is its own.
   */
  public static String question(
    Id seasonId,
    String kind,
    String place,
    String name,
    String field,
    Id recordId
  ) {
    return PREFIX +
      seasonId +
      '|' +
      kind +
      '|' +
      part(place) +
      '|' +
      part(name) +
      '|' +
      field +
      '|' +
      recordId;
  }

  /** What a guess is about: "<record Id>|<field>" (ImportAnswer__c.Guess__c). */
  public static String guessOf(Id recordId, String field) {
    return String.valueOf(recordId) + '|' + field;
  }

  /** What a guess's question is about (question above), or null for any other question. */
  public static String guessOf(String question) {
    if (question == null || !question.startsWith(PREFIX)) {
      return null;
    }
    List<String> parts = question.split('\\|');
    if (parts.size() < 7) {
      return null;
    }
    Id recordId;
    try {
      recordId = Id.valueOf(parts[parts.size() - 1]);
    } catch (StringException e) {
      return null;
    }
    String field = parts[parts.size() - 2];
    return fieldsFor(recordId).contains(field)
      ? guessOf(recordId, field)
      : null;
  }

  /** One name in a key, as c/shoreshPatterns keyPart writes it: "\" and "|" each after a "\". */
  private static String part(String value) {
    return value == null ? '' : value.replace('\\', '\\\\').replace('|', '\\|');
  }

  /** A linked choice's periods: each "<weekday>/<time block>", lower case, in order. */
  public static String periods(
    List<LinkedChoiceTime__c> times,
    Map<Id, String> blockNames
  ) {
    List<String> parts = new List<String>();
    for (LinkedChoiceTime__c row : times) {
      parts.add(
        ((row.Weekday__c == null ? '' : row.Weekday__c) +
          '/' +
          blockNames.get(row.TimeBlock__c))
          .toLowerCase()
      );
    }
    parts.sort();
    return String.join(parts, '|');
  }

  /** Times a week as saved: "2-3", "2-" (no most set), "2-none" (no weekly maximum). */
  public static String often(Activity__c row) {
    return wholeText(row.TimesPerWeekMin__c) +
      '-' +
      (row.NoWeeklyMax__c ? 'none' : wholeText(row.TimesPerWeekMax__c));
  }

  /** Who can do it: "everyone", or each division and group by program and name, in order. */
  public static String who(List<String> targets) {
    if (targets.isEmpty()) {
      return 'everyone';
    }
    List<String> sorted = new List<String>(targets);
    sorted.sort();
    String joined = String.join(sorted, '|');
    return joined.length() <= ANSWER_ROOM
      ? joined
      : 'sha256:' +
        EncodingUtil.convertToHex(
          Crypto.generateDigest('SHA-256', Blob.valueOf(joined))
        );
  }

  /** A division or group in a who list: "<program>/<name>", lower case. */
  public static String target(String program, String name) {
    return ((program == null ? '' : program) +
      '/' +
      (name == null ? '' : name))
      .toLowerCase();
  }

  public static String wholeText(Decimal value) {
    return value == null ? '' : String.valueOf(value.intValue());
  }
}
