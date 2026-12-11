/**
 * What a hand edit through an AI sends (AgentCells: a cell typed in, cells moved, copied or taken
 * out, a special event placed, a day or week cleared) and what its Undo sends back
 * (AgentUndo: held), read in one pass with every run typed as the save takes it (SlotEdits.Run;
 * CORE-6.22). A week cleared at a large camp is about 1,800 runs, and Salesforce's cost for an
 * untyped read grows with the heap held: 2,000 runs took 2,178 ms to read untyped and 6,300 ms for
 * the ask-first digest (measured in shoresh-test, 2026-11-29). Every other field is read as the
 * usual read reads it (text, or null), so the change and its ticket see the same fields. Runs are
 * read as the usual read typed them (AgentCells.runsOf: a field the save doesn't take is passed
 * over); a body with anything else in it (a field that isn't text, a run that can't be typed, text
 * after the body) is left to the usual read (AgentFields.sent), and refused there in the same
 * words. The connector's runs have SlotEdits.Run's fields (runShape.test.js).
 */
public with sharing class RunsBody {
  private static final String RUNS = 'runs';
  private static final String RAIN = 'rain';
  private static final String HELD = 'held';
  // A value this read can't take (the body is then read the usual way).
  private static final Object UNREADABLE = new List<Object>();

  /** The body sent, its runs typed (read); read the usual way when it can't be read so. */
  public static Map<String, Object> ofRequest() {
    Blob given = RestContext.request.requestBody;
    Map<String, Object> read = given == null ? null : read(given.toString());
    // The body as sent and its runs as read, held at once (a large week's, CORE-6.22).
    HeapPeak.note('the runs read typed');
    return read ?? AgentFields.sent();
  }

  /**
   * The body's fields by their names, as the usual read gives them, but each run a SlotEdits.Run
   * (and a rainy day's marks held for Undo a SlotEdits.RainDay); null when it can't be read so.
   */
  @TestVisible
  private static Map<String, Object> read(String text) {
    try {
      JSONParser parser = JSON.createParser(text);
      if (parser.nextToken() != JSONToken.START_OBJECT) {
        return null;
      }
      Map<String, Object> body = fieldsOf(parser, true);
      // Anything after the body: the usual read refuses it.
      return body != null && parser.nextToken() == null ? body : null;
    } catch (Exception e) {
      return null;
    }
  }

  /**
   * An object's fields, the parser at its start: text, null, a list of text, runs and rain typed,
   * and at the top, held (each schedule's Undo, read the same way). Null on anything else.
   */
  private static Map<String, Object> fieldsOf(JSONParser parser, Boolean top) {
    Map<String, Object> fields = new Map<String, Object>();
    while (parser.nextToken() == JSONToken.FIELD_NAME) {
      String name = parser.getText();
      Object value = valueOf(parser, name, top);
      if (value === UNREADABLE) {
        return null;
      }
      fields.put(name, value);
    }
    return fields;
  }

  /** A field's value, the parser at its name; UNREADABLE when it can't be read this way. */
  private static Object valueOf(JSONParser parser, String name, Boolean top) {
    JSONToken token = parser.nextToken();
    if (token == JSONToken.VALUE_STRING) {
      return parser.getText();
    }
    if (token == JSONToken.VALUE_NULL) {
      return null;
    }
    if (token == JSONToken.START_ARRAY) {
      return listOf(parser, name);
    }
    if (token == JSONToken.START_OBJECT && top && HELD.equals(name)) {
      return heldOf(parser) ?? UNREADABLE;
    }
    return UNREADABLE;
  }

  /** A list, the parser at its start: runs or rain typed, or text; UNREADABLE if anything else. */
  private static Object listOf(JSONParser parser, String name) {
    if (RUNS.equals(name)) {
      return parser.readValueAs(List<SlotEdits.Run>.class);
    }
    if (RAIN.equals(name)) {
      return parser.readValueAs(List<SlotEdits.RainDay>.class);
    }
    return textsOf(parser) ?? UNREADABLE;
  }

  /** A list of text (a preview's lines), the parser at its start; null if anything else is in it. */
  private static List<Object> textsOf(JSONParser parser) {
    List<Object> texts = new List<Object>();
    while (parser.nextToken() == JSONToken.VALUE_STRING) {
      texts.add(parser.getText());
    }
    return parser.getCurrentToken() == JSONToken.END_ARRAY ? texts : null;
  }

  /** held, by schedule, each entry read as fieldsOf reads one; null if anything else is in it. */
  private static Map<String, Object> heldOf(JSONParser parser) {
    Map<String, Object> held = new Map<String, Object>();
    while (parser.nextToken() == JSONToken.FIELD_NAME) {
      String schedule = parser.getText();
      if (parser.nextToken() != JSONToken.START_OBJECT) {
        return null;
      }
      Map<String, Object> entry = fieldsOf(parser, false);
      if (entry == null) {
        return null;
      }
      held.put(schedule, entry);
    }
    return held;
  }

  /**
   * A run as the ask-first ticket reads it (AgentRequestInOrder, API-1.106): every field the save
   * takes, in one fixed order, each written with its length, so any change gives other text and
   * the order the fields were sent in none; a field of SlotEdits.Run it left out would fail
   * RunsBodyTest.aRunAsTheTicketReadsItHasEveryField. Plain text, not Salesforce's JSON, whose cost grows
   * with the heap held: for a large week's 2,000 runs, 65 ms against 424 (measured in shoresh-test,
   * 2026-11-29).
   */
  public static String said(SlotEdits.Run run) {
    if (run == null) {
      return '-';
    }
    return 'run(' +
      one(run.day == null ? null : String.valueOf(run.day)) +
      one(run.groupId) +
      one(run.firstBlockId) +
      many(run.before) +
      many(run.after) +
      many(run.blockIds) +
      many(run.locksBefore) +
      many(run.locksAfter) +
      one(run.previousLock) +
      ')';
  }

  /** One value with its length ("5:Swim"), or "-" for none. */
  private static String one(String value) {
    return value == null ? '-' : value.length() + ':' + value;
  }

  /** A list with its size, each value as one writes it, or "-" for none. */
  private static String many(List<String> values) {
    if (values == null) {
      return '-';
    }
    String text = values.size() + '[';
    for (String value : values) {
      text += one(value);
    }
    return text + ']';
  }
}
