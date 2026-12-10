/**
 * The fields of a setup record a person's AI may set (docs/protocol/api.md API-1.49, API-1.50):
 * exactly the ones Camp Setup's tables save for that kind (SetupKinds, which ScreenSaves reads
 * too; SetupKindsTest holds the two together), by plain names like
 * start_time or location, each value read as a camp types it ("9:00 AM", "Pool", "yes"). A field
 * the kind doesn't have, or a value that doesn't read, is refused naming what would; a name two
 * records share is refused naming both, never picked.
 */
public with sharing class AgentSetupFields {
  public static final String EARLY_DAY = SetupKinds.EARLY_DAY;

  /** What a set of fields became: the row's extras (a group sent to no division) and the words. */
  public class Put {
    public AgentSetupRecords.Found found;
    public ScreenSaveExtras extras = new ScreenSaveExtras();
    public List<String> said = new List<String>();
    public List<Schema.SObjectField> fields = new List<Schema.SObjectField>();
  }

  /** The fields a kind has, by plain name. */
  public static List<String> namesOf(String term) {
    return new List<String>(fieldsOf(term).keySet());
  }

  /** A kind's fields by plain name, in the screen's order. */
  private static Map<String, Schema.SObjectField> fieldsOf(String term) {
    return SetupKinds.of(term).fields;
  }

  /** One of a kind's fields by its plain name. */
  public static Schema.SObjectField fieldOf(String term, String key) {
    return fieldsOf(term).get(key);
  }

  /** "A group", "An activity": the kind as a sentence starts it. */
  public static String aOrAn(String kind) {
    return ('aeiou'.contains(kind.left(1).toLowerCase()) ? 'An ' : 'A ') + kind;
  }

  /** Whether a kind sits in a program (its program is asked when adding one). */
  public static Boolean inProgram(String term) {
    return SetupKinds.of(term).inProgram;
  }

  /**
   * Puts each field asked (fields: {plain name: value}) on the record, read as Camp Setup's
   * table would take it. found: the kind, its season and program (for names like a location).
   */
  public static Put put(
    SObject record,
    Object asked,
    AgentSetupRecords.Found found
  ) {
    Map<String, Object> given = given(asked);
    Map<String, Schema.SObjectField> known = fieldsOf(found.term);
    Put result = new Put();
    result.found = found;
    refuseUnknown(given, known, found);
    // In the screen's order, whatever order they were asked in (same ask, same answer).
    for (String key : known.keySet()) {
      if (given.containsKey(key)) {
        record.put(known.get(key), readField(key, given.get(key), result));
      }
    }
    return result;
  }

  private static void refuseUnknown(
    Map<String, Object> given,
    Map<String, Schema.SObjectField> known,
    AgentSetupRecords.Found found
  ) {
    for (String key : given.keySet()) {
      if (known.get(key) == null) {
        throw new SchedulingException(noField(key, found));
      }
    }
  }

  private static String noField(String key, AgentSetupRecords.Found found) {
    List<String> names = namesOf(found.term);
    return names.isEmpty()
      ? aOrAn(found.kind) +
        ' has nothing to set but its name (rename_in_setup renames it).'
      : aOrAn(found.kind) +
        ' has no field "' +
        key.left(40) +
        '". Its fields: ' +
        String.join(names, ', ') +
        '.';
  }

  /** One field asked: its value as the table would take it, said. */
  private static Object readField(String key, Object asked, Put result) {
    Schema.SObjectField field = fieldsOf(result.found.term).get(key);
    String typed = text(asked);
    if (key == EARLY_DAY) {
      // "Day 3" in a numbered season is stored as that weekday (WEEK-1.7).
      DayWords.use(result.found.seasonId);
      typed = DayWords.weekdayFrom(typed);
    }
    Object value = field.getDescribe().getType() == Schema.DisplayType.REFERENCE
      ? AgentSetupNames.idCalled(key, typed, result)
      : AgentSetupValues.valueOf(key, field, typed);
    result.fields.add(field);
    String said = shown(asked, value);
    result.said.add(
      key.replace('_', ' ') +
        ' ' +
        (key == EARLY_DAY ? DayWords.sayStored(value, said) : said)
    );
    return value;
  }

  /**
   * The fields asked, by plain name: an object, or (from the command line) its JSON as text.
   */
  public static Map<String, Object> given(Object asked) {
    Object fields = asked;
    if (asked instanceof String && String.isNotBlank((String) asked)) {
      try {
        fields = JSON.deserializeUntyped((String) asked);
      } catch (JSONException e) {
        fields = asked;
      }
    }
    if (
      fields == null ||
      (fields instanceof String && String.isBlank((String) fields))
    ) {
      return new Map<String, Object>();
    }
    if (!(fields instanceof Map<String, Object>)) {
      throw new SchedulingException(
        'This has to be given as names and values, not as one value.'
      );
    }
    return (Map<String, Object>) fields;
  }

  /** A value as text; "(blank)", as read_from_setup says an empty one, is empty. */
  private static String text(Object value) {
    String said = value == null ? '' : String.valueOf(value).normalizeSpace();
    return said == '(blank)' ? '' : said;
  }

  private static String shown(Object asked, Object value) {
    return value == null ? 'left blank' : text(asked);
  }

  /**
   * What the agent saw in the fields it changes (seen: {plain name: value as read_from_setup
   * gave it}), read as the change is, for the row save to compare with what the record holds
   * now. A changed field the agent didn't say it saw is refused: Shoresh never guesses it.
   */
  public static SObject seen(Id recordId, Object seenAsked, Put changed) {
    Map<String, Object> said = given(seenAsked);
    Map<String, Schema.SObjectField> known = fieldsOf(changed.found.term);
    Map<String, Object> asSeen = new Map<String, Object>();
    List<String> missing = new List<String>();
    for (String key : known.keySet()) {
      if (!changed.fields.contains(known.get(key))) {
        continue;
      }
      if (said.containsKey(key)) {
        asSeen.put(key, said.get(key));
      } else {
        missing.add(key);
      }
    }
    if (!missing.isEmpty()) {
      throw new SchedulingException(
        'Say what each field held when you read it (seen: ' +
          String.join(missing, ', ') +
          '), as read_from_setup gives it, so a change someone made since isn\'t overwritten.'
      );
    }
    SObject seen = recordId.getSObjectType().newSObject(recordId);
    put(seen, asSeen, changed.found);
    AgentSetupNotes.seenAsTyped(seen, changed.fields);
    return seen;
  }

  /** The days of the week as a program's fields are named, Monday first. */
  public static List<String> days() {
    return SetupKinds.days();
  }
}
