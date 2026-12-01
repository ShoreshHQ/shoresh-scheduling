/**
 * The records a save of camp words writes (CampLabelSaves): the camp and its words locked until
 * the request ends, read as they are, and each word sent turned into the camp's own record for
 * its term, never an Id the screen kept (CORE-1.37), as CORE-1.34 says a following word saves.
 */
public with sharing class CampWordRecords {
  private Id campId;
  /** The camp's words as they are, once locked. */
  public CampLabels now { get; private set; }
  // Its words' records by term, as they are.
  private Map<String, CampLabel__c> held = new Map<String, CampLabel__c>();

  /** Locks the camp and its words: no one else's save of them can come between. */
  public CampWordRecords(Id campId) {
    this.campId = campId;
    List<Camp__c> camp = [
      SELECT Id
      FROM Camp__c
      WHERE Id = :campId
      WITH USER_MODE
      FOR UPDATE
    ];
    if (camp.isEmpty()) {
      throw new CampLabels.LabelException(
        'That camp was not found, or you do not have access to it.'
      );
    }
    for (CampLabel__c label : [
      SELECT Id, ModelTerm__c, Singular__c, Plural__c
      FROM CampLabel__c
      WHERE Camp__c = :campId
      WITH USER_MODE
      FOR UPDATE
    ]) {
      held.put(label.ModelTerm__c, label);
    }
    CampLabels.forget();
    now = CampLabels.forCamp(campId);
  }

  /** What saving the rows (already checked, CampWordsSeen) writes. */
  public CampLabelSaves.Changes changesOf(List<CampLabels.TermLabel> rows) {
    CampLabelSaves.Changes result = new CampLabelSaves.Changes();
    for (CampLabels.TermLabel row : rows) {
      CampLabel__c label = recordOf(row);
      if (label == null) {
        if (row.labelId != null) {
          result.removed.add(held.get(row.term));
        }
      } else if (label.Id == null) {
        result.added.add(label);
      } else {
        result.changed.add(label);
      }
    }
    return result;
  }

  /**
   * CORE-1.34: a word that follows a camp word (Elective set once Elective is "Chug") stays
   * following while it is left as shown or blank; its standard word typed in is the camp's
   * choice and is kept as its own. Every other word: TermLabel.toRecord.
   */
  private CampLabel__c recordOf(CampLabels.TermLabel row) {
    if (row.labelId != null || !now.follows(row.term)) {
      return row.toRecord(campId);
    }
    String typed = String.isBlank(row.singular) ? '' : row.singular.trim();
    if (typed != row.modelSingular) {
      return typed == '' ||
        typed == now.singular(row.term)
        ? null
        : row.toRecord(campId);
    }
    return new CampLabel__c(
      Camp__c = campId,
      ModelTerm__c = row.term,
      Singular__c = row.modelSingular,
      Plural__c = row.modelPlural
    );
  }
}
