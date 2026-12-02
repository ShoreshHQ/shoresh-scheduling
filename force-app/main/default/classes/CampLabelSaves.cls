/**
 * Who may change a camp's words, and saving them, for CampLabels (moved out to keep it within
 * Code Analyzer's limits; word walk W1). The one save of camp words: the Camp words screen, the
 * AI's change_camp_words and a worksheet's Camp words sheet all come here (CORE-6.27, CORE-6.28).
 * Nothing overwritten unseen (CORE-6.26): each word sent carries what it showed when the person
 * saw it (TermLabel.seen, "Bunk / Bunks"), and with the camp's words locked, a word someone else
 * changed since is refused, nothing saved, naming what it is now (CampWordsSeen). Each word's
 * record is the one the camp holds for its term now, never an Id the screen kept (CampWordRecords,
 * CORE-1.37).
 */
public with sharing class CampLabelSaves {
  /** A word someone else changed since it was seen: nothing was saved. */
  public class ChangedException extends ChangedSinceException {
    /** Shoresh's own word for each one changed ("Group"), in the order sent. */
    public List<String> words = new List<String>();
  }

  /** What a save of camp words writes: new words, changed words, and words put back. */
  public class Changes {
    public List<CampLabel__c> added = new List<CampLabel__c>();
    public List<CampLabel__c> changed = new List<CampLabel__c>();
    /** The words removed, as they were (term and words), so Undo can put them back. */
    public List<CampLabel__c> removed = new List<CampLabel__c>();
  }

  /**
   * Why this person cannot change a camp's labels, or null when they can. Anyone with the
   * Shoresh Scheduler permission set can (Greg, 2026-10-15), unless an admin has narrowed
   * access to camp records. Short, in the desktop's words ("Only an admin can ...", e.g.
   * TiersScreen.jsx); no Salesforce machinery named.
   */
  public static String whyCannotEdit(Id campId) {
    Schema.DescribeSObjectResult labels = Schema.sObjectType.CampLabel__c;
    if (
      !labels.isCreateable() ||
      !labels.isUpdateable() ||
      !labels.isDeletable()
    ) {
      return 'Only an admin can change camp words.';
    }
    List<UserRecordAccess> access = [
      SELECT RecordId, HasEditAccess
      FROM UserRecordAccess
      WHERE UserId = :UserInfo.getUserId() AND RecordId = :campId
      WITH SYSTEM_MODE
    ];
    if (access.isEmpty() || !access[0].HasEditAccess) {
      return 'You can\'t edit this camp, so its words are view only.';
    }
    return null;
  }

  /**
   * Saves the words sent, all or none, and answers the camp's words as they are now. A term
   * with both words blank, or with exactly the model term's words, goes back to the model term.
   */
  public static List<CampLabels.TermLabel> save(
    Id campId,
    List<CampLabels.TermLabel> rows
  ) {
    Savepoint beforeSave = Database.setSavepoint();
    try {
      Changes changes = checked(campId, rows);
      List<CampLabel__c> toSave = new List<CampLabel__c>(changes.added);
      toSave.addAll(changes.changed);
      Database.delete(changes.removed, true, AccessLevel.USER_MODE);
      UserModeWrites.save(toSave);
      CampLabels.forget();
    } catch (Exception e) {
      Database.rollback(beforeSave);
      throw e;
    }
    return CampLabels.forCamp(campId).all();
  }

  /**
   * Who may, then, with the camp and its words locked until the request ends, each word sent
   * compared with what it showed when seen; then what saving them writes (the caller writes it).
   */
  public static Changes checked(Id campId, List<CampLabels.TermLabel> rows) {
    String why = whyCannotEdit(campId);
    if (why != null) {
      throw new CampLabels.LabelException(why);
    }
    List<CampLabels.TermLabel> sent = rows == null
      ? new List<CampLabels.TermLabel>()
      : rows;
    CampWordRecords records = new CampWordRecords(campId);
    CampWordsSeen.refuseChanged(sent, records.now);
    return records.changesOf(sent);
  }

  /** A word as the screens show it: "Bunk / Bunks". */
  public static String shown(CampLabels.TermLabel row) {
    return row.singular + ' / ' + row.plural;
  }
}
