/**
 * What keeps a record an import made, for Undo (ImportUndoDeletes): anything not made by the
 * import, or kept by this Undo, inside it or pointing at it through a link that would quietly
 * clear. Each kind's check is a sub-query read with its values.
 */
public with sharing class ImportUndoHolders {
  /**
   * What keeps a kind (its description's keptBy, ImportKind), by its relationship name from the
   * platform, each with the sub-query that finds one there the import did not make (bound as
   * createdIds by the query it goes in): none for a kind nothing keeps.
   */
  public static Map<String, String> subqueries(String term) {
    Map<String, String> result = new Map<String, String>();
    Schema.SObjectType type = ImportFields.ofTerm(term);
    for (Schema.SObjectField child : keepingLinks(term, type)) {
      String relationship = ShoreshSchema.childRelationship(type, child);
      result.put(
        relationship,
        '(SELECT Id FROM ' +
          relationship +
          ' WHERE Id NOT IN :createdIds LIMIT 1)'
      );
    }
    return result;
  }

  /**
   * The links into a kind that keep it: none for a kind nothing keeps; otherwise what is inside
   * it (its master-detail children), then the links its description names.
   */
  private static List<Schema.SObjectField> keepingLinks(
    String term,
    Schema.SObjectType type
  ) {
    List<Schema.SObjectField> links = new List<Schema.SObjectField>();
    List<Schema.SObjectField> keptBy = ImportFields.ofKind(term).keptBy;
    if (keptBy != null) {
      links.addAll(SeasonRecords.inside(type).values());
      links.addAll(keptBy);
    }
    return links;
  }
}
