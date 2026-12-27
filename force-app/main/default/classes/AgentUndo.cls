/**
 * undo: take back the last change made through the AI's connector to a program's Generated
 * Schedule or Manual Build week, as the screen's Undo takes back what was just done
 * (docs/protocol/api.md API-1.14, API-1.41, API-1.148, API-1.176). Web address
 * /v1/undo_last_change, POST {season, week, program, schedule, held}. Salesforce keeps nothing for
 * it: the connector holds, while it runs, what each change's answer left for its Undo
 * (AgentUndoRecord), and sends it here as held (by the week's draft). One connector serves every
 * chat of an AI app, so a change from an earlier chat may be the one held: the question the
 * person says yes to names the change and when it was made. What it takes back is the screen's
 * own Undo:
 *   - a hand edit (a cell, several cells, a clear, rain plans, a special event): its runs sent
 *     back through the same hand-edit save, as the editor's history does; no version is kept;
 *   - Rebuild or Start over: GeneratedUndoController.undoBuild with the version the save kept,
 *     which keeps the week first as "Before Undo".
 * What the screen has no Undo for, and a week the connector holds no change for, is refused in
 * plain words naming the way back (Versions' Restore). A newer change is never taken back
 * unseen: on Generated Schedule it is refused, nothing changed, when anyone has saved the week
 * since (the week's revision); on Manual Build, as its own save checks every edit, cell by cell:
 * a cell someone changed since refuses it, nothing changed.
 * With special (and kind) instead of a week, it is a special day's or event's own schedule, as
 * its page's Undo (AgentUndoSpecial).
 */
@RestResource(urlMapping='/v1/undo_last_change')
global with sharing class AgentUndo implements AgentRequest.ReadsItsOwnBody, AgentAskFirst.Preview {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'week',
    'program',
    'schedule',
    'special',
    'kind',
    'held'
  };

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentUndo());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  /** The body, the runs held read typed in one pass (RunsBody, CORE-6.22). */
  public Map<String, Object> sent() {
    return RunsBody.ofRequest();
  }

  /** What it takes back (API-1.106); null when there is nothing it can, so it is refused at once. */
  public String preview(Map<String, Object> body) {
    if (AgentUndoSpecial.isAsked(body)) {
      return AgentUndoSpecial.preview(body);
    }
    AgentWeeks.Week week = AgentSchedules.eitherOf(body);
    Map<String, Object> held = AgentUndoRecord.heldAt(body, week.draft.Id);
    String kind = AgentUndoRecord.kindOf(held);
    if (kind != AgentUndoRecord.EDIT && kind != AgentUndoRecord.BUILD) {
      return null;
    }
    AgentAskFirst.stateIs(AgentUndoRecord.seenOf(held));
    return 'This undoes "' +
      AgentUndoRecord.labelOf(held) +
      '" in ' +
      week.name +
      ' (' +
      week.program.Name +
      ', ' +
      AgentSchedules.screenOf(week) +
      '), as the screen\'s Undo does: ' +
      (kind == AgentUndoRecord.EDIT
        ? 'the cells it changed go back to what they held before it.'
        : 'the week goes back to "' +
          AgentUndoRecord.versionNameOf(held) +
          '", and the week as it is now is kept in Versions as "Before Undo".') +
      AgentUndoRecord.madeSaid(held, CampClock.zoneOfProgram(week.program.Id));
  }

  public String run(Map<String, Object> body) {
    AgentAskFirst.requireAsked(this);
    if (AgentUndoSpecial.isAsked(body)) {
      return AgentUndoSpecial.run(body);
    }
    AgentWeeks.Week week = AgentSchedules.eitherOf(body);
    Map<String, Object> held = AgentUndoRecord.heldAt(body, week.draft.Id);
    String kind = AgentUndoRecord.kindOf(held);
    if (kind == AgentUndoRecord.EDIT) {
      return undoEdit(week, held);
    }
    if (kind == AgentUndoRecord.BUILD) {
      return undoBuild(week, held);
    }
    throw new SchedulingException(
      held == null ? nothingHeld(week) : noScreenUndo(week, held)
    );
  }

  /** A hand edit's runs back through the same save, as the editor's history sends them. */
  private static String undoEdit(
    AgentWeeks.Week week,
    Map<String, Object> held
  ) {
    String label = AgentUndoRecord.labelOf(held);
    String seen = AgentSchedules.holdAsSeen(
      week,
      new Map<String, Object>{ 'seen' => AgentUndoRecord.seenOf(held) },
      'seen'
    );
    SlotEdits.Result result = AgentSchedules.saveEdit(
      week,
      seen,
      AgentUndoRecord.editOf(held)
    );
    // The runs back, the week saved and its view, held at once (a large clear's Undo, CORE-6.22).
    HeapPeak.note('the Undo saved');
    if (!result.conflicts.isEmpty()) {
      throw new AgentWeeks.ConflictException(ScheduleDaySaves.CHANGED_SINCE);
    }
    AgentUndoHeld.hold(
      AgentUndoRecord.undone(week.draft.Id, label).after(result.revision)
    );
    return 'Undone: ' + label + '.';
  }

  /** Rebuild's or Start over's Undo on Generated Schedule: the screen's own. */
  private static String undoBuild(
    AgentWeeks.Week week,
    Map<String, Object> held
  ) {
    String label = AgentUndoRecord.labelOf(held);
    List<String> notPlaced = GeneratedUndoController.undoBuild(
      week.draft.Id,
      AgentUndoRecord.versionOf(held),
      AgentUndoRecord.seenOf(held)
    );
    if (notPlaced == null) {
      throw new AgentWeeks.ConflictException(ScheduleDaySaves.CHANGED_SINCE);
    }
    AgentUndoHeld.hold(AgentUndoRecord.undone(week.draft.Id, label));
    return 'Undone: ' + label + '.' + ScheduleDays.notPlacedSaid(notPlaced);
  }

  /** Nothing changed through the connector since it started: as a page opened again, with no Undo. */
  private static String nothingHeld(AgentWeeks.Week week) {
    return 'Nothing to undo: no change to ' +
      week.name +
      ' (' +
      AgentSchedules.screenOf(week) +
      ') made through your AI is held. Undo here lasts until the AI app is closed, as the screen\'s lasts only while its page is open. Versions has the versions kept; restore_version brings one back.';
  }

  /** What the screen offers no Undo for: said, with the version it kept, if it kept one. */
  private static String noScreenUndo(
    AgentWeeks.Week week,
    Map<String, Object> held
  ) {
    String kept = AgentUndoRecord.versionNameOf(held);
    return 'The screen has no Undo for "' +
      AgentUndoRecord.labelOf(held) +
      '", so nothing was undone. ' +
      (String.isBlank(kept)
        ? 'It kept no version of ' +
          week.name +
          ' before it; Versions has the versions there are, and restore_version brings one back.'
        : 'Versions has "' +
          kept +
          '", ' +
          week.name +
          ' as it was before it; restore_version brings it back.');
  }
}
