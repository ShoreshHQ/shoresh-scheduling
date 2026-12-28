/**
 * cells: a hand edit of a program's Generated Schedule or Manual Build week (a cell typed in, a
 * placement moved, swapped, made longer or shorter, taken out whole, cells copied and pasted, a
 * day or week cleared), as the person, through an agent or the command line (docs/protocol/api.md
 * API-1.11, API-1.13, API-1.38 to API-1.40; on Manual Build, Manual Build's own save,
 * ManualBuildController.saveSlots, API-1.42, API-1.45). Web addresses /v1/schedule_cell,
 * /v1/move_cell, /v1/take_out_cell and /v1/copy_cells (AgentCell, AgentMoveCell,
 * AgentTakeOutCell, AgentCopyCells), each POST {season, week, program, change, said, runs,
 * revision}. The edit is worked out where the screen works it
 * out, outside Salesforce: the connector runs the week editor's own module (c/weekEditor
 * handEdits.js) on the week as it read it, and sends the runs the screen would send, with the
 * screen's words for them (change, and said: what stayed or was left out). This makes them the
 * screen's own hand edit (GeneratedHandEdit: the same save, conflicts and
 * locking), each run made only when its cells still hold what the agent saw, so someone else's
 * change is never replaced unseen. As on the screen, no version is kept, except before a day or
 * week is cleared (AgentClearCells: "Before Clear Monday", WEEK-6.14): the answer gives the
 * week's revision after the edit, so the connector can hold its Undo (the runs back, as the
 * editor's history holds them) while the connector runs (AgentUndo, API-1.14).
 */
public virtual with sharing class AgentCells implements AgentRequest.ReadsItsOwnBody {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'week',
    'program',
    'schedule',
    'change',
    'said',
    'runs',
    'revision'
  };

  public virtual Set<String> fields() {
    return FIELDS;
  }

  /** The body, its runs read typed in one pass (RunsBody, CORE-6.22). */
  public Map<String, Object> sent() {
    return RunsBody.ofRequest();
  }

  /** A change that asks first (clear_cells) refuses to run without its question. */
  private void askedFirst() {
    if (this instanceof AgentAskFirst.Preview) {
      AgentAskFirst.requireAsked(this);
    }
  }

  public String run(Map<String, Object> body) {
    askedFirst();
    AgentWeeks.Week week = AgentSchedules.eitherOf(body);
    String change = AgentFields.text(body, 'change');
    List<SlotEdits.Run> runs = editRunsOf(body.get('runs'));
    if (String.isBlank(change) || runs.isEmpty()) {
      throw new SchedulingException(
        'That change could not be read. Download Shoresh\'s connector again from Settings in Shoresh.'
      );
    }
    String seen = AgentSchedules.holdAsSeen(week, body, 'revision');
    Kept kept = keepFirst(week, change);
    SlotEdits.Edit edit = new SlotEdits.Edit();
    edit.runs = runs;
    // One edit, as the screen sends one step: made whole or not at all.
    SlotEdits.Result result = AgentSchedules.saveEdit(week, seen, edit);
    // The runs, the week saved and its view, held at once (a large week's clear, CORE-6.22).
    HeapPeak.note('the edit saved');
    if (!result.conflicts.isEmpty()) {
      throw AgentWeeks.changedSince(change);
    }
    AgentUndoRecord.Made undo = AgentUndoRecord.edit(week.draft.Id, change)
      .after(result.revision)
      .finding(result.marksFound);
    if (kept != null) {
      undo.keeping(kept.version, kept.name);
    }
    AgentUndoHeld.hold(undo);
    String said = AgentFields.text(body, 'said');
    return change +
      '.' +
      (String.isBlank(said) ? '' : ' ' + said) +
      (kept == null
        ? ''
        : ' The week as it was is kept in Versions as "' + kept.name + '".');
  }

  /** A version kept before the edit, as the screen keeps one: held with the edit for its Undo. */
  public class Kept {
    public final Id version;
    public final String name;

    public Kept(Id version, String name) {
      this.version = version;
      this.name = name;
    }
  }

  /** The version kept before the edit, or null: a hand edit keeps none. */
  protected virtual Kept keepFirst(AgentWeeks.Week week, String change) {
    return null;
  }

  /**
   * Generated Schedule's own hand-edit save, the cells' Open reasons dropped as the screen drops
   * them, with the week's ticket (seen) as the screen sends the revision it read.
   */
  public static SlotEdits.Result handEdit(
    AgentWeeks.Week week,
    String seen,
    SlotEdits.Edit edit
  ) {
    GeneratedHandEdits request = new GeneratedHandEdits();
    request.scheduleId = week.draft.Id;
    request.revision = seen;
    request.edits = new List<SlotEdits.Edit>{ edit };
    request.engineNotes = notesWithout(week.draft.EngineNotes__c, edit.runs);
    return GeneratedHandEdit.save(request);
  }

  /**
   * A change's runs (runsOf), never an Undo's: one naming the locks it leaves (locksAfter, which
   * only an Undo or Redo sends, AgentUndo) is refused, so a change an AI sends never passes the
   * lock gate as an Undo would (LockGate, LOCK-4.13).
   */
  public static List<SlotEdits.Run> editRunsOf(Object sent) {
    List<SlotEdits.Run> runs = runsOf(sent);
    for (SlotEdits.Run run : runs) {
      if (run.locksAfter != null) {
        throw new SchedulingException(
          'That change could not be read. Download Shoresh\'s connector again from Settings in Shoresh.'
        );
      }
    }
    return runs;
  }

  /**
   * The runs as the screen sends them (SlotEdits.Run), read typed already with the body
   * (RunsBody) or now; anything else is refused.
   */
  public static List<SlotEdits.Run> runsOf(Object sent) {
    if (sent instanceof List<SlotEdits.Run>) {
      return (List<SlotEdits.Run>) sent;
    }
    if (!(sent instanceof List<Object>)) {
      return new List<SlotEdits.Run>();
    }
    try {
      return (List<SlotEdits.Run>) JSON.deserialize(
        JSON.serialize(sent),
        List<SlotEdits.Run>.class
      );
    } catch (JSONException e) {
      return new List<SlotEdits.Run>();
    }
  }

  /**
   * The engine's notes without the Open reasons of every cell the runs change, as the screen
   * drops them before it saves a hand edit (GeneratedEngineNotes.withoutCell, cell by cell).
   */
  private static String notesWithout(String notes, List<SlotEdits.Run> runs) {
    String kept = notes;
    for (SlotEdits.Run run : runs) {
      for (
        String blockId : run.blockIds == null
          ? new List<String>()
          : run.blockIds
      ) {
        if (kept == null) {
          return null;
        }
        kept = GeneratedEngineNotes.withoutCell(
          kept,
          new List<String>{ String.valueOf(run.day), run.groupId, blockId }
        );
      }
    }
    return kept;
  }
}
