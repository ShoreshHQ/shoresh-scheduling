/**
 * A hand edit's body and its Undo's, read in one pass with the runs typed (RunsBody, CORE-6.22):
 * the other fields as the usual read gives them, anything else left to the usual read so it is
 * refused in the same words, and each run written for the ask-first ticket with every field the
 * save takes (API-1.106).
 */
@IsTest
private class RunsBodyTest {
  private static final String RUN = '{"day":"2026-06-29","groupId":"g1","firstBlockId":"b1","before":["A:x"],"after":[""],"blockIds":["b1"]}';

  // CORE-6.22: text and null as the usual read gives them, the preview's lines a list of text,
  // the runs typed, and an Undo's held runs (and a rainy day's marks) typed inside it.
  @IsTest
  static void runsAreReadTypedAndTheRestAsSent() {
    Map<String, Object> read = RunsBody.read(
      '{"week":"Week 1","said":null,"preview":["Bunk 1 · Monday: Swim"],"runs":[' +
        RUN +
        ']}'
    );
    Assert.areEqual('Week 1', read.get('week'));
    Assert.isTrue(read.containsKey('said') && read.get('said') == null);
    Assert.areEqual(
      new List<Object>{ 'Bunk 1 · Monday: Swim' },
      read.get('preview')
    );
    List<SlotEdits.Run> runs = (List<SlotEdits.Run>) read.get('runs');
    Assert.areEqual(Date.newInstance(2026, 6, 29), runs[0].day);
    Assert.areEqual(runs, AgentCells.runsOf(read.get('runs')));
    // Runs sent as text are text, as the usual read gives them: no runs, refused alike.
    Assert.isTrue(
      AgentCells.runsOf(RunsBody.read('{"runs":"all"}').get('runs')).isEmpty()
    );

    Map<String, Object> undo = RunsBody.read(
      '{"week":"Week 1","held":{"a01":{"kind":"edit","seen":null,"runs":[' +
        RUN +
        '],"rain":[{"day":"2026-06-29","cells":[]}]}}}'
    );
    Map<String, Object> entry = (Map<String, Object>) ((Map<String, Object>) undo.get(
        'held'
      ))
      .get('a01');
    Assert.areEqual('edit', entry.get('kind'));
    SlotEdits.Edit edit = AgentUndoHeld.editOf(entry);
    Assert.areEqual('g1', edit.runs[0].groupId);
    Assert.areEqual(1, edit.rain.size());
  }

  // CORE-6.22: anything the usual read would read otherwise (a field that isn't text, a run with
  // a field Shoresh doesn't know, text after the body) is left to it, refused in its words.
  @IsTest
  static void anythingElseIsLeftToTheUsualRead() {
    for (
      String body : new List<String>{
        '{"change":5,"runs":[' +
        RUN +
        ']}',
        '{"change":true,"runs":[' +
        RUN +
        ']}',
        '{"change":{"a":1},"runs":[' +
        RUN +
        ']}',
        '{"preview":["a",2],"runs":[' +
        RUN +
        ']}',
        '{"runs":[{"day":"2026-06-29","colour":"red"}]}',
        '{"runs":[{"day":"Monday"}]}',
        '{"runs":[' +
        RUN +
        ']} and more',
        '[' +
        RUN +
        ']',
        '{"held":{"a01":{"kind":"edit","seen":7}}}',
        '{"held":{"a01":{"held":{}}}}',
        '{"held":{"a01":"edit"}}',
        'not JSON'
      }
    ) {
      Assert.isNull(RunsBody.read(body), body);
    }
  }

  // API-1.106: a run as the ticket reads it has every field SlotEdits.Run has, so changing any
  // one gives other text; the order the fields were sent in gives the same.
  @IsTest
  static void aRunAsTheTicketReadsItHasEveryField() {
    Map<String, Object> fields = (Map<String, Object>) JSON.deserializeUntyped(
      JSON.serialize(new SlotEdits.Run())
    );
    Assert.areEqual(
      fields.size(),
      RunsBody.RUN_FIELDS,
      'said writes every field of a run: ' + fields.keySet()
    );
    String full = '{"day":"2026-06-29","groupId":"g","firstBlockId":"b","before":["A:x"],"after":[""],"blockIds":["b"],"locksBefore":[""],"locksAfter":["1"]}';
    String same = '{"locksAfter":["1"],"after":[""],"blockIds":["b"],"locksBefore":[""],"before":["A:x"],"firstBlockId":"b","groupId":"g","day":"2026-06-29"}';
    String said = saidOf(full);
    Assert.areEqual(said, saidOf(same), 'fields in any order');
    Set<String> others = new Set<String>{ said };
    for (
      String changed : new List<String>{
        full.replace('2026-06-29', '2026-06-30'),
        full.replace('"groupId":"g"', '"groupId":"h"'),
        full.replace('"firstBlockId":"b"', '"firstBlockId":"c"'),
        full.replace('"before":["A:x"]', '"before":["A:y"]'),
        full.replace('"after":[""]', '"after":["A:x"]'),
        full.replace('"blockIds":["b"]', '"blockIds":["c"]'),
        full.replace('"locksBefore":[""]', '"locksBefore":["1"]'),
        full.replace('"locksAfter":["1"]', '"locksAfter":[""]'),
        full.replace('"before":["A:x"]', '"before":["A:x",""]'),
        full.replace('"locksAfter":["1"]', '"locksAfter":null')
      }
    ) {
      Assert.isTrue(others.add(saidOf(changed)), changed);
    }
  }

  /** The run in body ({"runs":[run]}) as the ticket reads it. */
  private static String saidOf(String run) {
    return RunsBody.said(
      ((List<SlotEdits.Run>) RunsBody.read('{"runs":[' + run + ']}')
        .get('runs'))[0]
    );
  }
}
