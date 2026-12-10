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
    // A field a run doesn't have is passed over, as the usual read typed runs (no slow read).
    List<SlotEdits.Run> withMore = (List<SlotEdits.Run>) RunsBody.read(
        '{"runs":[{"day":"2026-06-29","groupId":"g1","colour":"red"}]}'
      )
      .get('runs');
    Assert.areEqual('g1', withMore[0].groupId);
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
    SlotEdits.Edit edit = AgentUndoRecord.editOf(entry);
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
        '{"week":"Week 1","runs":[' + RUN,
        'not JSON'
      }
    ) {
      Assert.isNull(RunsBody.read(body), body);
    }
  }

  // API-1.106: a run as the ticket reads it has every field SlotEdits.Run has: each set alone
  // gives its own text, found from the class as Salesforce writes it (none listed here by hand),
  // so a field added to the class and left out of said fails here. The order the fields were sent
  // in gives the same text; another value, one item more or a list left out, another.
  @IsTest
  static void aRunAsTheTicketReadsItHasEveryField() {
    Map<String, Object> fields = (Map<String, Object>) JSON.deserializeUntyped(
      JSON.serialize(new SlotEdits.Run())
    );
    Assert.isTrue(fields.containsKey('groupId'), String.valueOf(fields));
    Set<String> written = new Set<String>{ RunsBody.said(new SlotEdits.Run()) };
    for (String field : fields.keySet()) {
      SlotEdits.Run run = withOnly(field);
      Assert.isNotNull(run, 'No value of a known kind sets ' + field);
      Assert.isTrue(
        written.add(RunsBody.said(run)),
        'said leaves out ' + field
      );
    }

    String full = '{"day":"2026-06-29","groupId":"g","firstBlockId":"b","before":["A:x"],"after":[""],"blockIds":["b"],"locksBefore":[""],"locksAfter":["1"]}';
    String same = '{"locksAfter":["1"],"after":[""],"blockIds":["b"],"locksBefore":[""],"before":["A:x"],"firstBlockId":"b","groupId":"g","day":"2026-06-29"}';
    String said = saidOf(full);
    Assert.areEqual(said, saidOf(same), 'fields in any order');
    Set<String> others = new Set<String>{ said };
    for (
      String changed : new List<String>{
        full.replace('"before":["A:x"]', '"before":["A:y"]'),
        full.replace('"before":["A:x"]', '"before":["A:x",""]'),
        full.replace('"locksAfter":["1"]', '"locksAfter":null'),
        full.replace('"locksAfter":["1"]', '"locksAfter":[]')
      }
    ) {
      Assert.isTrue(others.add(saidOf(changed)), changed);
    }
  }

  /**
   * A run with only that field set, to the first kind of value it takes (a date or text, a list
   * of text, a number, yes or no); null when none does.
   */
  private static SlotEdits.Run withOnly(String field) {
    for (
      Object value : new List<Object>{
        '2026-07-01',
        new List<Object>{ 'x' },
        7,
        true
      }
    ) {
      try {
        SlotEdits.Run run = (SlotEdits.Run) JSON.deserialize(
          JSON.serialize(new Map<String, Object>{ field => value }),
          SlotEdits.Run.class
        );
        Map<String, Object> asWritten = (Map<String, Object>) JSON.deserializeUntyped(
          JSON.serialize(run)
        );
        if (asWritten.get(field) != null) {
          return run;
        }
      } catch (Exception e) {
        // Not this kind of value: the next.
        continue;
      }
    }
    return null;
  }

  /** The run in body ({"runs":[run]}) as the ticket reads it. */
  private static String saidOf(String run) {
    return RunsBody.said(
      ((List<SlotEdits.Run>) RunsBody.read('{"runs":[' + run + ']}')
        .get('runs'))[0]
    );
  }
}
