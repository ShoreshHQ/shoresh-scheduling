/**
 * Undo's rows that go with their item (ImportUndoDeletes): who a recurring activity covers (and
 * who an elective set's time is for, ELECT-7.4), the weeks an item is off, the boxes of When it
 * runs an activity is off (ADR 0031 A7) and who leads it (piece B): each kind whose description
 * says it goes with its item (ImportFields), by the links it names. Of the rows an import made,
 * those whose item this Undo keeps are kept with it.
 */
public with sharing class ImportUndoKeptRows {
  /** Of these rows of one kind (term), the ones whose item is among keptIds. */
  public static Set<Id> keptWith(String term, Set<Id> ids, Set<Id> keptIds) {
    ImportKind kind = ImportFields.ofKind(term);
    List<String> naming = new List<String>();
    for (Schema.SObjectField link : kind.items) {
      naming.add(ShoreshSchema.queryName(link) + ' IN :keptIds');
    }
    if (naming.isEmpty()) {
      // Only a kind that goes with its item is asked: anything else is Shoresh's own mistake.
      throw new IllegalArgumentException('Not kept with an item: ' + term);
    }
    // Object and field names come from the platform's own references, never from the log.
    return new Map<Id, SObject>(
        Database.queryWithBinds(
          'SELECT Id FROM ' +
            ShoreshSchema.queryName(kind.type) +
            ' WHERE Id IN :ids AND (' +
            String.join(naming, ' OR ') +
            ')',
          new Map<String, Object>{ 'ids' => ids, 'keptIds' => keptIds },
          AccessLevel.USER_MODE
        )
      )
      .keySet();
  }
}
