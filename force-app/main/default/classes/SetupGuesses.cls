/**
 * Rules Shoresh guessed are marked for a look (Greg, build log decision 45; desktop
 * `src/utils/ruleProvenance.js`, `LocationsScreen.jsx` CapacityProvenanceDot, `GroupsScreen.jsx`
 * DivisionProvenanceDot; ADR 0006 §21). What Import last year worked out from the file rather
 * than read outright is remembered for the camp, where import answers are (ImportAnswer__c), with
 * the value it saved (SetupGuessValues), for that season only. The setup screens mark it until the
 * director says it looks right (SetupGuessConfirm) or changes it. As on the desktop, that is:
 * - a new activity's times a week ("often") and who can do it ("who");
 * - a new place's groups that fit ("fits");
 * - a new group's division ("division"), when only its file's name gave it;
 * - the periods of a linked choice a double period made ("periods", electives slice E9).
 *
 * A guess is about one field of one record, by the record's Id, so it follows the record through
 * a rename and is never another record's, however alike their names (MEMO-8.1). It is forgotten
 * when a person says it looks right (SetupGuessConfirm), and when the field changes, by any
 * path: this screen, Salesforce's record page, a list import, the AI, a merge (SetupGuessForget,
 * from the records' triggers). So a value a person confirmed or changed is never marked as
 * guessed again, even set back to what was guessed (MEMO-8.2, the desktop's "the last write was
 * the director's"). A record deleted keeps its guesses, but every read goes through the records
 * there are, so no mark or line shows for it; brought back (Undo of an import, the Recycle Bin),
 * it is marked as it was (MEMO-8.3).
 */
public with sharing class SetupGuesses {
  /** One field of one record still as Shoresh guessed it, for the setup screens. */
  public class Guess {
    @AuraEnabled
    public Id recordId;
    @AuraEnabled
    public String field;
    /** The value guessed, where the screen says it (a group's division). */
    @AuraEnabled
    public String value;
  }

  // ---------- an import's save ----------

  /**
   * After an import's save (ImportSetupSaves): its plan's "guessed" entries ({ key, fields }).
   * Only a record this save made is kept, so a value a person confirmed or changed is never
   * marked again by an import naming it (MEMO-8.2), and only fields that kind of record can have
   * guessed.
   */
  public static void rememberFromPlan(
    Id campId,
    ImportPlan plan,
    ImportWriter writer
  ) {
    Set<Id> made = madeBy(writer);
    Map<Id, Set<String>> fieldsOf = new Map<Id, Set<String>>();
    for (ImportPlan.Entry entry : plan.entries('guessed')) {
      Id recordId = writer.keys.of(entry.key());
      if (!made.contains(recordId)) {
        continue;
      }
      Set<String> fields = new Set<String>(entry.texts('fields'));
      fields.retainAll(SetupGuessValues.fieldsFor(recordId));
      if (!fields.isEmpty()) {
        fieldsOf.put(recordId, fields);
      }
    }
    SetupGuessRecords.remember(campId, fieldsOf);
  }

  /** The records this save made: each created row's Id, as kept for Undo (ImportWriter.created). */
  private static Set<Id> madeBy(ImportWriter writer) {
    Set<Id> result = new Set<Id>();
    for (Map<String, Object> ofKind : writer.created.values()) {
      for (Object row : (List<Object>) ofKind.get('rows')) {
        result.add((Id) ((List<Object>) row)[0]);
      }
    }
    return result;
  }

  // ---------- the setup screens ----------

  /**
   * The fields of the season's records Shoresh guessed that no one has looked at or changed
   * since. One query (the camp's guesses about these records); the rest comes from what the
   * setup screen already read.
   */
  public static List<Guess> forSetup(SeasonSetupReader.SeasonSetup setup) {
    SetupGuessStanding standing = new SetupGuessStanding();
    addGroups(standing, setup.programs);
    for (Location__c row : setup.locations) {
      standing.add(row.Id, SetupGuessValues.FITS, null);
    }
    for (Activity__c row : setup.activities) {
      standing.add(row.Id, SetupGuessValues.OFTEN, null);
      standing.add(row.Id, SetupGuessValues.WHO, null);
    }
    for (
      LinkedChoice__c row : setup.electives == null
        ? new List<LinkedChoice__c>()
        : setup.electives.linkedChoices
    ) {
      standing.add(row.Id, SetupGuessValues.PERIODS, null);
    }
    return standing.read(setup.season.Camp__c);
  }

  /** Each group's division, said beside the mark: none for a holding record (DIV-1.1). */
  private static void addGroups(
    SetupGuessStanding standing,
    List<SeasonSetupReader.ProgramSetup> programs
  ) {
    for (SeasonSetupReader.ProgramSetup entry : programs) {
      for (SeasonSetupReader.DivisionSetup d : entry.divisions) {
        String division = d.division.NoDivision__c ? '' : d.division.Name;
        for (Group__c g : d.groups) {
          standing.add(g.Id, SetupGuessValues.DIVISION, division);
        }
      }
    }
  }
}
