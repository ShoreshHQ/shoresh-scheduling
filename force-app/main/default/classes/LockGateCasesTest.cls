/**
 * The rulebook's lock gate cases (rulebook/cases/locks/cases.json) passed by today's lock gate,
 * LockGate.firstKept (LOCK-4.13): the same cases the Rust core passes. A case's row is Bunk 1's,
 * its locks the row's before the change (none: nothing in the day is locked); the reply is the
 * first locked block the change would alter, from 0, or null. Synthetic rows only.
 */
@IsTest
private class LockGateCasesTest {
  // Cases from rulebook/cases/locks/cases.json (npm run rulebook:apex).
  private static final List<String> CASES = new List<String>{
    '{"id":"lock-001","name":"Changes a locked cell","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["","A:a1",""],"now":["","A:a2",""],"locked":["","1",""]},"reply":{"answer":{"kept":1}}}',
    '{"id":"lock-002","name":"Clears a locked cell","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["","A:a1",""],"now":["","",""],"locked":["","1",""]},"reply":{"answer":{"kept":1}}}',
    '{"id":"lock-003","name":"Fills a cell locked empty","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["","",""],"now":["","A:a1",""],"locked":["","1",""]},"reply":{"answer":{"kept":1}}}',
    '{"id":"lock-004","name":"Puts a fixed activity back where it is locked empty","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["","",""],"now":["F:f1","",""],"locked":["1","",""]},"reply":{"answer":{"kept":0}}}',
    '{"id":"lock-005","name":"Leaves a locked cell in its run as it is","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["","A:a1",""],"now":["","A:a1","A:a2"],"locked":["","1",""]},"reply":{"answer":{"kept":null}}}',
    '{"id":"lock-006","name":"Makes a locked placement longer","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["","A:a1",""],"now":["","A:a1","^A:a1"],"locked":["","1",""]},"reply":{"answer":{"kept":1}}}',
    '{"id":"lock-007","name":"Makes a locked placement shorter","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["","A:a1","^A:a1"],"now":["","A:a1",""],"locked":["","1","1"]},"reply":{"answer":{"kept":2}}}',
    '{"id":"lock-008","name":"Cuts the end off a placement locked at its start","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["","A:a1","^A:a1"],"now":["","A:a1",""],"locked":["","1",""]},"reply":{"answer":{"kept":1}}}',
    '{"id":"lock-009","name":"Places next to a locked placement","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["","A:a1",""],"now":["","A:a1","A:a2"],"locked":["","1",""]},"reply":{"answer":{"kept":null}}}',
    '{"id":"lock-010","name":"Changes a cell when nothing in the day is locked","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["","A:a1",""],"now":["","A:a2",""],"locked":[]},"reply":{"answer":{"kept":null}}}',
    '{"id":"lock-011","name":"Changes a cell of a row with no lock, when another row has one","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["","",""],"now":["","A:a1",""],"locked":["","",""]},"reply":{"answer":{"kept":null}}}',
    '{"id":"lock-012","name":"Finds a locked cell a later change alters","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["","A:a1","A:a2"],"now":["","A:a1",""],"locked":["","","1"]},"reply":{"answer":{"kept":2}}}',
    '{"id":"lock-013","name":"Capitals count: an item written otherwise is a change","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["","A:a1",""],"now":["","a:a1",""],"locked":["","1",""]},"reply":{"answer":{"kept":1}}}',
    '{"id":"lock-014","name":"Only \\"1\\" is a lock","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["","A:a1",""],"now":["","A:a2",""],"locked":["","x",""]},"reply":{"answer":{"kept":null}}}',
    '{"id":"lock-015","name":"The first locked cell in block order is the one kept","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["A:a1","A:a2",""],"now":["","",""],"locked":["1","1",""]},"reply":{"answer":{"kept":0}}}',
    '{"id":"lock-017","name":"A carry-on cell in the first block that changes asks of no block before it","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["^A:a1","",""],"now":["A:a2","",""],"locked":["","1",""]},"reply":{"answer":{"kept":null}}}',
    '{"id":"lock-016","name":"Only the blocks the change holds are compared","protocol":["LOCK-4.13"],"ask":{"call":"lockGate","was":["A:a1","",""],"now":["A:a2"],"locked":["1","",""]},"reply":{"answer":{"kept":0}}}'
  };
  // End of the cases.

  // LOCK-4.13
  @IsTest
  static void theLockGatePassesTheRulebooksCases() {
    List<Map<String, Object>> cases = RulebookCases.read(CASES);
    Assert.isFalse(cases.isEmpty(), 'no lock gate case');
    for (Map<String, Object> testCase : cases) {
      Map<String, Object> ask = (Map<String, Object>) testCase.get('ask');
      ScheduleGrid grid = new ScheduleGrid();
      List<String> locked = RulebookCases.texts(ask.get('locked'));
      if (!locked.isEmpty()) {
        grid.locks.add(locked);
      }
      LockGate.RowChange change = new LockGate.RowChange(grid, null, 0);
      change.was = RulebookCases.texts(ask.get('was'));
      change.now = RulebookCases.texts(ask.get('now'));
      Integer b = LockGate.firstKept(change);
      RulebookCases.assertReply(
        testCase,
        new Map<String, Object>{
          'answer' => new Map<String, Object>{ 'kept' => b < 0 ? null : b }
        }
      );
    }
  }
}
