/**
 * Undo, part one: removes the records an import created, children first, keeping any edited
 * since (a field no longer holds what the import wrote) or still in use (something not made by
 * the import is inside it or points at it).
 */
public with sharing class ImportUndoDeletes {
  // Which kinds go in which order, which are decided first and which go with their item: each
  // kind's description says (ImportFields.kinds, children first).
  private ImportUndo.Result result;
  private ImportUndoCount count;
  private Set<Id> createdIds = new Set<Id>();
  // Records the import made that this Undo keeps (edited since, or in use).
  private Set<Id> keptIds = new Set<Id>();
  // What a special day this Undo keeps uses (its groups, activities, places): kept with it, by
  // the special day's name.
  private Map<Id, String> usedByKeptDays = new Map<Id, String>();

  // What later imports from another source changed (API-2.6): theirs too now, so kept.
  private ImportUndoLater later;
  private ImportUndoBuiltWeeks builtWeeks;

  public ImportUndoDeletes(
    ImportUndo.Result result,
    ImportUndoLater later,
    Id seasonId
  ) {
    this.result = result;
    this.later = later;
    this.builtWeeks = new ImportUndoBuiltWeeks(seasonId, createdIds);
  }

  public void run(Map<String, Object> created) {
    collectCreated(created);
    count = new ImportUndoCount(createdIds);
    // Who-can-do-it rows and weeks off are not removed on their own: they go with their item. An
    // item kept (edited since, or in use) keeps who it covers and the weeks it is off, so items
    // are decided (in Undo's order, as a kept one can hold another) before those rows are removed.
    Map<String, List<SObject>> decided = new Map<String, List<SObject>>();
    for (ImportKind kind : ImportFields.kinds()) {
      String term = kind.term;
      if (kind.undo == ImportKind.UndoRole.ITEM && created.containsKey(term)) {
        decided.put(
          term,
          decide(term, (Map<String, Object>) created.get(term))
        );
      }
    }
    for (ImportKind kind : ImportFields.kinds()) {
      String term = kind.term;
      // A kind inside another (who can do an activity, a linked choice's periods) goes with it.
      if (
        !created.containsKey(term) ||
        kind.undo == ImportKind.UndoRole.WITH_PARENT
      ) {
        continue;
      }
      List<SObject> toDelete = decided.containsKey(term)
        ? decided.get(term)
        : decide(term, (Map<String, Object>) created.get(term));
      deleteAll(
        term,
        withoutKeptItems(
          term,
          ImportUndoSpecialDays.withoutKept(term, toDelete, keptIds)
        )
      );
    }
  }

  /**
   * Every record the import made. Only kinds an import makes, each holding only its own records:
   * an Id here counts as made by the import, so a hand-edited record can't make Undo remove
   * something else.
   */
  private void collectCreated(Map<String, Object> created) {
    for (String term : created.keySet()) {
      Schema.SObjectType type = ImportFields.ofTerm(term);
      for (
        Object row : (List<Object>) ((Map<String, Object>) created.get(term))
          .get('rows')
      ) {
        Object recordId = ((List<Object>) row)[0];
        if (ImportFields.ofRecord(recordId) != type) {
          throw ImportFields.unreadableLog();
        }
        createdIds.add((Id) (String) recordId);
      }
    }
  }

  /**
   * Coverage rows, weeks off and boxes of When it runs of an item this Undo keeps: kept with it,
   * unnamed.
   */
  private List<SObject> withoutKeptItems(String term, List<SObject> rows) {
    // Nothing kept, nothing to keep with it: no query.
    if (
      ImportFields.ofKind(term).undo != ImportKind.UndoRole.WITH_ITEM ||
      keptIds.isEmpty()
    ) {
      return rows;
    }
    Set<Id> ids = new Map<Id, SObject>(rows).keySet();
    Set<Id> kept = ImportUndoKeptRows.keptWith(term, ids, keptIds);
    // Kept rows are no longer the import's, so a week the import added keeps them too.
    createdIds.removeAll(kept);
    keptIds.addAll(kept);
    List<SObject> result = new List<SObject>();
    for (SObject record : rows) {
      if (!kept.contains(record.Id)) {
        result.add(record);
      }
    }
    return result;
  }

  /** The records of one kind to delete; those edited since or holding others are kept. */
  private List<SObject> decide(String term, Map<String, Object> kind) {
    List<List<String>> fieldsets = new List<List<String>>();
    Set<String> fields = new Set<String>();
    for (Object fieldset : (List<Object>) kind.get('fieldsets')) {
      List<String> names = new List<String>();
      for (Object name : (List<Object>) fieldset) {
        names.add((String) name);
      }
      fieldsets.add(names);
      fields.addAll(names);
    }
    Map<Id, List<Object>> rows = new Map<Id, List<Object>>();
    for (Object row : (List<Object>) kind.get('rows')) {
      rows.put((Id) (String) ((List<Object>) row)[0], (List<Object>) row);
    }
    // What is inside each is read along with its values: one query.
    Map<Id, SObject> now = valuesAndInside(term, fields, rows.keySet());
    result.removed += count.goneHolders(rows.keySet(), now.keySet());
    Set<Id> holding = holdingOthers(
      now.values(),
      ImportUndoHolders.subqueries(term).keySet()
    );
    // A special day whose schedule the director saved since holds their work: kept.
    holding.addAll(ImportUndoSpecialDays.revised(term, now.keySet()));
    usedByKeptDays.putAll(ImportUndoSpecialDays.usedBy(keptIds, now.keySet()));
    holding.addAll(usedByKeptDays.keySet());
    // INGEST-5.10: a week built, locked, placed by hand or published since is using it: kept.
    holding.addAll(builtWeeks.usedAmong(now.keySet()));
    List<SObject> toDelete = new List<SObject>();
    for (SObject record : now.values()) {
      List<Object> row = rows.get(record.Id);
      List<String> written = fieldsets[(Integer) row[1]];
      if (later.edited(record, written, (String) row[2])) {
        keep(record, result.keptEdited);
      } else if (holding.contains(record.Id)) {
        keep(record, result.keptInUse);
      } else {
        toDelete.add(record);
      }
    }
    return toDelete;
  }

  /** A record kept is no longer the import's: whatever it is inside is kept too. */
  private void keep(SObject record, List<String> names) {
    createdIds.remove(record.Id);
    keptIds.add(record.Id);
    names.add(
      ImportUndoSpecialDays.named(
        ImportFields.nameOf(record),
        usedByKeptDays.get(record.Id)
      )
    );
  }

  /**
   * The records, with the fields the log names (ImportUndoValues.read's columns) and one of what
   * is inside each that the import did not make, in user mode. Object, field and relationship
   * names come from the platform.
   */
  private Map<Id, SObject> valuesAndInside(
    String term,
    Set<String> fields,
    Set<Id> ids
  ) {
    Schema.SObjectType type = ImportFields.ofTerm(term);
    List<String> selected = ImportUndoValues.columns(type, fields);
    selected.addAll(ImportUndoHolders.subqueries(term).values());
    return new Map<Id, SObject>(
      Database.queryWithBinds(
        'SELECT Id, ' +
          String.join(selected, ', ') +
          ' FROM ' +
          ShoreshSchema.queryName(type) +
          ' WHERE Id IN :ids',
        new Map<String, Object>{ 'ids' => ids, 'createdIds' => createdIds },
        AccessLevel.USER_MODE
      )
    );
  }

  /** Records with something inside them the import did not make, as read with their values. */
  private static Set<Id> holdingOthers(
    List<SObject> records,
    Set<String> relationships
  ) {
    Set<Id> result = new Set<Id>();
    for (SObject record : records) {
      for (String relationship : relationships) {
        // An empty sub-query reads as null, not an empty list.
        if (record.getSObjects(relationship)?.isEmpty() == false) {
          result.add(record.Id);
        }
      }
    }
    return result;
  }

  /**
   * Deletes what it can. A record something still points at is kept, by name; any other refusal
   * (a rule, a permission) stops the whole Undo with its reason, so nothing is half undone.
   */
  private void deleteAll(String term, List<SObject> records) {
    List<Database.DeleteResult> outcomes = Database.delete(
      records,
      false,
      AccessLevel.USER_MODE
    );
    for (Integer i = 0; i < outcomes.size(); i++) {
      if (outcomes[i].isSuccess()) {
        result.removed += ImportUndoCount.each(term);
        continue;
      }
      Database.Error error = outcomes[i].getErrors()[0];
      if (error.getStatusCode() != StatusCode.DELETE_FAILED) {
        throw ImportUndo.refused(
          ImportFields.nameOf(records[i]),
          'couldn\'t remove it',
          error
        );
      }
      keep(records[i], result.keptInUse);
    }
  }
}
