/**
 * What division, group and activity do with each record (IncomingDivision, IncomingGroup,
 * IncomingActivity; docs/protocol/api.md). Each is found by its name as every name is found
 * (FoundByName: spelled exactly so, else reading the same, capitals, spacing and punctuation
 * aside) inside what it belongs to (a division in its program, a group in its division, an
 * activity in the season), among what a screen shows: never a holding "No division" record
 * (DIV-1.1, API-4.12). One Shoresh doesn't have is added; one it
 * has is left as it is (API-2.3: a camp's own setup is never changed from outside). One the other
 * system puts somewhere else than Shoresh has it is a question for a person (API-4.1, 6.1),
 * never moved. Nothing is deleted.
 */
public with sharing class IncomingNamedPlan {
  private IncomingBatch batch;
  private Kind kind;
  private Set<String> seen = new Set<String>();
  private IncomingRenamed renamed;
  // The parents' names folded once, for every record's lookup.
  private FoldedNames parentsFolded;

  /** One kind: its term, what it belongs to, and what the season has (all read in user mode). */
  public class Kind {
    public String term;
    public String nameField;
    // What it belongs to (null for an activity, which belongs to the season).
    public String parentTerm;
    public String parentField;
    public Schema.SObjectField parentLink;
    // Where a new one goes in its list (none for an activity), and the season's field (activity).
    public Schema.SObjectField sortField;
    public Schema.SObjectField seasonField;
    // A group needs its required availability; other kinds take only their name and place.
    public Boolean loadDefaults = false;
    // The parents' names and Ids, in the same order, to find one as every name is found.
    public List<String> parentNames = new List<String>();
    public List<Id> parentIds = new List<Id>();
    // What the season has: folded name -> [record], and each record's parent.
    public Map<String, List<SObject>> existing = new Map<String, List<SObject>>();
    public Map<Id, Integer> siblings = new Map<Id, Integer>();
  }

  /** One record as sent: its name and the name of what it belongs to. */
  public class Named {
    public String name;
    public String parent;
  }

  public IncomingNamedPlan(IncomingBatch batch, Kind kind) {
    this.batch = batch;
    this.kind = kind;
  }

  /** Adds what each holds; parent of each existing record by its link field. */
  public static void have(Kind kind, List<SObject> records) {
    for (SObject record : records) {
      String key = IncomingBatch.fold((String) record.get('Name'));
      if (!kind.existing.containsKey(key)) {
        kind.existing.put(key, new List<SObject>());
      }
      kind.existing.get(key).add(record);
      Id parent = kind.parentLink == null
        ? null
        : (Id) record.get(kind.parentLink);
      Integer count = kind.siblings.get(parent);
      kind.siblings.put(parent, (count ?? 0) + 1);
    }
  }

  public static void parent(Kind kind, Id parentId, String name) {
    kind.parentNames.add(name);
    kind.parentIds.add(parentId);
  }

  public void plan(List<Named> records) {
    parentsFolded = new FoldedNames(kind.parentNames);
    for (Integer i = 0; i < records.size(); i++) {
      if (batch.open(i)) {
        planOne(i, records[i]);
      }
    }
  }

  private void planOne(Integer i, Named record) {
    if (String.isBlank(record.name)) {
      batch.problem(i, 'Say its name (' + kind.nameField + ').');
      return;
    }
    Id parentId = parentOf(i, record);
    if (kind.parentLink != null && parentId == null) {
      return;
    }
    String key = IncomingBatch.fold(record.name);
    // What reads as the name, looked for in what it belongs to first (one there is the one sent,
    // whatever its spelling); only elsewhere does the one spelled exactly so win (FoundByName).
    List<SObject> named = kind.existing.get(key);
    if (named == null && !seen.add(key + '|' + parentId)) {
      batch.unchanged(i, 'Already earlier in this batch.');
    } else if (named == null) {
      addUnlessRenamed(i, record, parentId);
    } else if (inParent(named, parentId)) {
      batch.unchanged(i, 'Already in Shoresh.');
    } else {
      elsewhere(i, record, spelledSo(named, record.name)[0]);
    }
  }

  /** A new name, unless it is the one a person renamed since (API-4.9). */
  private void addUnlessRenamed(Integer i, Named record, Id parentId) {
    if (renamed == null) {
      renamed = new IncomingRenamed(batch, kind);
    }
    if (!renamed.stopped(i, record.name, parentId)) {
      add(i, record, parentId);
    }
  }

  /** Of the records that read as name, the ones spelled exactly so when any is (FoundByName). */
  private static List<SObject> spelledSo(List<SObject> alike, String name) {
    List<SObject> found = FoundByName.called(alike, name.normalizeSpace());
    return found.isEmpty() ? alike : found;
  }

  /** What it belongs to: the one named, or the only one; null with a problem said. */
  private Id parentOf(Integer i, Named record) {
    if (kind.parentLink == null) {
      return null;
    }
    String word = batch.labels.singularInSentence(kind.parentTerm);
    if (String.isBlank(record.parent)) {
      // The only place, unless that is "No division" (a group then is asked which).
      if (kind.parentIds.size() == 1 && kind.parentIds[0] != null) {
        return kind.parentIds[0];
      }
      batch.problem(i, 'Say which ' + word + ' (' + kind.parentField + ').');
      return null;
    }
    // As every name is found (FoundByName): two found are asked about naming each.
    List<Integer> found = parentsFolded.called(record.parent.normalizeSpace());
    if (found.size() == 1) {
      return kind.parentIds[found[0]];
    }
    batch.problem(
      i,
      found.isEmpty()
        ? 'There is no ' +
          word +
          ' called "' +
          record.parent.left(80) +
          '" in this season.'
        : AgentRefusal.withFix(
            FoundByName.sameNameSaid(
                FoldedNames.namesAt(kind.parentNames, found),
                batch.labels.pluralInSentence(kind.parentTerm)
              )
              .removeEnd(' Nothing was changed.'),
            'Rename one in Shoresh, then send this again.'
          )
    );
    return null;
  }

  private Boolean inParent(List<SObject> named, Id parentId) {
    for (SObject record : named) {
      if (kind.parentLink == null || record.get(kind.parentLink) == parentId) {
        return true;
      }
    }
    return false;
  }

  private void add(Integer i, Named record, Id parentId) {
    Schema.SObjectType type = ImportFields.ofTerm(kind.term);
    // A new group gets the camp's usual availability, as on the setup screen.
    SObject row = type.newSObject(null, kind.loadDefaults);
    row.put('Name', record.name.trim().left(80));
    if (kind.parentLink != null) {
      row.put(kind.parentLink, parentId);
    } else {
      row.put(kind.seasonField, batch.season.Id);
    }
    if (kind.sortField != null) {
      Integer count = kind.siblings.get(parentId);
      count = (count ?? 0) + 1;
      row.put(kind.sortField, count);
      kind.siblings.put(parentId, count);
    }
    batch.save(i, row, 'Added.');
  }

  /** Shoresh has it in another place than the other system says: asked, never moved. */
  private void elsewhere(Integer i, Named record, SObject saved) {
    String word = batch.labels.singularInSentence(kind.parentTerm);
    String what = batch.labels.singular(kind.term);
    batch.unchanged(
      i,
      'Shoresh has this in another ' +
        word +
        '. It was not moved; a person is asked on Roots.'
    );
    batch.ask(
      kind.term.toLowerCase() + '|' + saved.Id,
      what +
        ' "' +
        saved.get('Name') +
        '" is in another ' +
        word +
        ' in Shoresh than in ' +
        String.join(new List<String>(batch.systems), ', ') +
        (String.isBlank(record.parent)
          ? ''
          : ' ("' + record.parent.left(80) + '")') +
        '. Move it in Shoresh or in the other system so they agree.'
    );
  }
}
