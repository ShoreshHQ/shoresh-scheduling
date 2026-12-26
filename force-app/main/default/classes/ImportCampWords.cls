/**
 * A camp workbook's camp words (slice 4c part D): each one the director chose to change, saved by
 * the camp words' one save (CampLabelSaves, CORE-6.28): only while it is still what the review
 * showed (CORE-6.26), and as the Camp words screen saves it, a following word typed back to its
 * standard word kept as the camp's own (CORE-1.34) and Shoresh's own word no camp word at all.
 * All logged so Undo puts them back.
 */
public with sharing class ImportCampWords {
  private ImportWriter writer;
  private Id campId;

  public ImportCampWords(ImportWriter writer, Id campId) {
    this.writer = writer;
    this.campId = campId;
  }

  /** entries: [{ term, fields: { Singular__c, Plural__c }, seen: "Bunk / Bunks" }]. */
  public void save(List<ImportPlan.Entry> entries) {
    if (entries.isEmpty()) {
      return;
    }
    String why = CampLabelSaves.whyCannotEdit(campId);
    if (why != null) {
      throw new SchedulingException(why);
    }
    // Camp words are the camp's, shared by its seasons: two seasons' imports take turns.
    ImportUndo.lockCamp(campId);
    CampLabelSaves.Changes changes = CampLabelSaves.checked(
      campId,
      rowsOf(entries, terms())
    );
    writer.writeTracked('CampLabel', changes.added, changes.changed);
    for (CampLabel__c label : changes.removed) {
      writer.logWordOff(label);
    }
    Database.delete(changes.removed, AccessLevel.USER_MODE);
    CampLabels.forget();
  }

  private static Set<String> terms() {
    Set<String> result = new Set<String>();
    for (CampLabels.TermLabel label : CampLabels.modelTermsOnly().all()) {
      result.add(label.term);
    }
    return result;
  }

  /** Each entry as a word for one of Shoresh's terms, once each, never blank. */
  private static List<CampLabels.TermLabel> rowsOf(
    List<ImportPlan.Entry> entries,
    Set<String> terms
  ) {
    List<CampLabels.TermLabel> result = new List<CampLabels.TermLabel>();
    Set<String> seen = new Set<String>();
    for (ImportPlan.Entry entry : entries) {
      String term = entry.text('term');
      Map<Schema.SObjectField, Object> fields = wordsOf(entry);
      if (!terms.contains(term) || !seen.add(term) || fields.size() != 2) {
        throw ImportListSaves.unreadable();
      }
      CampLabels.TermLabel row = new CampLabels.TermLabel();
      row.term = term;
      row.singular = ImportWorkbookExtras.word(
        fields.get(CampLabel__c.Singular__c)
      );
      row.plural = ImportWorkbookExtras.word(
        fields.get(CampLabel__c.Plural__c)
      );
      row.seen = entry.text('seen');
      result.add(row);
    }
    return result;
  }

  /**
   * An entry's singular and plural, by field: the screen names them as fields (with the
   * package's prefix once it has one). Anything else is refused.
   */
  private static Map<Schema.SObjectField, Object> wordsOf(
    ImportPlan.Entry entry
  ) {
    Map<String, Object> given = entry.valuesOf('fields');
    Map<Schema.SObjectField, Object> result = new Map<Schema.SObjectField, Object>();
    for (String name : given.keySet()) {
      Schema.SObjectField field = PackageSchema.field(
        CampLabel__c.SObjectType,
        name
      );
      if (
        (field != CampLabel__c.Singular__c &&
        field != CampLabel__c.Plural__c) || result.containsKey(field)
      ) {
        throw ImportListSaves.unreadable();
      }
      result.put(field, given.get(name));
    }
    return result;
  }
}
