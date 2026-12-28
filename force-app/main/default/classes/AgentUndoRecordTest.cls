/**
 * The AI's Undo record (AgentUndoRecord), one kind at a time, against the shared examples
 * (staticresources/UndoRecordExamples.json) the connector's own test also reads
 * (connect/__tests__/undoRecord.test.js): each kind made here carries exactly the keys the
 * connector holds and sends back, and is read back here as it comes from the connector
 * (API-1.14, API-1.148, API-1.176). No records are needed: the record is made from ids alone.
 */
@IsTest
private class AgentUndoRecordTest {
  private static final String ZONE = 'America/New_York';

  private static List<Object> examples() {
    String ours = PackageSchema.namespace();
    StaticResource read = [
      SELECT Body
      FROM StaticResource
      WHERE Name = 'UndoRecordExamples' AND NamespacePrefix = :ours
      LIMIT 1
    ];
    return (List<Object>) ((Map<String, Object>) JSON.deserializeUntyped(
        read.Body.toString()
      ))
      .get('records');
  }

  /** SCHEDULE and VERSION as record ids; anything else as written. */
  private static Object filled(Object value) {
    if ('SCHEDULE'.equals(value)) {
      return UserInfo.getUserId();
    }
    if ('VERSION'.equals(value)) {
      return UserInfo.getOrganizationId();
    }
    return value;
  }

  private static Id idOf(Object value) {
    return value == null ? null : Id.valueOf((String) filled(value));
  }

  private static GeneratedWeek.LockChange lockChangeOf(Object value) {
    Map<String, Object> sent = (Map<String, Object>) value;
    GeneratedWeek.LockChange change = new GeneratedWeek.LockChange();
    change.action = (String) sent.get('action');
    String day = (String) sent.get('dateValue');
    change.dateValue = day == null ? null : Date.valueOf(day);
    change.groupId = (String) sent.get('groupId');
    change.blockId = (String) sent.get('blockId');
    return change;
  }

  /** The example's record, made by the maker it names, then its steps in order. */
  private static Map<String, Object> recordOf(Map<String, Object> example) {
    AgentUndoRecord.Made making = maker(example);
    for (Object each : (List<Object>) example.get('steps')) {
      step(making, (List<Object>) each);
    }
    return making.record();
  }

  private static AgentUndoRecord.Made maker(Map<String, Object> example) {
    Id schedule = idOf(example.get('schedule'));
    String label = (String) example.get('label');
    switch on (String) example.get('make') {
      when 'edit' {
        return AgentUndoRecord.edit(schedule, label);
      }
      when 'build' {
        return AgentUndoRecord.build(schedule, label);
      }
      when 'none' {
        return AgentUndoRecord.none(schedule, label);
      }
      when 'kept' {
        return AgentUndoRecord.kept(schedule, label);
      }
      when 'lock' {
        return AgentUndoRecord.lock(
          schedule,
          label,
          lockChangeOf(example.get('choice'))
        );
      }
      when 'undone' {
        return AgentUndoRecord.undone(schedule, label);
      }
    }
    Assert.fail('No maker for ' + example.get('make') + '.');
    return null;
  }

  private static void step(AgentUndoRecord.Made making, List<Object> step) {
    switch on (String) step[0] {
      when 'after' {
        making.after((String) step[1]);
      }
      when 'keeping' {
        making.keeping(idOf(step[1]), (String) step[2]);
      }
      when 'finding' {
        making.finding(cellsOf((List<Object>) step[1]));
      }
      when 'naming' {
        making.naming((String) step[1]);
      }
      when else {
        Assert.fail('No step ' + step[0] + '.');
      }
    }
  }

  private static List<GeneratedWeek.Cell> cellsOf(List<Object> written) {
    List<GeneratedWeek.Cell> cells = new List<GeneratedWeek.Cell>();
    for (Object each : written) {
      Map<String, Object> at = (Map<String, Object>) each;
      GeneratedWeek.Cell cell = new GeneratedWeek.Cell();
      cell.dateValue = Date.valueOf((String) at.get('dateValue'));
      cell.groupId = (String) at.get('groupId');
      cell.blockId = (String) at.get('blockId');
      cell.mark = (String) at.get('mark');
      cells.add(cell);
    }
    return cells;
  }

  /** The record as the connector sends it back: through JSON, as the answer carried it. */
  private static Map<String, Object> sentBack(Map<String, Object> record) {
    return (Map<String, Object>) JSON.deserializeUntyped(
      JSON.serialize(record)
    );
  }

