/**
 * The record a change through an agent or the command line leaves for undo_last_change
 * (docs/protocol/api.md API-1.14, API-1.148, API-1.176), made and read here only. It goes out with
 * the change's answer (AgentUndoHeld), the connector holds it while it runs (connect/undo.js, never
 * in Salesforce) and sends it back as held when Undo is asked: a wire format both sides read, each
 * kind's shape pinned by staticresources/UndoRecordExamples.json, which the connector's own test
 * reads too (connect/__tests__/undoRecord.test.js).
 * Every record holds its schedule (a week's draft, or a special day's or event's plan), kind,
 * label and when it was made (made); each kind adds what it needs:
 *   - "edit": a hand edit; the connector works its runs back out and holds them (runs, and a
 *     rainy day's marks as they were, rain). seen: the revision just after it; version and
 *     version_name: the version the screen's action kept first (a rainy day, a clear);
 *   - "build": Rebuild or Start over, the screen's Undo with the version its save kept;
 *   - "none": the screen has no Undo for it (version_name: the version it kept, the way back);
 *   - "kept" (Set it up) and "lock" (a Lock or Unlock, with the choice it made): the screen's
 *     history goes on past it;
 *   - "undone": Undo's own answer.
 */
public with sharing class AgentUndoRecord {
  public static final String EDIT = 'edit';
  public static final String BUILD = 'build';
  public static final String NONE = 'none';
  public static final String KEPT = 'kept';
  public static final String LOCK = 'lock';
  public static final String UNDONE = 'undone';

  private static final String SEEN_KEY = 'seen';
  private static final String VERSION_KEY = 'version';
  private static final String VERSION_NAME_KEY = 'version_name';

  // --- Made: one maker per kind ---

  /** A special day's or event's cell edit: the connector holds its runs back (no revision there). */
  public static Map<String, Object> edit(Id schedule, String label) {
    return of(schedule, EDIT, label);
  }

  /** A week's hand edit, seen the revision just after it. */
  public static Map<String, Object> edit(
    Id schedule,
    String label,
    String seen
  ) {
    Map<String, Object> record = edit(schedule, label);
    record.put(SEEN_KEY, seen);
    return record;
  }

  /** A week's hand edit after which the screen kept a version first (a rainy day, a clear). */
  public static Map<String, Object> edit(
    Id schedule,
    String label,
    String seen,
    Id version,
    String versionName
  ) {
    Map<String, Object> record = edit(schedule, label, seen);
    record.put(VERSION_KEY, version);
    record.put(VERSION_NAME_KEY, versionName);
    return record;
  }

  /** Rebuild or Start over: Undo goes back to the version its save kept. */
  public static Map<String, Object> build(
    Id schedule,
    String label,
    String seen,
    Id version,
    String versionName
  ) {
    return withVersion(of(schedule, BUILD, label), seen, version, versionName);
  }

  /** A change the screen has no Undo for, nothing kept to name (a special plan's frame change). */
  public static Map<String, Object> none(Id schedule, String label) {
    return of(schedule, NONE, label);
  }

  /** A change the screen has no Undo for, with the version it kept first (null: none kept). */
  public static Map<String, Object> none(
    Id schedule,
    String label,
    String versionName
  ) {
    Map<String, Object> record = none(schedule, label);
    record.put(VERSION_NAME_KEY, versionName);
    return record;
  }

  /** A save of the Build menu's the screen has no Undo for (Generate, Try another, Fill). */
  public static Map<String, Object> none(
    Id schedule,
    String label,
    String seen,
    Id version,
    String versionName
  ) {
    return withVersion(none(schedule, label), seen, version, versionName);
  }

  /** Set it up: the history goes on past it, from the week as it left it (seen; null on Manual Build). */
  public static Map<String, Object> kept(
    Id schedule,
    String label,
    String seen
  ) {
    Map<String, Object> record = of(schedule, KEPT, label);
    record.put(SEEN_KEY, seen);
    return record;
  }

  /**
   * A Lock or Unlock: the history goes on past it, leaving each cell the choice reached as chosen
   * (weekEditor lockChosen); the connector works out which cells from the choice.
   */
  public static Map<String, Object> lock(
    Id schedule,
    String label,
    GeneratedWeek.LockChange change,
    String seen
  ) {
    Map<String, Object> record = of(schedule, LOCK, label);
    record.put('action', change.action);
    record.put(
      'dateValue',
      change.dateValue == null ? null : String.valueOf(change.dateValue)
    );
    record.put('groupId', change.groupId);
    record.put('blockId', change.blockId);
    record.put(SEEN_KEY, seen);
    return record;
  }

  /** Undo's own answer, on a special plan or after a build's Undo (nothing more to go on from). */
  public static Map<String, Object> undone(Id schedule, String label) {
    return of(schedule, UNDONE, label);
  }

  /** Undo's own answer after a hand edit's, seen: the week as it left it, for the step before. */
  public static Map<String, Object> undone(
    Id schedule,
    String label,
    String seen
  ) {
    Map<String, Object> record = undone(schedule, label);
    record.put(SEEN_KEY, seen);
    return record;
  }

  private static Map<String, Object> of(
    Id schedule,
    String kind,
    String label
  ) {
    return new Map<String, Object>{
      'schedule' => schedule,
      'kind' => kind,
      'label' => label,
      'made' => System.now()
    };
  }

  private static Map<String, Object> withVersion(
    Map<String, Object> record,
    String seen,
    Id version,
    String versionName
  ) {
    record.put(SEEN_KEY, seen);
    record.put(VERSION_KEY, version);
    record.put(VERSION_NAME_KEY, versionName);
    return record;
  }

  // --- Read: as the connector sends it back ---

  /** What the connector holds for a schedule (by its draft, or a special plan's item). */
  public static Map<String, Object> heldAt(Map<String, Object> body, Id at) {
    Object byScheduled = body.get('held');
    if (!(byScheduled instanceof Map<String, Object>)) {
      return null;
    }
    Object mine = ((Map<String, Object>) byScheduled).get(at);
    return mine instanceof Map<String, Object>
      ? (Map<String, Object>) mine
      : null;
  }

  /** What kind of change is held, or null when none is. */
  public static String kindOf(Map<String, Object> record) {
    return record == null ? null : (String) record.get('kind');
  }

  /** The change's label, as its answer said it ("Changed Swim on Monday"). */
  public static String labelOf(Map<String, Object> record) {
    return (String) record.get('label');
  }

  /** The revision just after the change (or after the steps since that went on past it). */
  public static String seenOf(Map<String, Object> record) {
    return (String) record.get(SEEN_KEY);
  }

  /** The version the change's save kept (a build's Undo goes back to it). */
  public static Id versionOf(Map<String, Object> record) {
    return Id.valueOf((String) record.get(VERSION_KEY));
  }

  /** The name of the version the change kept first, or null when it kept none. */
  public static String versionNameOf(Map<String, Object> record) {
    return (String) record.get(VERSION_NAME_KEY);
  }

  /** The runs back as the connector sent them, untyped (an ask-first ticket reads them so). */
  public static Object runsSentOf(Map<String, Object> record) {
    return record.get('runs');
  }

  /**
   * When the change Undo takes back was made, as its Yes says it (API-1.176), on the camp's
   * clock: " It was made on Tuesday, Dec 1, 2026 at 3:42 PM." Said too when it can't be told, so
   * the person never says yes to an Undo without knowing which change it is.
   */
  public static String madeSaid(Map<String, Object> record, String zone) {
    Datetime made = madeOf(record);
    return made == null
      ? ' Shoresh can\'t tell when that change was made.'
      : ' It was made on ' +
        CampClock.say(made, 'EEEE, MMM d, yyyy \'at\' h:mm a', zone) +
        '.';
  }

  /** The moment held with a change, or null when none was held or it can't be read. */
  private static Datetime madeOf(Map<String, Object> record) {
    Object made = record?.get('made');
    if (!(made instanceof String)) {
      return null;
    }
    try {
      return (Datetime) JSON.deserialize(JSON.serialize(made), Datetime.class);
    } catch (Exception e) {
      return null;
    }
  }

  /** The runs back (and a rainy day's marks as they were) held for a hand edit; refused unread. */
  public static SlotEdits.Edit editOf(Map<String, Object> record) {
    SlotEdits.Edit edit = new SlotEdits.Edit();
    edit.runs = AgentCells.runsOf(record.get('runs'));
    edit.rain = rainOf(record.get('rain'));
    if (edit.runs.isEmpty() && edit.rain == null) {
      throw new SchedulingException(
        'That change could not be read. Download Shoresh\'s connector again from Settings in Shoresh.'
      );
    }
    return edit;
  }

  /** A rainy day's marks as they were, as the screen sends them (SlotEdits.RainDay); null if none. */
  private static List<SlotEdits.RainDay> rainOf(Object sent) {
    if (!(sent instanceof List<Object>)) {
      return null;
    }
    try {
      return (List<SlotEdits.RainDay>) JSON.deserialize(
        JSON.serialize(sent),
        List<SlotEdits.RainDay>.class
      );
    } catch (Exception e) {
      return null;
    }
  }
}
