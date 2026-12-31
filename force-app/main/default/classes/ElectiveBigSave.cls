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
 * nothing after it is written. After the rows comes one more part, the last: it finishes the run,
 * or, when a part died without a word (a Salesforce limit can't be caught, and it is undone whole)
 * and so fewer rows are written than the save had, stops it the same way. The finishing is a part,
 * and not the batch's finish(), because the job already reads Completed while finish() runs: a run
 * read then would be taken for one Salesforce stopped. finish() only stops a save whose last part
 * died. A job Salesforce ends outright is found when the run is read (progressOf). In user mode, as
 * the person who saved.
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

  /** What a big save writes. Each method runs inside one part's transaction. */
  public abstract with sharing class Work {
    /** The runs that carry the progress. */
    public List<Id> runIds = new List<Id>();
    /** How many rows in all. */
    public Integer total = 0;
    /** Its deletes are emptied from the Recycle Bin too, so its parts write half as many. */
    public Boolean emptiesRecycleBin = false;
    /** Writes up to most rows, the next in order; returns how many it wrote. */
    public abstract Integer write(Integer most);
    /** After every row is written, in the job's last part: the run's own fields, the save cleared. */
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
    this.most = work.emptiesRecycleBin ? part / 2 : part;
    this.parts = Math.max(1, (Integer) Math.ceil(work.total / (Decimal) most));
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

  /**
   * One item per part of rows, then one for the last part. A part's rows are the next ones in order,
   * whichever item it is; the item past them all is the last part's.
   */
  public Iterable<Object> start(Database.BatchableContext context) {
    List<Object> result = new List<Object>();
    for (Integer i = 0; i <= parts; i++) {
      result.add(i);
    }
    return result;
  }

  public void execute(Database.BatchableContext context, List<Object> scope) {
    if (stopped) {
      return;
    }
    Savepoint before = Database.setSavepoint();
    try {
      List<ElectiveRun__c> runs = holdRuns();
      if (runs == null) {
        return;
      }
      if ((Integer) scope[0] < parts) {
        Integer now = done + work.write(most);
        mark(runs, now, null);
        done = now;
        return;
      }
      if (done < work.total) {
        // A part died without a word (a limit can't be caught): Salesforce undid its rows and
        // its count, so the parts ran out before the rows did. Never finished quietly.
        throw new SchedulingException(PART_LOST);
      }
      work.finish();
      finished = true;
    } catch (Exception e) {
      Database.rollback(before);
      stop(ScreenErrors.words(e));
    }
  }

  /**
   * Only a save whose last part died is left to stop. Runs that no longer read as this save left
   * them are another save's by now (this job already reads Completed): they are left as they are,
   * and only what this save's start made is undone.
   */
  public void finish(Database.BatchableContext context) {
    if (stopped || finished) {
      return;
    }
    Savepoint before = Database.setSavepoint();
    try {
      List<ElectiveRun__c> runs = readRuns();
      if (runs.isEmpty()) {
        return;
      }
      for (ElectiveRun__c run : runs) {
        if (!asLeft(run)) {
          undoStart();
          return;
        }
      }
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
      SELECT Id, SaveDone__c, SaveTotal__c, SaveProblem__c
      FROM ElectiveRun__c
      WHERE Id IN :work.runIds
      WITH USER_MODE
      FOR UPDATE
    ];
  }

  private Boolean asLeft(ElectiveRun__c run) {
    return run.SaveTotal__c == work.total &&
      run.SaveDone__c == done &&
      run.SaveProblem__c == null;
  }

  private void stop(String why) {
    stopped = true;
    undoStart();
    List<ElectiveRun__c> runs = [
      SELECT Id, Revision__c
      FROM ElectiveRun__c
      WHERE Id IN :work.runIds
      WITH USER_MODE
    ];
    List<ElectiveRun__c> marks = new List<ElectiveRun__c>();
    for (ElectiveRun__c run : runs) {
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
