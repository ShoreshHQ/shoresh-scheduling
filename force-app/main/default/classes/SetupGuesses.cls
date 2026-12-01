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
 * when a person says it looks right (SetupGuessConfirm), and when the field changes or the record
 * goes, by any path: this screen, Salesforce's record page, a list import, the AI, a merge
 * (SetupGuessForget, from the records' triggers). So a value a person confirmed or changed is
 * never marked as guessed again, even set back to what was guessed (MEMO-8.2, the desktop's "the
 * last write was the director's"), and a mark never stays on something deleted (MEMO-8.3).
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
   * After an import's save (ImportSetupSaves): its plan's "guessed" entries ({ key, fields }),
   * each a record the import added. Only fields that kind of record can have guessed are kept.
   */
  public static void rememberFromPlan(
    Id campId,
    ImportPlan plan,
    ImportKeys keys
  ) {
    Map<Id, Set<String>> fieldsOf = new Map<Id, Set<String>>();
    for (ImportPlan.Entry entry : plan.entries('guessed')) {
      Id recordId = keys.of(entry.key());
      Set<String> fields = new Set<String>(entry.texts('fields'));
      fields.retainAll(SetupGuessValues.fieldsFor(recordId));
      if (!fields.isEmpty()) {
        fieldsOf.put(recordId, fields);
      }
    }
    SetupGuessRecords.remember(campId, fieldsOf);
  }

  // ---------- the setup screens ----------

  /**
   * The fields of the season's records Shoresh guessed that no one has looked at or changed
   * since. One query (the camp's guesses about these records); the rest comes from what the
   * setup screen already read.
   */
  public static List<Guess> forSetup(SeasonSetupReader.SeasonSetup setup) {
    SetupGuessStanding standing = new SetupGuessStanding();
    for (SeasonSetupReader.ProgramSetup entry : setup.programs) {
      for (SeasonSetupReader.DivisionSetup d : entry.divisions) {
        for (Group__c g : d.groups) {
          // The division said beside the mark: none for a holding record (DIV-1.1).
          standing.add(
            g.Id,
            SetupGuessValues.DIVISION,
            d.division.NoDivision__c ? '' : d.division.Name
          );
        }
      }
    }
    for (Location__c row : setup.locations) {
      standing.add(row.Id, SetupGuessValues.FITS, null);
    }
    for (Activity__c row : setup.activities) {
      standing.add(row.Id, SetupGuessValues.OFTEN, null);
      standing.add(row.Id, SetupGuessValues.WHO, null);
    }
    if (setup.electives != null) {
      for (LinkedChoice__c row : setup.electives.linkedChoices) {
        standing.add(row.Id, SetupGuessValues.PERIODS, null);
      }
    }
    return standing.read(setup.season.Camp__c);
  }
}
