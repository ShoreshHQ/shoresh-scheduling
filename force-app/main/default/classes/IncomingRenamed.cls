/**
 * A name an outside system sends for a division, group or activity a person has since renamed
 * (API-4.9): found among the names each record had before (FormerNames, the same answer the
 * import screens use, INGEST-2.22), inside what it belongs to, so the old name isn't taken for a
 * new record. Nothing is added; it is said, and a person is asked on Roots.
 */
public with sharing class IncomingRenamed {
  private IncomingBatch batch;
  private IncomingNamedPlan.Kind kind;

  public IncomingRenamed(IncomingBatch batch, IncomingNamedPlan.Kind kind) {
    this.batch = batch;
    this.kind = kind;
  }

  /** Whether this name is one a person renamed since: if so nothing is added, and it is said. */
  public Boolean stopped(Integer index, String name, Id parentId) {
    SObject person = FormerNames.renamedFrom(name, inParent(parentId));
    if (person == null) {
      return false;
    }
    batch.unchanged(
      index,
      'A person renamed "' +
        name.left(80) +
        '" to "' +
        person.get('Name') +
        '" in Shoresh. It was not added again; a person is asked on Roots.'
    );
    batch.ask(
      kind.term.toLowerCase() + '|renamed|' + person.Id,
      batch.labels.singular(kind.term) +
        ' "' +
        person.get('Name') +
        '" is still called "' +
        name.left(80) +
        '" in ' +
        String.join(new List<String>(batch.systems), ', ') +
        '. Use one name in both so they agree.'
    );
    return true;
  }

  /** The season's records of this kind in what it belongs to (all of them for an activity). */
  private List<SObject> inParent(Id parentId) {
    List<SObject> result = new List<SObject>();
    for (List<SObject> named : kind.existing.values()) {
      for (SObject record : named) {
        if (
          kind.parentLink == null ||
          record.get(kind.parentLink) == parentId
        ) {
          result.add(record);
        }
      }
    }
    return result;
  }
}
