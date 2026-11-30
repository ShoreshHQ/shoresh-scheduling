/**
 * The objects and fields an import may write, looked up from their one description per kind
 * (ImportKind; architecture review 2026-11-30, #1). The fields are the only names Undo takes from
 * an import's record (slice 4c part D, after the security review). Import__c's Created__c and
 * Changed__c are text a scheduler can edit, so Undo never puts an object or field name from them
 * into a query or a write unless it is listed there.
 *
 * Fields are the platform's own references, never names: a name read from a log (bare, as logs
 * keep them, or with the package's namespace prefix) is turned into its field first
 * (ShoreshSchema), then checked against these lists. SeasonRecordsTest checks that every object
 * listed is in a season (or is the season, or the camp's words).
 */
public with sharing class ImportFields {
  // Built on first use, in Undo's order (children first).
  private static List<ImportKind> allKinds;
  private static Map<String, ImportKind> byTerm;
  private static Map<Schema.SObjectType, ImportKind> byType;

  /** Every kind, in the order Undo removes them (children first). */
  public static List<ImportKind> kinds() {
    if (allKinds == null) {
      allKinds = ImportKind.described();
      byTerm = new Map<String, ImportKind>();
      byType = new Map<Schema.SObjectType, ImportKind>();
      for (ImportKind kind : allKinds) {
        if (kind.stamp == null) {
          // Every kind says which stamp sees it: Shoresh's own mistake otherwise.
          throw new IllegalArgumentException('No stamp for ' + kind.term);
        }
        byTerm.put(kind.term, kind);
        byType.put(kind.type, kind);
      }
    }
    return allKinds;
  }

  /** The kind an import's term names ("Group"), or the refusal. */
  public static ImportKind ofKind(String term) {
    kinds();
    ImportKind found = term == null ? null : byTerm.get(term);
    if (found == null) {
      throw unreadableLog();
    }
    return found;
  }

  /** The object an import's term names ("Group"), or the refusal. */
  public static Schema.SObjectType ofTerm(String term) {
    return ofKind(term).type;
  }

  /** An object's term ("Group" for Group__c), as ImportWriter counts and logs it. */
  public static String termOf(Schema.SObjectType type) {
    return kindOf(type).term;
  }

  /** The kind of an object imports write; anything else is Shoresh's own mistake. */
  public static ImportKind kindOf(Schema.SObjectType type) {
    kinds();
    ImportKind found = byType.get(type);
    if (found == null) {
      throw new IllegalArgumentException('Not a kind imports write: ' + type);
    }
    return found;
  }

  /** The object of a record an import wrote, or the refusal: never one an import doesn't write. */
  public static Schema.SObjectType ofRecord(Object recordId) {
    Id parsed;
    try {
      parsed = (Id) (String) recordId;
    } catch (Exception e) {
      throw unreadableLog();
    }
    Schema.SObjectType type = parsed == null ? null : parsed.getSObjectType();
    kinds();
    if (type == null || !byType.containsKey(type)) {
      throw unreadableLog();
    }
    return type;
  }

  /** The field a name from an import's record means, or the refusal: only fields imports write. */
  public static Schema.SObjectField field(
    Schema.SObjectType type,
    Object name
  ) {
    kinds();
    ImportKind kind = byType.get(type);
    Schema.SObjectField found = name instanceof String
      ? ShoreshSchema.field(type, (String) name)
      : null;
    if (kind == null || found == null || !kind.fields.contains(found)) {
      throw unreadableLog();
    }
    return found;
  }

  /** Refuses any field an import doesn't write on this object, or one named twice. */
  public static void check(Schema.SObjectType type, Set<String> names) {
    Set<Schema.SObjectField> seen = new Set<Schema.SObjectField>();
    for (String name : names) {
      if (!seen.add(field(type, name))) {
        throw unreadableLog();
      }
    }
  }

  /**
   * How Undo names a record it kept: a camp word by the word, an offering by its activity (its
   * own name is a number; ImportUndoValues.read reads the activity's), anything else by its name.
   */
  public static String nameOf(SObject record) {
    if (record.getSObjectType() == CampLabel__c.SObjectType) {
      return (String) record.get(CampLabel__c.Singular__c);
    }
    if (record.getSObjectType() == Offering__c.SObjectType) {
      SObject activity = record.getSObject(Offering__c.Activity__c);
      return activity == null ? null : (String) activity.get('Name');
    }
    return (String) record.get('Name');
  }

  /** The activity's name, as an offering is named (nameOf), for a query of offerings. */
  public static String offeringNameColumn() {
    return Offering__c.Activity__c.getDescribe().getRelationshipName() +
      '.Name';
  }

  public static ShoreshException unreadableLog() {
    return new ShoreshException(
      'Nothing was undone: this import\'s record can\'t be read.'
    );
  }
}
