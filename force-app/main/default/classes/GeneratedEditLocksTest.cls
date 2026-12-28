/**
 * The server's lock rule for a hand edit (GeneratedEdits.lock) against the week editor's own
 * (lwc/weekEditor/locks.js foldRun), which works the same out beforehand so a lock shows at
 * once: the same cases, the same answers. The Jest test lockRule.test.js reads LOCK_CASES from this
 * file and runs each through foldRun, so a change to either rule, or to the cases, fails one side.
 *
 * Each case: name; Bunk 1's row before (tokens: 1 Flagpole, 2 Swim, 3 Chapel, 4 Boating; '^'
 * carries on); the cells locked before; the runs in order ("block|after+after", block 1 to 3,
 * after as slot identities), " / " between runs; an Undo or Redo's locks to restore ("-" for a
 * hand edit); the cells with a mark after. A cell is its block number, or "g2:" and it for Bunk 2:
 * alone it is locked, with "h" changed by hand, with "b" both ("2h").
 * Synthetic grids only; no records, no queries.
 *
 * GATE_CASES do the same for the one lock gate (LockGate.firstKept against locks.js
 * lockedChange, LOCK-4.13): the same row, locks, runs and Undo column ("-": every case is an
 * edit; an Undo or Redo is left out by its caller, pinned through the real saves instead:
 * GeneratedLocksTest undoAndRedoRestoreTheLocksFromBeforeTheirStep, saveQueue.test.js); then the
 * first locked cell the runs would alter (judged on the locks before the edit), or "-" for none.
 */
@IsTest
private class GeneratedEditLocksTest {
  public static final List<String> GATE_CASES = new List<String>{
    'changes a locked cell; ,2,; 2; 2|A:a2; -; 2',
    'clears a locked cell; ,2,; 2; 2|; -; 2',
    'fills a cell locked empty; ,,; 2; 2|A:a1; -; 2',
    'puts a fixed activity back where it is locked empty; ,,; 1; 1|F:f1; -; 1',
    'leaves a locked cell in its run as it is; ,2,; 2; 2|A:a1+A:a2; -; -',
    'makes a locked placement longer; ,2,; 2; 3|^A:a1; -; 2',
    'makes a locked placement shorter; ,2,^; 2 3; 3|; -; 3',
    'cuts the end off a placement locked at its start; ,2,^; 2; 3|; -; 2',
    'places next to a locked placement; ,2,; 2; 3|A:a2; -; -',
    'changes a cell nobody locked; ,2,; ; 2|A:a2; -; -',
    'leaves a lock on another bunk alone; ,,; g2:2; 2|A:a1; -; -',
    'a second run changes what the first placed; ,,; ; 2|A:a1 / 2|A:a2; -; -',
    'finds a locked cell in a later run; ,,4; 3; 2|A:a1 / 3|; -; 3'
  };

