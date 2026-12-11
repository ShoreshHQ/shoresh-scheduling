/**
 * For tests: each existing record a plan changes, with what each field and link it writes holds
 * now, in the plan's own form, as a review read just before would show it (CORE-6.29), unless the
 * test said otherwise. One query per kind.
 */
@IsTest
public class ImportTestSeen {
  /** records: a plan's records (a list of entries). */
  public static void fill(Object records) {
    if (!(records instanceof List<Object>)) {
      return;
    }
    List<Map<String, Object>> changing = new List<Map<String, Object>>();
    for (Object each : (List<Object>) records) {
      if (needsSeen((Map<String, Object>) each)) {
        changing.add((Map<String, Object>) each);
      }
    }
    Map<Id, SObject> now = readNow(changing);
    for (Map<String, Object> record : changing) {
      record.put(
        'seen',
        seenOf(record, now.get((Id) (String) record.get('id')))
      );
    }
  }

  /** The records as they are now, with every field the entries write, one query per kind. */
  private static Map<Id, SObject> readNow(List<Map<String, Object>> changing) {
    Map<Schema.SObjectType, Set<String>> columns = new Map<Schema.SObjectType, Set<String>>();
    Map<Schema.SObjectType, Set<Id>> ids = new Map<Schema.SObjectType, Set<Id>>();
    for (Map<String, Object> record : changing) {
      Id recordId = (Id) (String) record.get('id');
      Schema.SObjectType kind = recordId.getSObjectType();
      if (!ids.containsKey(kind)) {
        ids.put(kind, new Set<Id>());
        columns.put(kind, new Set<String>{ 'Id' });
      }
      ids.get(kind).add(recordId);
      columns.get(kind).addAll(queryNames(kind, writtenNames(record)));
    }
    Map<Id, SObject> now = new Map<Id, SObject>();
    for (Schema.SObjectType kind : ids.keySet()) {
      now.putAll(readKind(kind, ids.get(kind), columns.get(kind)));
    }
    return now;
  }

  private static Set<String> queryNames(
    Schema.SObjectType kind,
    Set<String> names
  ) {
    Set<String> result = new Set<String>();
    for (String name : names) {
      Schema.SObjectField field = PackageSchema.field(kind, name);
      if (field != null) {
        result.add(PackageSchema.queryName(field));
      }
    }
    return result;
  }

  private static List<SObject> readKind(
    Schema.SObjectType kind,
    Set<Id> wanted,
    Set<String> columns
  ) {
    return Database.queryWithBinds(
      'SELECT ' +
        String.join(new List<String>(columns), ', ') +
        ' FROM ' +
        PackageSchema.queryName(kind) +
        ' WHERE Id IN :wanted',
      new Map<String, Object>{ 'wanted' => wanted },
      AccessLevel.SYSTEM_MODE
    );
  }

  private static Boolean needsSeen(Map<String, Object> record) {
    return record.get('id') != null &&
      !record.containsKey('seen') &&
      record.get('remove') != true;
  }

  private static Set<String> writtenNames(Map<String, Object> record) {
    Set<String> names = new Set<String>();
    names.addAll(partOf(record, 'fields').keySet());
    names.addAll(partOf(record, 'refs').keySet());
    return names;
  }

  private static Map<String, Object> partOf(
    Map<String, Object> record,
    String part
  ) {
    Object given = record.get(part);
    return given instanceof Map<String, Object>
      ? (Map<String, Object>) given
      : new Map<String, Object>();
  }

  /** What the record holds now for each name the entry writes, as plain plan values. */
  private static Map<String, Object> seenOf(
    Map<String, Object> record,
    SObject now
  ) {
    Map<String, Object> seen = new Map<String, Object>();
    for (String part : new List<String>{ 'fields', 'refs' }) {
      Map<String, Object> values = new Map<String, Object>();
      for (String name : partOf(record, part).keySet()) {
        Schema.SObjectField field = now == null
          ? null
          : PackageSchema.field(now.getSObjectType(), name);
        if (field != null) {
          values.put(name, ImportUndoValues.plain(now.get(field)));
        }
      }
      seen.put(part, values);
    }
    return seen;
  }
}
