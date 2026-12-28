/**
 * The record a change through an agent or the command line leaves for undo_last_change
 * (docs/protocol/api.md API-1.14, API-1.148, API-1.176), made and read here only. It goes out with
 * the change's answer (AgentUndoHeld), the connector holds it while it runs (connect/undo.js, never
 * in Salesforce) and sends it back as held when Undo is asked: a wire format both sides read, each
 * kind's shape pinned by staticresources/UndoRecordExamples.json, which the connector's own test
 * reads too (connect/__tests__/undoRecord.test.js).
 * Every record holds its schedule (a week's draft, or a special day's or event's plan), kind,
 * label and when it was made (made), made by its kind's maker; each kind adds what it needs, by
 * the steps below (after, keeping, naming):
 *   - "edit": a hand edit; the connector works its runs back out and holds them (runs, and a
 *     rainy day's marks as they were, rain). seen: the revision just after it; version and
 *     version_name: the version the screen's action kept first (a rainy day, a clear);
 *     marks_found: only when there are any, the cells whose mark wasn't as the connector read it,
 *     each with the one it had (SlotEdits.Result.marksFound), which its Undo puts back;
 *   - "build": Rebuild or Start over, the screen's Undo with the version its save kept;
 *   - "none": the screen has no Undo for it (version_name: the version it kept, the way back);
 *   - "kept" (Set it up) and "lock" (a Lock or Unlock, with the choice it made): the screen's
 *     history goes on past it;
 *   - "undone": Undo's own answer.
 */
public with sharing class AgentUndoRecord {
  public static final String EDIT = 'edit';
  public static final String BUILD = 'build';

  private static final String SEEN_KEY = 'seen';
  private static final String VERSION_KEY = 'version';
  private static final String VERSION_NAME_KEY = 'version_name';

  /** A record being made: its kind's maker, then the steps its kind needs, in order. */
  public class Made {
    private final Map<String, Object> fields;

    private Made(Id schedule, String kind, String label) {
      fields = new Map<String, Object>{
        'schedule' => schedule,
        'kind' => kind,
        'label' => label,
        'made' => System.now()
      };
    }

    /** The week as the change left it (seen: the revision just after it; null on Manual Build). */
    public Made after(String seen) {
      fields.put(SEEN_KEY, seen);
      return this;
    }

    /** The marks the edit found that weren't as read (none: nothing is said of them). */
    public Made finding(List<GeneratedWeek.Cell> marksFound) {
      if (!marksFound.isEmpty()) {
        List<Map<String, Object>> cells = new List<Map<String, Object>>();
        for (GeneratedWeek.Cell cell : marksFound) {
          cells.add(
            new Map<String, Object>{
              'dateValue' => String.valueOf(cell.dateValue),
              'groupId' => cell.groupId,
              'blockId' => cell.blockId,
              'mark' => cell.mark
            }
          );
        }
        fields.put('marks_found', cells);
      }
      return this;
    }

    /** The version the change's save, or the screen's action, kept first (null: none kept). */
    public Made keeping(Id version, String versionName) {
      fields.put(VERSION_KEY, version);
      fields.put(VERSION_NAME_KEY, versionName);
      return this;
    }

    /** Only the name of the version kept first, the way back (null: none kept). */
    public Made naming(String versionName) {
      fields.put(VERSION_NAME_KEY, versionName);
      return this;
    }

    /**
     * The record as the answer carries it: the map itself, not a copy, so it is the last step
     * (AgentUndoHeld.hold); a step after it would change what is held.
     */
    public Map<String, Object> record() {
      return fields;
    }
  }

  // --- Made: one maker per kind ---

  /** A hand edit: the connector works its runs back out and holds them. */
  public static Made edit(Id schedule, String label) {
    return new Made(schedule, EDIT, label);
  }

  /** Rebuild or Start over: Undo goes back to the version its save kept. */
  public static Made build(Id schedule, String label) {
    return new Made(schedule, BUILD, label);
  }

  /** A change the screen has no Undo for. */
  public static Made none(Id schedule, String label) {
    return new Made(schedule, 'none', label);
  }

  /** Set it up: the history goes on past it. */
  public static Made kept(Id schedule, String label) {
    return new Made(schedule, 'kept', label);
  }

  /**
   * A Lock or Unlock: the history goes on past it, leaving each cell the choice reached as chosen
   * (weekEditor lockChosen); the connector works out which cells from the choice.
   */
  public static Made lock(
    Id schedule,
    String label,
    GeneratedWeek.LockChange change
  ) {
    Made lock = new Made(schedule, 'lock', label);
    lock.fields.put('action', change.action);
    lock.fields.put(
      'dateValue',
      change.dateValue == null ? null : String.valueOf(change.dateValue)
    );
    lock.fields.put('groupId', change.groupId);
    lock.fields.put('blockId', change.blockId);
    return lock;
  }

  /** Undo's own answer. */
  public static Made undone(Id schedule, String label) {
    return new Made(schedule, 'undone', label);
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
    Datetime moment = madeOf(record);
    return moment == null
      ? ' Shoresh can\'t tell when that change was made.'
      : ' It was made on ' +
        CampClock.say(moment, 'EEEE, MMM d, yyyy \'at\' h:mm a', zone) +
        '.';
  }

  /** The moment held with a change, or null when none was held or it can't be read. */
  private static Datetime madeOf(Map<String, Object> record) {
    Object sent = record?.get('made');
    if (!(sent instanceof String)) {
      return null;
    }
    try {
      return (Datetime) JSON.deserialize(JSON.serialize(sent), Datetime.class);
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