  public static final List<String> LOCK_CASES = new List<String>{
    'places an activity; ,,; ; 2|A:a1; -; 2h',
    'changes a cell changed by hand; ,2,; 2h; 2|A:a2; -; 2h',
    'an edit made over a lock leaves only changed by hand; ,2,; 2; 2|A:a2; -; 2h',
    'clears a cell changed by hand: free again; ,2,; 2h; 2|; -; ',
    'fills a cell cleared by hand; ,,; 2h; 2|A:a1; -; 2h',
    'clears a locked cell; ,2,; 2; 2|; -; ',
    'lengthens an unlocked activity; ,2,; ; 3|^A:a1; -; 2h 3h',
    'shortens an activity; ,2,^; ; 3|; -; 2h',
    'shortens an activity of three; 2,^,^; ; 3|; -; 1h 2h',
    'shortens an activity locked at its start: the lock stays; 2,^,^; 1; 3|; -; 1b 2h',
    'clears the end of a locked placement; ,2,^; 2 3; 3|; -; 2b',
    'clears a whole two-block placement; ,2,^; 2 3; 2|+; -; ',
    'places a fixed activity; ,,; ; 1|F:f2; -; ',
    'clears a fixed activity: kept empty; 1,,; ; 1|; -; 1h',
    'covers a fixed activity: changed by hand; 1,,; ; 1|A:a1; -; 1h',
    'moves a fixed activity: where it was kept empty; 1,,; ; 1|+F:f1; -; 1h',
    'leaves another bunk alone; ,,; g2:2; 2|A:a1; -; 2h g2:2',
    'two runs in a row; ,,; ; 2|A:a1 / 3|^A:a1; -; 2h 3h',
    'a second run reaches past its blocks; 2,,; ; 2|^A:a1 / 1|A:a2; -; 1h 2h',
    'undo takes the locks to restore; ,2,^; 2; 2|+; 1 3; 3',
    'undo keeps a lock outside the run; ,2,^; 1 2; 2|+; 1 3; 1 3',
    'undo puts back what was changed by hand; ,2,; ; 2|; 2h; 2h',
    'undo puts back a lock on a cell changed by hand; ,2,; 2; 2|; 2b; 2b',
    'undo to no locks; ,2,^; 2 3; 2|+; ; ',
    'undo keeps a lock set after its step; ,,; 2; 2|A:a1; 2; 2',
    'redo keeps a lock set after its step; ,2,; 2; 2|; 2; 2'
  };

  private static final List<String> ITEMS = new List<String>{
    'F:f1',
    'A:a1',
    'F:f2',
    'A:a2'
  };

  // LOCK-1.1
  @IsTest
  static void theServerMarksWhatTheEditorWorksOut() {
    for (String spec : LOCK_CASES) {
      List<String> parts = spec.split(';', -1);
      ScheduleGrid grid = gridOf(parts[1].trim(), parts[2].trim());
      for (String runText : parts[3].trim().split(' / ')) {
        make(grid, runText, parts[4].trim());
      }
      Assert.areEqual(
        parts[5].trim(),
        markedIn(grid),
        parts[0] + ': the cells with a mark after'
      );
    }
  }

  // LOCK-4.13
  @IsTest
  static void theServerKeepsWhatTheEditorsGateKeeps() {
    for (String spec : GATE_CASES) {
      List<String> parts = spec.split(';', -1);
      ScheduleGrid start = gridOf(parts[1].trim(), parts[2].trim());
      ScheduleGrid working = gridOf(parts[1].trim(), parts[2].trim());
      String kept = '-';
      for (String runText : parts[3].trim().split(' / ')) {
        Integer first = Integer.valueOf(runText.substringBefore('|')) - 1;
        List<String> after = runText.substringAfter('|').split('\\+', -1);
        List<String> was = SlotIds.ofRow(working, 0);
        for (Integer i = 0; i < after.size(); i++) {
          working.rows[0][first + i] = tokenOf(after[i]);
        }
        LockGate.RowChange change = new LockGate.RowChange(start, null, 0);
        change.was = was;
        change.now = SlotIds.ofRow(working, 0);
        Integer b = LockGate.firstKept(change);
        // An Undo or Redo is not asked (its caller leaves it out).
        if (kept == '-' && b >= 0 && parts[4].trim() == '-') {
          kept = String.valueOf(b + 1);
        }
      }
      Assert.areEqual(parts[5].trim(), kept, parts[0]);
    }
  }

