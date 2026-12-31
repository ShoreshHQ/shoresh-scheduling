/**
 * A save of elective seats too big for one Salesforce request (more than its 10,000 rows): a
 * large camp's Assign, Assign again, Finalize or end-of-season Clear (repo ADR 0018 choice 63).
 * Everything is checked first, in the request, exactly as a small save checks it; only the writing
 * goes on in the background, a part at a time (Batch Apex: a part is its own transaction with its
 * own limits, and there is no cap on how many parts, as chained jobs have on some orgs).
 *
 * The run carries the progress (SaveDone__c of SaveTotal__c), so the screen and an AI can show it,
 * and every other save of the run waits until it is done (ElectiveRunState.refuseUnlessCurrent).
 * The rows are written in a fixed order, so the same save writes the same rows. A part that fails
 * stops the save: the run keeps how far it got and why (SaveProblem__c), shown to the person, and
 * nothing after it is written. The part that writes the last row finishes the run too, in the same
 * transaction, never the batch's finish(): the job already reads Completed while finish() runs, so
 * a run read then would be taken for one Salesforce stopped. A part that died without a word (a
 * Salesforce limit can't be caught) is undone whole, so fewer rows are written than the save had
 * and no part finishes it: finish() stops it the same way. A job Salesforce ends outright is found
 * when the run is read (progressOf). In user mode, as the person who saved.
 *
 * Everything about a save's progress is here: reading it (progressOf), whether it is still saving,
 * its "9,000 of 12,000", and ending it with the run's revision moved on (endOn).
 */
