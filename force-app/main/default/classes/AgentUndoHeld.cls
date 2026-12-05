/**
 * What a change through an agent or the command line leaves for undo_last_change
 * (docs/protocol/api.md API-1.14, API-1.148, API-1.176), answered with it and held by the
 * connector while it runs (every chat of an AI app shares one connector), never saved in
 * Salesforce: the schedule (a week's draft, or a special day's or event's plan), the change's
 * label, when it was made (made), its kind and what its kind needs (seen: the revision just after
 * it; version and version_name: the version the screen's own action kept). Kinds: "edit" (a hand edit: the
 * connector holds its runs back, as the editor's history does), "build" (Rebuild or Start over:
 * the screen's Undo with the version its save kept), "none" (the screen has no Undo for it),
 * "kept" and "lock" (the screen's history goes on past it), "undone" (Undo's own answer).
 */
public with sharing class AgentUndoHeld {
  // What the action now running leaves for its Undo; answered with it when done.
  private static Map<String, Object> held;

  /** A change's entry: its schedule, kind and label; the caller adds what its kind needs. */
  public static Map<String, Object> entry(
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

  /**
   * When the change Undo takes back was made, as its Yes says it (API-1.176), on the camp's
   * clock: " It was made on Tuesday, Dec 1, 2026 at 3:42 PM." Said too when it can't be told, so
   * the person never says yes to an Undo without knowing which change it is.
   */
  public static String madeSaid(Map<String, Object> change, String zone) {
    Datetime made = madeOf(change);
    return made == null
      ? ' Shoresh can\'t tell when that change was made.'
      : ' It was made on ' +
        CampClock.say(made, 'EEEE, MMM d, yyyy \'at\' h:mm a', zone) +
        '.';
  }

  /** The moment held with a change, or null when none was held or it can't be read. */
  private static Datetime madeOf(Map<String, Object> change) {
    Object made = change?.get('made');
    if (!(made instanceof String)) {
      return null;
    }
    try {
      return (Datetime) JSON.deserialize(JSON.serialize(made), Datetime.class);
    } catch (Exception e) {
      return null;
    }
  }

  /** What this change leaves for its Undo. */
  public static void hold(Map<String, Object> entry) {
    held = entry;
  }

  /** A new request: nothing held yet. */
  public static void forget() {
    held = null;
  }

  /** The answer's body: its sentence (and season), with what Undo needs when it was done. */
  public static Map<String, Object> answered(
    Map<String, String> said,
    Integer status
  ) {
    Map<String, Object> body = (Map<String, Object>) JSON.deserializeUntyped(
      JSON.serialize(said)
    );
    if (status == 200 && held != null) {
      body.put('undo', held);
    }
    return body;
  }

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

  /** What kind of change is held ("edit", "build", "none"), or null when none is. */
  public static String kindOf(Map<String, Object> change) {
    return change == null ? null : (String) change.get('kind');
  }

  /** The runs back (and a rainy day's marks as they were) held for a hand edit; refused unread. */
  public static SlotEdits.Edit editOf(Map<String, Object> change) {
    SlotEdits.Edit edit = new SlotEdits.Edit();
    edit.runs = AgentCells.runsOf(change.get('runs'));
    edit.rain = rainOf(change.get('rain'));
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