  /** Bunk 1's row as given, Bunk 2's empty; three blocks; the cells locked as given. */
  private static ScheduleGrid gridOf(String row, String locked) {
    ScheduleGrid grid = new ScheduleGrid();
    for (Integer b = 1; b <= 3; b++) {
      grid.blocks.add(new ScheduleGrid.Block('t' + b, 'Period ' + b));
    }
    grid.groups.add(new ScheduleGrid.GroupRef('g1', 'Bunk 1'));
    grid.groups.add(new ScheduleGrid.GroupRef('g2', 'Bunk 2'));
    grid.items.add(new ScheduleGrid.Item('F', 'f1', 'Flagpole'));
    grid.items.add(new ScheduleGrid.Item('A', 'a1', 'Swim'));
    grid.items.add(new ScheduleGrid.Item('F', 'f2', 'Chapel'));
    grid.items.add(new ScheduleGrid.Item('A', 'a2', 'Boating'));
    grid.rows.add(row.split(',', -1));
    grid.rows.add(new List<String>{ '', '', '' });
    for (String cell : words(locked)) {
      ScheduleGridLocks.put(grid, cellAt(cell), markOf(cell));
    }
    return grid;
  }

  /** A run on Bunk 1, made as SlotSaves makes it: the slots written, then GeneratedEdits.lock. */
  private static void make(ScheduleGrid grid, String runText, String target) {
    Integer first = Integer.valueOf(runText.substringBefore('|')) - 1;
    List<String> after = runText.substringAfter('|').split('\\+', -1);
    List<String> was = SlotIds.ofRow(grid, 0);
    SlotEdits.Run run = new SlotEdits.Run();
    run.groupId = 'g1';
    run.firstBlockId = grid.blocks[first].id;
    run.before = new List<String>();
    run.blockIds = new List<String>();
    for (Integer i = 0; i < after.size(); i++) {
      run.before.add(was[first + i]);
      run.blockIds.add(grid.blocks[first + i].id);
      grid.rows[0][first + i] = tokenOf(after[i]);
    }
    run.after = after;
    if (target != '-') {
      run.locksAfter = new List<String>();
      for (Integer i = 0; i < after.size(); i++) {
        run.locksAfter.add('');
      }
      for (String cell : words(target)) {
        Integer i = cellAt(cell)[1] - first;
        if (i >= 0 && i < after.size()) {
          run.locksAfter[i] = markOf(cell);
        }
      }
    }
    new GeneratedEdits()
      .lock(new SlotSaves.RunAt(run, new List<Integer>{ 0, first }, was), grid);
  }

  private static String tokenOf(String identity) {
    if (String.isBlank(identity)) {
      return '';
    }
    if (identity.startsWith(ScheduleGrid.CARRIES_ON)) {
      return ScheduleGrid.CARRIES_ON;
    }
    return String.valueOf(ITEMS.indexOf(identity) + 1);
  }

  /** "2" is Bunk 1's second block; "g2:2" Bunk 2's; whatever its mark ("2h"). */
  private static List<Integer> cellAt(String cell) {
    return new List<Integer>{
      cell.startsWith('g2:') ? 1 : 0,
      Integer.valueOf(cell.removeStart('g2:').left(1)) - 1
    };
  }

  /** The mark a cell is written with: "2" locked, "2h" changed by hand, "2b" both. */
  private static String markOf(String cell) {
    if (cell.endsWith('h')) {
      return ScheduleGridLocks.BY_HAND;
    }
    return cell.endsWith('b')
      ? ScheduleGridLocks.LOCKED_BY_HAND
      : ScheduleGridLocks.LOCKED;
  }

  private static String markedIn(ScheduleGrid grid) {
    Map<String, String> said = new Map<String, String>{
      ScheduleGridLocks.LOCKED => '',
      ScheduleGridLocks.BY_HAND => 'h',
      ScheduleGridLocks.LOCKED_BY_HAND => 'b'
    };
    List<String> cells = new List<String>();
    for (Integer g = 0; g < 2; g++) {
      for (Integer b = 0; b < 3; b++) {
        String mark = ScheduleGridLocks.markAt(grid, g, b);
        if (mark != '') {
          cells.add((g == 0 ? '' : 'g2:') + (b + 1) + said.get(mark));
        }
      }
    }
    return String.join(cells, ' ');
  }

  private static List<String> words(String text) {
    return String.isBlank(text) ? new List<String>() : text.split(' ');
  }
}
