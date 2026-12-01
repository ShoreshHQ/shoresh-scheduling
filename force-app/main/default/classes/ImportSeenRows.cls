/**
 * A list or worksheet import changes an existing record only while each field it writes still
 * holds what the review showed (CORE-6.29): the stamp (ImportSeen) catches what was added or
 * deleted, and this catches a change the stamp's newest time, kept only to the second, can miss.
 * Each changed entry carries seen ({ fields, refs }, as the review showed them, in the plan's own
 * form); compared with the record as it is (the values already read for Undo, so no query of its
 * own). Changed by someone else since, nothing is saved; someone else having made the same change
 * is no refusal; a written field the entry's seen doesn't say is refused.
 */
public with sharing class ImportSeenRows {
  private Boolean compares = false;

  /** For a list or worksheet: every other writer saves as it always has. */
  public ImportSeenRows forListsAndWorksheets() {
    compares = true;
    return this;
  }

  /**
   * entries: one for each row (none: nothing to compare); before: the rows' values as they are
   * (ImportLogValues.before), by record.
   */
  public void refuseChanged(
    List<ImportPlan.Entry> entries,
    List<SObject> rows,
    List<ImportLogEntries.Values> before
  ) {
    if (!compares || entries == null) {
      return;
    }
    Map<Id, Map<String, Object>> nowById = new Map<Id, Map<String, Object>>();
    for (ImportLogEntries.Values values : before) {
      nowById.put(values.recordId(), values.before());
    }
    for (Integer i = 0; i < entries.size(); i++) {
      if (!entries[i].isNew() && changedSince(entries[i], rows[i], nowById)) {
        throw new ImportSeen.ChangedSinceException(ImportSeen.CHANGED);
      }
    }
  }

  private static Boolean changedSince(
    ImportPlan.Entry entry,
    SObject row,
    Map<Id, Map<String, Object>> nowById
  ) {
    Map<String, Object> seen = seenOf(entry, row.getSObjectType());
    Map<String, Object> now = nowById.get(row.Id) ?? new Map<String, Object>();
    for (String name : row.getPopulatedFieldsAsMap().keySet()) {
      Schema.SObjectField field = ShoreshSchema.field(
        row.getSObjectType(),
        name
      );
      if (name == 'Id' || field == null) {
        continue;
      }
      String local = ShoreshSchema.localName(field);
      if (!seen.containsKey(local)) {
        throw new ShoreshException('These screens can\'t save that.');
      }
      String was = ImportUndoValues.normalized(asRead(field, seen.get(local)));
      String held = ImportUndoValues.normalized(now.get(local));
      String wanted = ImportUndoValues.normalized(row.get(field));
      if (!was.equals(held) && !wanted.equals(held)) {
        return true;
      }
    }
    return false;
  }

  /**
   * A value as the review read it from the record: a time comes as the screens hold one
   * (milliseconds since midnight) or as "HH:mm"; anything else in the plan's own form.
   */
  private static Object asRead(Schema.SObjectField field, Object value) {
    Boolean isTime = field.getDescribe().getType() == Schema.DisplayType.TIME;
    if (
      isTime &&
      (value instanceof Long ||
      value instanceof Integer ||
      value instanceof Decimal)
    ) {
      return Time.newInstance(0, 0, 0, 0)
        .addMilliseconds(Integer.valueOf(String.valueOf(value)));
    }
    return ImportUndoValues.asField(field, value);
  }

  /** The entry's seen fields and links, by local field name. */
  private static Map<String, Object> seenOf(
    ImportPlan.Entry entry,
    Schema.SObjectType kind
  ) {
    Map<String, Object> result = new Map<String, Object>();
    Map<String, Object> seen = entry.valuesOf('seen');
    for (String part : new List<String>{ 'fields', 'refs' }) {
      Object given = seen.get(part);
      if (!(given instanceof Map<String, Object>)) {
        continue;
      }
      Map<String, Object> values = (Map<String, Object>) given;
      for (String name : values.keySet()) {
        Schema.SObjectField field = ShoreshSchema.field(kind, name);
        if (field != null) {
          result.put(ShoreshSchema.localName(field), values.get(name));
        }
      }
    }
    return result;
  }
}