  @IsTest
  static void eachKindIsMadeAsTheConnectorReadsIt() {
    List<Object> all = examples();
    Assert.isFalse(all.isEmpty());
    Set<String> kinds = new Set<String>();
    for (Object each : all) {
      Map<String, Object> example = (Map<String, Object>) each;
      String name = (String) example.get('name');
      Map<String, Object> back = sentBack(recordOf(example));
      // When it was made: a time, which the Yes says (API-1.176).
      Assert.isTrue(back.remove('made') instanceof String, name);
      Map<String, Object> expected = new Map<String, Object>();
      Map<String, Object> record = (Map<String, Object>) example.get('record');
      for (String key : record.keySet()) {
        expected.put(key, filled(record.get(key)));
      }
      // Every key, null ones too, and nothing more.
      Assert.areEqual(expected, back, name);
      kinds.add((String) record.get('kind'));
    }
    Assert.areEqual(
      new Set<String>{ 'edit', 'build', 'none', 'kept', 'lock', 'undone' },
      kinds
    );
  }

  @IsTest
  static void eachKindIsReadBackAsItWasMade() {
    for (Object each : examples()) {
      Map<String, Object> example = (Map<String, Object>) each;
      String name = (String) example.get('name');
      Map<String, Object> record = (Map<String, Object>) example.get('record');
      Map<String, Object> back = sentBack(recordOf(example));
      Map<String, Object> held = AgentUndoRecord.heldAt(
        new Map<String, Object>{
          'held' => new Map<String, Object>{ UserInfo.getUserId() => back }
        },
        UserInfo.getUserId()
      );
      Assert.areEqual(record.get('kind'), AgentUndoRecord.kindOf(held), name);
      Assert.areEqual(record.get('label'), AgentUndoRecord.labelOf(held), name);
      Assert.areEqual(record.get('seen'), AgentUndoRecord.seenOf(held), name);
      Assert.areEqual(
        record.get('version_name'),
        AgentUndoRecord.versionNameOf(held),
        name
      );
      if (record.get('version') != null) {
        Assert.areEqual(
          UserInfo.getOrganizationId(),
          AgentUndoRecord.versionOf(held),
          name
        );
      }
      Assert.isTrue(
        AgentUndoRecord.madeSaid(held, ZONE).startsWith(' It was made on '),
        name
      );
    }
  }

  @IsTest
  static void nothingHeldIsReadAsNothing() {
    Assert.isNull(AgentUndoRecord.heldAt(new Map<String, Object>(), null));
    Assert.isNull(
      AgentUndoRecord.heldAt(
        new Map<String, Object>{ 'held' => 'everything' },
        UserInfo.getUserId()
      )
    );
    Assert.isNull(
      AgentUndoRecord.heldAt(
        new Map<String, Object>{
          'held' => new Map<String, Object>{ UserInfo.getUserId() => 'edit' }
        },
        UserInfo.getUserId()
      )
    );
    Assert.isNull(AgentUndoRecord.kindOf(null));
  }

  // API-1.176: a change held with no time it can read still says so.
  @IsTest
  static void aTimeThatCantBeReadIsSaid() {
    String cant = ' Shoresh can\'t tell when that change was made.';
    Assert.areEqual(cant, AgentUndoRecord.madeSaid(null, ZONE));
    Assert.areEqual(
      cant,
      AgentUndoRecord.madeSaid(new Map<String, Object>(), ZONE)
    );
    Assert.areEqual(
      cant,
      AgentUndoRecord.madeSaid(
        new Map<String, Object>{ 'made' => 'last Tuesday' },
        ZONE
      )
    );
  }

  @IsTest
  static void aHandEditsRunsBackAreReadOrRefused() {
    Map<String, Object> held = sentBack(
      AgentUndoRecord.edit(UserInfo.getUserId(), 'Rainy Monday')
        .after('rev-3')
        .record()
    );
    held.put(
      'rain',
      new List<Object>{
        new Map<String, Object>{
          'day' => '2026-07-06',
          'cells' => new List<Object>{ 'cell-1' }
        }
      }
    );
    Assert.isNull(AgentUndoRecord.runsSentOf(held));
    SlotEdits.Edit edit = AgentUndoRecord.editOf(held);
    Assert.areEqual(Date.newInstance(2026, 7, 6), edit.rain[0].day);
    Assert.areEqual(new List<String>{ 'cell-1' }, edit.rain[0].cells);

    // Nothing readable to send back: refused, nothing changed.
    held.put('rain', new List<Object>{ 'Monday' });
    try {
      AgentUndoRecord.editOf(held);
      Assert.fail('An edit with nothing to send back was read.');
    } catch (SchedulingException e) {
      Assert.isTrue(
        e.getMessage().startsWith('That change could not be read.')
      );
    }
  }
}