public with sharing class ElectiveBigSave implements Database.Batchable<Object>, Database.Stateful {
  // Rows one part writes: under 10,000 with room for the run's own updates. Rows emptied from the
  // Recycle Bin count twice (deleted, then emptied), so those parts write half as many.
  @TestVisible
  private static Integer part = 9000;
  // A test holds the save here instead of starting it, and runs its parts itself (a test can run
  // only one part of a batch).
  @TestVisible
  private static Boolean holdInTest = false;
  @TestVisible
  private static ElectiveBigSave held;

  private static final String PART_LOST = 'A part of it couldn\'t be saved, so the rest wasn\'t.';
  private static final String ENDED = 'Salesforce stopped it before the end.';

  private Work work;
  private Integer most;
  private Integer parts;
  private Integer done = 0;
  private Boolean stopped = false;
  private Boolean finished = false;
  // This save's job, as each part is told it (none in a held test).
  private Id job;

  /** What a big save writes. Each method runs inside one part's transaction. */
  public abstract with sharing class Work {
    /** The runs that carry the progress. */
    public List<Id> runIds = new List<Id>();
    /** How many rows in all. */
    public Integer total = 0;
    /** Its deletes are emptied from the Recycle Bin too, so its parts write half as many. */
    public Boolean emptiesRecycleBin = false;
    /** Rows a part may write besides those it is given: each run marked, and written to finish. */
    public virtual Integer rowsBesides() {
      return 2 * runIds.size();
    }
    /** Whether a part that wrote fewer rows than it was given found no more to write. */
    public virtual Boolean usedUp(Integer wrote, Integer given) {
      return false;
    }
    /** Writes up to most rows, the next in order; returns how many it wrote. */
    public abstract Integer write(Integer most);
    /** Once every row is written (or none is left), in that same part: the run's fields, the save cleared. */
    public abstract void finish();
    /** A part failed and the save stopped (best effort: undo what the start made). */
    public virtual void stopped() {
      return;
    }
  }

  /**
   * How far a big save of a run has got (done of total rows), and why it stopped, when it did; as
   * the screen and an AI are given it. A run with no big save has none (null).
   */
  public class Progress {
    @AuraEnabled
    public Decimal done;
    @AuraEnabled
    public Decimal total;
    @AuraEnabled
    public String problem;
    // The background job that writes it: runs that carry one job are one save (a season's Clear).
    @AuraEnabled
    public Id job;

    private Progress(ElectiveRun__c run) {
      done = run.SaveDone__c;
      total = run.SaveTotal__c;
      problem = run.SaveProblem__c;
      job = run.SaveJob__c;
    }

    /** Still being written in the background: it has not stopped. */
    public Boolean isSaving() {
      return problem == null;
    }

    /** "9,000 of 12,000". */
    public String count() {
      return done.intValue().format() + ' of ' + total.intValue().format();
    }
  }

  private ElectiveBigSave(Work work) {
    this.work = work;
    this.most = mostOf(work);
    this.parts = Math.max(1, (Integer) Math.ceil(work.total / (Decimal) most));
  }

  /** The rows one part is given: fewer when the rows written besides them need the room. */
  @TestVisible
  private static Integer mostOf(Work work) {
    Integer each = work.emptiesRecycleBin ? 2 : 1;
    Integer room = (Limits.getLimitDmlRows() - work.rowsBesides()) / each;
    return Math.max(1, Math.min(part / each, room));
  }

  /**
   * Marks the runs as saving (0 of total, no problem) and starts the background save. The caller
   * has checked everything and holds the runs. Returns the marks written on them.
   */
  public static List<ElectiveRun__c> begin(Work work) {
    ElectiveBigSave save = new ElectiveBigSave(work);
    Id jobId;
    if (heldInTest()) {
      held = save;
    } else {
      // It starts once this request is saved, so it sees the marks below; tried before asking
      // and taken back, it never starts (API-1.181).
      jobId = AgentAskFirst.executeBatch(save, 1);
    }
    List<ElectiveRun__c> marks = new List<ElectiveRun__c>();
    for (Id runId : work.runIds) {
      marks.add(
        new ElectiveRun__c(
          Id = runId,
          SaveDone__c = 0,
          SaveTotal__c = work.total,
          SaveProblem__c = null,
          SaveJob__c = jobId
        )
      );
    }
    Database.update(marks, AccessLevel.USER_MODE);
    return marks;
  }

  /** One item per part: a part's rows are the next ones in order, whichever item it is. */
  public Iterable<Object> start(Database.BatchableContext context) {
    List<Object> result = new List<Object>();
    for (Integer i = 0; i < parts; i++) {
      result.add(i);
    }
    return result;
  }

  public void execute(Database.BatchableContext context, List<Object> scope) {
    if (stopped || finished) {
      return;
    }
    job = context?.getJobId();
    Savepoint before = Database.setSavepoint();
    try {
      List<ElectiveRun__c> runs = holdRuns();
      if (runs == null) {
        return;
      }
      Integer wrote = work.write(most);
      Integer now = done + wrote;
      mark(runs, now, null);
      if (now >= work.total || work.usedUp(wrote, most)) {
        work.finish();
        finished = true;
      }
      done = now;
    } catch (Exception e) {
      Database.rollback(before);
      stop(ScreenErrors.words(e));
    }
  }

  /**
   * Only a save whose parts ran out before its rows did is left to stop: a part died without a
   * word (a limit can't be caught). Never finished quietly.
   */
  public void finish(Database.BatchableContext context) {
    if (stopped || finished) {
      return;
    }
    job = context?.getJobId();
    Savepoint before = Database.setSavepoint();
    try {
      stop(PART_LOST);
    } catch (Exception e) {
      Database.rollback(before);
      stop(ScreenErrors.words(e));
    }
  }

  /**
   * The runs, held; null when none is left (gone since). Refused when the count on a run isn't
   * this save's: a part died without a word, or another save took over.
   */
  private List<ElectiveRun__c> holdRuns() {
    List<ElectiveRun__c> runs = readRuns();
    if (runs.isEmpty()) {
      stopped = true;
      undoStart();
      return null;
    }
    for (ElectiveRun__c run : runs) {
      if (!asLeft(run)) {
        throw new SchedulingException(PART_LOST);
      }
    }
    return runs;
  }

  private List<ElectiveRun__c> readRuns() {
    return [
      SELECT
        Id,
        SaveDone__c,
        SaveTotal__c,
        SaveProblem__c,
        SaveJob__c,
        Revision__c
      FROM ElectiveRun__c
      WHERE Id IN :work.runIds
      WITH USER_MODE
      FOR UPDATE
    ];
  }

  private Boolean asLeft(ElectiveRun__c run) {
    return run.SaveJob__c == job &&
      run.SaveTotal__c == work.total &&
      run.SaveDone__c == done &&
      run.SaveProblem__c == null;
  }

  private void stop(String why) {
    stopped = true;
    undoStart();
    List<ElectiveRun__c> marks = new List<ElectiveRun__c>();
    // Held as they are read, and only this save's own are marked.
    for (ElectiveRun__c run : readRuns()) {
      // Marked by another save since (finish() runs after the job reads Completed): not this one's.
      if (run.SaveJob__c != job) {
        continue;
      }
      // The rows written so far stay: the revision moves on, so a screen opened before can't
      // save over them unseen (SeenSaves).
      marks.add(
        new ElectiveRun__c(
          Id = run.Id,
          SaveDone__c = done,
          // Cut in the middle, so the support code at its end is kept (CORE-6.24).
          SaveProblem__c = SupportCodeSentence.shortened(why, 255),
          Revision__c = after(run.Revision__c)
        )
      );
    }
    Database.update(marks, AccessLevel.USER_MODE);
  }

  private void undoStart() {
    try {
      work.stopped();
    } catch (Exception e) {
      // Undoing the start is a courtesy; the run's problem is what the person needs to see.
      ErrorCodes.keep(ErrorCodes.detailOf(e));
    }
  }

  private void mark(List<ElectiveRun__c> runs, Integer count, String problem) {
    List<ElectiveRun__c> marks = new List<ElectiveRun__c>();
    for (ElectiveRun__c run : runs) {
      marks.add(
        new ElectiveRun__c(
          Id = run.Id,
          SaveDone__c = count,
          SaveProblem__c = problem
        )
      );
    }
    Database.update(marks, AccessLevel.USER_MODE);
  }

  /**
   * The run moved on: saved with the changes given, its revision one past the one read, and a big
   * save's progress, or why it stopped, cleared. In user mode.
   */
  public static void endOn(ElectiveRun__c changes, Decimal revision) {
    changes.Revision__c = after(revision);
    changes.SaveDone__c = null;
    changes.SaveTotal__c = null;
    changes.SaveJob__c = null;
    changes.SaveProblem__c = null;
    Database.update(changes, AccessLevel.USER_MODE);
  }

  private static Decimal after(Decimal revision) {
    return (revision ?? 0) + 1;
  }

  // ---------------------------------------------------------------- reading progress

  /**
   * A run's big save as it is read (null when none). The run was read with its SaveDone__c,
   * SaveTotal__c, SaveProblem__c and SaveJob__c.
   */
  public static Progress progressOf(ElectiveRun__c run) {
    if (run.SaveTotal__c == null) {
      return null;
    }
    Progress result = new Progress(run);
    if (result.isSaving() && ElectiveSaveEnded.lost(run)) {
      result.problem = ENDED;
    }
    return result;
  }

  /** Whether the test holds the background job back instead of starting it. */
  public static Boolean heldInTest() {
    return Test.isRunningTest() && holdInTest;
  }
}
