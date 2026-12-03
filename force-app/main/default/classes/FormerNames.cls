/**
 * The names an activity, division or group had before a person renamed it (INGEST-2.22): kept
 * newest first, one a line, so an import whose file still uses an old name asks "is this the
 * same?" instead of adding a second one. A change of capitals or spacing only is no new name, and
 * a name it is given back is no longer a former one.
 */
public with sharing class FormerNames {
  public static final Integer MOST = 10;
  // The kinds that keep former names, and where.
  private static final Map<Schema.SObjectType, Schema.SObjectField> FIELDS = new Map<Schema.SObjectType, Schema.SObjectField>{
    Activity__c.SObjectType => Activity__c.FormerNames__c,
    Division__c.SObjectType => Division__c.FormerNames__c,
    Group__c.SObjectType => Group__c.FormerNames__c
  };

  /** From a record's trigger: on before update, each renamed record keeps its old name in field. */
  public static void noteRenames(Schema.SObjectField field) {
    if (Trigger.isBefore && Trigger.isUpdate) {
      note(Trigger.new, Trigger.oldMap, field);
    }
  }

  /** Before update: each renamed record keeps the name it had, in field (its FormerNames__c). */
  public static void note(
    List<SObject> records,
    Map<Id, SObject> before,
    Schema.SObjectField field
  ) {
    for (SObject record : records) {
      String was = (String) before.get(record.Id).get('Name');
      String now = (String) record.get('Name');
      if (String.isBlank(was) || same(was, now)) {
        continue;
      }
      List<String> kept = new List<String>{ was.trim() };
      String earlier = (String) record.get(field);
      List<String> names = String.isBlank(earlier)
        ? new List<String>()
        : earlier.split('\n');
      for (String name : names) {
        Boolean room = kept.size() < MOST;
        if (room && !same(name, now) && !has(kept, name)) {
          kept.add(name.trim());
        }
      }
      record.put(field, String.join(kept, '\n'));
    }
  }

  /**
   * The one answer to "was this renamed?" (INGEST-2.22 for files and lists, API-4.9 for outside
   * systems): of these records (activities, divisions or groups), the one a person renamed from
   * this name, or null. Names match as imports match them, capitals, spacing and punctuation aside
   * (IncomingBatch.fold, the import screens' foldName). A name one of them is called now is no
   * rename (INGEST-2.22: only when the camp has nothing called that now). Should two have had it,
   * the one that had it most recently; then the first by name, then by Id, so the same records
   * always give the same.
   */
  public static SObject renamedFrom(String name, List<SObject> records) {
    String key = IncomingBatch.fold(name);
    if (String.isBlank(key) || calledNow(key, records)) {
      return null;
    }
    SObject found;
    Integer foundAt;
    for (SObject record : records) {
      Integer at = positionOf(key, record);
      Boolean newer = at != null && (found == null || at < foundAt);
      if (newer || (at != null && at == foundAt && before(record, found))) {
        found = record;
        foundAt = at;
      }
    }
    return found;
  }

  /** Whether one of the records is called this (folded) name now. */
  private static Boolean calledNow(String key, List<SObject> records) {
    for (SObject record : records) {
      if (IncomingBatch.fold((String) record.get('Name')) == key) {
        return true;
      }
    }
    return false;
  }

  /** Where this name is among the record's former names (0 the newest), or null. */
  private static Integer positionOf(String key, SObject record) {
    String kept = (String) record.get(FIELDS.get(record.getSObjectType()));
    List<String> names = String.isBlank(kept)
      ? new List<String>()
      : kept.split('\n');
    for (Integer i = 0; i < names.size(); i++) {
      if (IncomingBatch.fold(names[i]) == key) {
        return i;
      }
    }
    return null;
  }

  /** Between two that had it as recently: the first by name, then by Id. */
  private static Boolean before(SObject record, SObject other) {
    String name = (String) record.get('Name');
    String otherName = (String) other.get('Name');
    if (name != otherName) {
      return name.compareTo(otherName) < 0;
    }
    return String.valueOf(record.Id).compareTo(String.valueOf(other.Id)) < 0;
  }

  private static Boolean same(String a, String b) {
    return String.isNotBlank(a) &&
      String.isNotBlank(b) &&
      a.normalizeSpace().equalsIgnoreCase(b.normalizeSpace());
  }

  private static Boolean has(List<String> names, String name) {
    for (String each : names) {
      if (same(each, name)) {
        return true;
      }
    }
    return String.isBlank(name);
  }
}
