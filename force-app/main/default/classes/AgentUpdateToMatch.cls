/**
 * update_to_match_setup: "Update to match setup" on Generated Schedule or Manual Build, through an
 * agent or the command line (docs/protocol/api.md API-1.64). Web address /v1/update_to_match_setup,
 * POST {season, week, program, schedule, changes, seen}. It is the screens' own update
 * (SetupMatchController.updateToMatchSetup) of the changes named by key, done only while the week
 * is still as read_setup_changes read it (seen), with the week locked as its screen's save locks
 * it; otherwise refused (409), nothing changed. A change that replaces a placement (locked or
 * not) or a cell locked empty (LOCK-5.6) asks first (API-1.106), naming each cell it replaces and
 * which of them were chosen by hand; as on the screen, only such a change keeps a version ("Before
 * Update to match setup", Auto-saved), and the screen has no Undo for it: that version is the way
 * back (API-1.14).
 */
@RestResource(urlMapping='/v1/update_to_match_setup')
global with sharing class AgentUpdateToMatch implements AgentRequest.Change, AgentAskFirst.Preview {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'week',
    'program',
    'schedule',
    'changes',
    'seen'
  };
  // The week the preview found and locked: the confirmed update makes its changes there, without
  // finding it again. Run with no preview before it, run finds the week itself.
  private AgentWeeks.Week found;

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentUpdateToMatch());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  /**
   * Asked only when a change named replaces a placement or a cell locked empty, on the week as
   * read (seen): each cell of it, before and after. A week changed since (or no seen) asks nothing
   * here: the update refuses it.
   */
  public String preview(Map<String, Object> body) {
    Set<String> keys = new Set<String>(keysOf(body.get('changes')));
    String seen = AgentFields.text(body, 'seen');
    found = AgentSchedules.eitherOf(body);
    SetupMatch.Preview shown = SetupMatchController.getSetupChanges(
      found.draft.Id
    );
    if (
      !WeekTickets.stillAsSeen(
        WeekTickets.Change.LOCK_OR_AI,
        seenOf(shown.revisions),
        seen
      )
    ) {
      return null;
    }
    List<String> replaced = new List<String>();
    for (SetupMatch.Change change : shown.changes) {
      if (change.takesChoices && keys.contains(change.key)) {
        replaced.add(cellsOf(change));
      }
    }
    if (replaced.isEmpty()) {
      return null;
    }
    return 'Update ' +
      found.name +
      ' on ' +
      AgentSchedules.screenOf(found) +
      ' to match setup, replacing: ' +
      String.join(replaced, '; ') +
      '. A lock on a replaced cell goes with it. The week as it is now is kept in Versions as "' +
      SetupMatch.BEFORE_UPDATE +
      '".';
  }

  public String run(Map<String, Object> body) {
    List<String> keys = keysOf(body.get('changes'));
    String seen = AgentSeen.ticket(
      body,
      'Send the seen read_setup_changes gave, so a change someone made since isn\'t replaced unseen.'
    );
    if (found == null) {
      // Run with no question before it: the week is found as the question finds it.
      found = AgentSchedules.eitherOf(body);
    }
    AgentWeeks.Week week = found;
    // Held since the preview (eitherOf) as its screen's update holds it (SetupMatch.make), then
    // compared with what was read.
    List<ScheduleDays.DayGrid> days = ScheduleDays.read(week.draft.Id);
    String stamp = WeekTickets.stamp(days);
    if (
      !WeekTickets.stillAsSeen(
        WeekTickets.Change.LOCK_OR_AI,
        seenOf(stamp),
        seen
      )
    ) {
      throw conflict(week);
    }
    Boolean kept = makeChanges(week, keys, stamp);
    String change = 'Update to Match Setup';
    AgentUndoHeld.hold(
      AgentUndoRecord.none(week.draft.Id, change)
        .naming(kept ? SetupMatch.BEFORE_UPDATE : null)
    );
    return 'Updated ' +
      week.name +
      ' on ' +
      AgentSchedules.screenOf(week) +
      ' to match setup (' +
      keys.size() +
      (keys.size() == 1 ? ' change' : ' changes') +
      ').' +
      (kept
        ? ' The week as it was is kept in Versions as "' +
          SetupMatch.BEFORE_UPDATE +
          '".'
        : '');
  }

  /**
   * The screens' own update of the changes named, on the week as read (stamp): whether it kept
   * the week first, as it does when a change replaces a placement or a cell locked empty.
   */
  private static Boolean makeChanges(
    AgentWeeks.Week week,
    List<String> keys,
    String stamp
  ) {
    SetupMatchAsk ask = new SetupMatchAsk();
    ask.keys = keys;
    ask.seenRevisions = stamp;
    // A new opening of the screen's list: it keeps its version when the screen would.
    ask.versionKept = false;
    SetupMatch.Updated result;
    try {
      result = SetupMatchController.updateToMatchSetup(week.draft.Id, ask);
    } catch (Exception e) {
      throw AgentRefusal.wrapped(week.name + ' was not updated. ', e);
    }
    if (result.refused != null) {
      throw conflict(week);
    }
    return result.kept;
  }

  /** A change as read_setup_changes says it: its key, summary, and each cell before and after. */
  public static String said(SetupMatch.Change change) {
    return '[' +
      change.key +
      '] ' +
      (String.isBlank(change.summary) ? '' : change.summary + ': ') +
      cellsOf(change) +
      '.';
  }

  /** Each cell of a change, before and after, why, and whether it was chosen by hand. */
  private static String cellsOf(SetupMatch.Change change) {
    List<String> lines = new List<String>();
    for (SetupMatch.Line line : change.lines) {
      lines.add(
        line.place +
          ': ' +
          line.before +
          ' -> ' +
          line.after +
          (String.isBlank(line.reason) ? '' : ' (' + line.reason + ')') +
          (line.byHand ? ' (replaces what was chosen by hand)' : '')
      );
    }
    return String.join(lines, '; ');
  }

  /** The week as read: its days' revisions, short. */
  public static String seenOf(String revisions) {
    return EncodingUtil.convertToHex(
        Crypto.generateDigest(
          'SHA-256',
          Blob.valueOf(revisions == null ? '' : revisions)
        )
      )
      .left(16);
  }

  private static AgentWeeks.ConflictException conflict(AgentWeeks.Week week) {
    return new AgentWeeks.ConflictException(
      'Someone changed ' +
        week.name +
        ' or setup since, so nothing was updated. Read it again with read_setup_changes.'
    );
  }

  /** The keys named, as a list; none is refused. */
  private static List<String> keysOf(Object value) {
    List<String> result = new List<String>();
    if (value instanceof List<Object>) {
      for (Object key : (List<Object>) value) {
        if (key != null && String.isNotBlank(String.valueOf(key))) {
          result.add(String.valueOf(key).trim());
        }
      }
    } else if (value != null && String.isNotBlank(String.valueOf(value))) {
      result.add(String.valueOf(value).trim());
    }
    if (result.isEmpty()) {
      throw new SchedulingException(
        'Say which changes to make (changes): their keys, as read_setup_changes gave them.'
      );
    }
    return result;
  }
}
