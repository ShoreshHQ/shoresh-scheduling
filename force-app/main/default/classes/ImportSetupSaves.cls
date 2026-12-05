/**
 * Saves the setup an import proposes (slice 4b); questions the director left open are kept, and
 * nothing that depends on them is saved (docs/import/review.md INGEST-5.5):
 * everything is added (and the few changes the director chose are made) all or none, in user
 * mode, and fixed and recurring activities are checked for clashes once everything is written,
 * as a screen save is. Nothing is overwritten that the director did not choose to change, and
 * nothing at all once someone else changed the setup since the review read it (CORE-6.33).
 */
public with sharing class ImportSetupSaves {
  // INGEST-5.10: what a director hears when Undo couldn't keep this import. Said without counting
  // files: the plan names them only joined into one line (plan.js), so one or several is not known
  // here; the weeks are what a director can split.
  @TestVisible
  private static final String TOO_BIG = 'This import is too big to be undone later, so nothing was saved. Import its weeks a few at a time.';
  /** How many of each thing were added and changed, by model term ("Group" -> 6). */
  public class Result {
    @AuraEnabled
    public Map<String, Integer> added { get; set; }
    @AuraEnabled
    public Map<String, Integer> changed { get; set; }
    /** What an earlier import brought in that the director chose to remove (INGEST-5.8). */
    @AuraEnabled
    public Map<String, Integer> removed { get; set; }
    /** Updates left out: changed by hand since the files were read (INGEST-5.7). */
    @AuraEnabled
    public List<String> leftAsIs { get; set; }
    /** Open questions that did not fit with the import: asked next time (INGEST-5.5). */
    @AuraEnabled
    public Integer openNotKept { get; set; }
    /** The import's record, for Undo last import. */
    @AuraEnabled
    public Id importId { get; set; }
    /** A program's days changed: how the season's weeks followed them, or why not (WEEK-2.7). */
    @AuraEnabled
    public String weeksFollowed { get; set; }
    /** What special days a list added started from (SPECIAL-2.6); null when it added none. */
    @AuraEnabled
    public SpecialDaySeed.Seed seeded { get; set; }

    public Result() {
      added = new Map<String, Integer>();
      changed = new Map<String, Integer>();
      removed = new Map<String, Integer>();
      leftAsIs = new List<String>();
      openNotKept = 0;
    }

    public void countRemoved(String term) {
      removed.put(
        term,
        (removed.containsKey(term) ? removed.get(term) : 0) + 1
      );
    }

    public void countAdded(String term) {
      added.put(term, (added.containsKey(term) ? added.get(term) : 0) + 1);
    }

    public void countChanged(String term) {
      changed.put(
        term,
        (changed.containsKey(term) ? changed.get(term) : 0) + 1
      );
    }
  }

  /**
   * The plan, with the stamp its review read the setup with: seen, or (null) the plan's own
   * (the screen sends it in the plan, the AI beside it).
   */
  public static Result save(String planText, String seen) {
    ImportPlan plan = new ImportPlan(planText);
    // Locked: imports and Undos in one season take turns (ImportUndo.lockSeason).
    List<Season__c> seasons = [
      SELECT Id, Camp__c
      FROM Season__c
      WHERE Id = :plan.seasonId
      WITH USER_MODE
      FOR UPDATE
    ];
    if (seasons.isEmpty()) {
      throw new SchedulingException(
        'That ' +
          CampLabels.modelTermsOnly().singularInSentence('Season') +
          ' was not found, or you do not have access to it.'
      );
    }
    // CORE-6.33: nothing overwritten unseen, the setup still as the review read it, compared
    // once the season is ours.
    ImportSeen.refuseChangedLastYear(
      plan.seasonId,
      seasons[0].Camp__c,
      seen ?? plan.text('seen')
    );
    ImportKeys keys = new ImportKeys(
      plan.seasonId,
      CampLabels.forCamp(seasons[0].Camp__c)
    );
    ImportWriter writer = new ImportWriter(keys);
    // INGEST-5.7: an update made without asking is applied only to what is still the import's.
    if (plan.hasAutoChanges()) {
      writer.result.leftAsIs = plan.dropAutoChanges(
        ImportProvenance.untouched(plan.seasonId)
      );
    }
    SetupWrite.run(
      SetupWrite.Kind.SAVE,
      new Writes(plan, writer, seasons[0].Camp__c)
    );
    return writer.result;
  }

  /**
   * An import's program days changed: the season's weeks follow now, saved through the import
   * (saves) so its Undo puts them back (SetupWrite rule 5, WEEK-2.7); what it says, or null.
   */
  public static String followDays(SetupWrite.WeekSaves saves) {
    SeasonWeeksFollow.Followed followed = SetupWrite.followProgramDays(saves);
    return followed == null ? null : followed.said;
  }

  /** Everything the plan adds, changes and removes, and the import's record. */
  private class Writes implements SetupWrite.Steps, SetupWrite.WeekSaves {
    private ImportPlan plan;
    private ImportWriter writer;
    private Id campId;

    private Writes(ImportPlan plan, ImportWriter writer, Id campId) {
      this.plan = plan;
      this.writer = writer;
      this.campId = campId;
    }

    public void write() {
      // A season with no weeks gets them from its dates first, so last year's week has one to go
      // to (Greg: an import adds what's missing; coordinator, 2026-10-17).
      new ImportWorkbookExtras(writer, plan.seasonId, campId)
        .fillWeeks(plan.entries('fillWeeks'));
      numberDays();
      new ImportStructureWrites(plan, writer).run();
      new ImportItemWrites(plan, writer).run();
      // Electives read in the file (slice E9): after the activities, before the versions.
      new ImportElectiveWrites(plan, writer).run();
      new ImportVersionWrites(plan, writer).run();
      // A week's day with its own time blocks, as a special day on that day (INGEST-4.3).
      new ImportSpecialDayWrites(plan, writer).run();
      // What an earlier import brought in that the new file lacks, removed as chosen (INGEST-5.8).
      new ImportRemovals(plan, writer).run();
      ImportAnswers.save(campId, plan);
      // What it guessed rather than read, with the values saved: marked for a look on setup.
      SetupGuesses.rememberFromPlan(campId, plan, writer);
      // A program's new days: the weeks follow, kept with the rest for Undo (SetupWrite rule 5).
      writer.result.weeksFollowed = ImportSetupSaves.followDays(this);
      writer.result.importId = record(plan, writer);
      writer.result.openNotKept = ImportLog.openNotKept;
    }

    /** Rule 5's weeks, saved as this import's change so its Undo puts them back. */
    public void saveWeeks(List<Week__c> weeks) {
      writer.amend(weeks);
    }

    /**
     * WEEK-2.6: a file that says its days by number ("Day 3") into a season with no weeks and no
     * programs makes the season say its days by number, as the review showed. Logged as a change,
     * so Undo puts it back.
     */
    private void numberDays() {
      if (plan.text('numberDays') != 'true') {
        return;
      }
      writer.writeTracked(
        'Season',
        new List<SObject>(),
        new List<SObject>{
          new Season__c(Id = plan.seasonId, NumberedDays__c = true)
        }
      );
    }
  }

  /**
   * The import's own record: its files, what it created and changed (for Undo), and the
   * questions left open with the files read, so they can be answered later (INGEST-5.5).
   */
  private static Id record(ImportPlan plan, ImportWriter writer) {
    return ImportLog.record(plan, writer.logged(TOO_BIG));
  }
}
