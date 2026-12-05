/**
 * Every camp record in the test's org, every field, as text: two snapshots are equal only when
 * the camp is exactly as it was (docs/import/review.md INGEST-5.10). When each record was last
 * saved is left out (a record put back was saved again), and so are import logs, which record
 * what happened rather than the camp; everything else, Ids included, counts.
 * A few queries in all, with each kind's records inside their parent's.
 */
@IsTest
public class CampSnapshot {
  // When and by whom a record was last saved or looked at: not what it holds.
  private static final Set<String> NOT_HELD = new Set<String>{
    'LastModifiedDate',
    'LastModifiedById',
    'SystemModstamp',
    'LastViewedDate',
    'LastReferencedDate'
  };

  public static String of() {
    List<String> parts = new List<String>();
    // The season's records (SeasonRecords), each kind read inside the one it sits in.
    List<Schema.SObjectType> holders = new List<Schema.SObjectType>{
      Season__c.SObjectType
    };
    for (Integer i = 0; i < holders.size(); i++) {
      Map<Schema.SObjectType, Schema.SObjectField> inside = SeasonRecords.inside(
        holders[i]
      );
      if (!inside.isEmpty()) {
        parts.add(read(holders[i], inside));
        holders.addAll(inside.keySet());
      }
    }
    parts.add(
      read(
        Camp__c.SObjectType,
        new Map<Schema.SObjectType, Schema.SObjectField>{
          CampLabel__c.SObjectType => CampLabel__c.Camp__c
        }
      )
    );
    return String.join(parts, '\n');
  }

  /** Every record of a kind, every field, with its children of each kind given, by Id. */
  private static String read(
    Schema.SObjectType kind,
    Map<Schema.SObjectType, Schema.SObjectField> children
  ) {
    List<String> columns = new List<String>{ columnsOf(kind) };
    for (Schema.SObjectType child : children.keySet()) {
      columns.add(
        '(SELECT ' +
          columnsOf(child) +
          ' FROM ' +
          PackageSchema.childRelationship(kind, children.get(child)) +
          ' ORDER BY Id)'
      );
    }
    return JSON.serialize(
      Database.query(
        'SELECT ' +
          String.join(columns, ', ') +
          ' FROM ' +
          PackageSchema.queryName(kind) +
          ' ORDER BY Id',
        AccessLevel.SYSTEM_MODE
      )
    );
  }

  private static String columnsOf(Schema.SObjectType kind) {
    List<String> names = new List<String>();
    for (
      Schema.SObjectField field : kind.getDescribe().fields.getMap().values()
    ) {
      String name = field.getDescribe().getName();
      if (!NOT_HELD.contains(name)) {
        names.add(name);
      }
    }
    names.sort();
    return String.join(names, ', ');
  }
}
