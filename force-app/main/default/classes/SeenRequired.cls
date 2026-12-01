/**
 * Nothing overwritten unseen (CORE-6.26): a save that changes a saved record must say what the
 * person saw, so the shared save can compare it (RowSaves, SeenSaves). These refuse a save that
 * says nothing, and give what a door that already compared hands on as seen.
 */
public with sharing class SeenRequired {
  /** The setup screens' create-only save: a saved record is changed only by a row save. */
  public static void refuseSaved(List<SObject> records) {
    for (SObject record : records == null ? new List<SObject>() : records) {
      if (record != null && record.Id != null) {
        throw ScreenErrors.of('These screens can\'t save that.');
      }
    }
  }

  /**
   * A saved row's change with a field the person's seen doesn't say (a field read blank is said
   * as blank); week ticks or who it covers alone need none.
   */
  public static void refuseUnseen(SObject record, SObject seen) {
    if (record.Id == null) {
      return;
    }
    Set<String> said = seen == null
      ? new Set<String>()
      : seen.getPopulatedFieldsAsMap().keySet();
    for (String field : record.getPopulatedFieldsAsMap().keySet()) {
      if (field != 'Id' && !said.contains(field)) {
        throw ScreenErrors.of('These screens can\'t save that.');
      }
    }
  }

  /**
   * The fields a record sends, as they are now (now, read locked): what a door that has already
   * compared them with what its caller saw hands on as seen.
   */
  public static SObject asNow(SObject record, SObject now) {
    SObject seen = now.getSObjectType().newSObject(now.Id);
    for (String field : record.getPopulatedFieldsAsMap().keySet()) {
      if (field != 'Id') {
        seen.put(field, now.get(field));
      }
    }
    return seen;
  }
}
