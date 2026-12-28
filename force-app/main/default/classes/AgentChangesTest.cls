/**
 * The person's own changes through an agent or the command line (docs/protocol/api.md API-1.11
 * to API-1.14, API-1.148): /v1/schedule_cell (the run typing works out, as the connector sends it)
 * and /v1/undo_last_change (what the connector holds for the conversation) on
 * GeneratedTestData's camp, whose first Generate puts Gym games in every group's Period 2.
 */
@IsTest
private class AgentChangesTest {
  // What the last answer left for the connector to hold for Undo.
  private static Map<String, Object> undo;
  private static final String WHERE_A = 'Group A · Monday · Period 2';

  /** Week 1 of Main in the test camp's season, with more fields. */
  private static Map<String, Object> week(Map<String, Object> more) {
    Map<String, Object> body = new Map<String, Object>{
      'season' => [
        SELECT Name
        FROM Season__c
        WHERE Id = :GeneratedTestData.ids.get('Season')
        WITH SYSTEM_MODE
      ]
      .Name,
      'week' => 'Week 1',
      'program' => 'Main'
    };
    body.putAll(more);
    return body;
  }

  /**
   * Group A's Monday Period 2 typed in with activity, as the connector sends it (one block, the
   * activity's length here): the run from what the agent saw there (was) to it.
   */
  private static Map<String, Object> cell(String was, String activity) {
    Map<String, Id> ids = GeneratedTestData.ids;
    return week(
      new Map<String, Object>{
        'change' => 'Placed ' +
        activity +
        ' · ' +
        WHERE_A,
        'said' => '',
        'runs' => new List<Object>{
          new Map<String, Object>{
            'day' => '2026-06-29',
            'groupId' => ids.get('Group A'),
            'firstBlockId' => ids.get('Period 2'),
            'blockIds' => new List<Object>{ ids.get('Period 2') },
            'before' => new List<Object>{ GeneratedTestData.a(was) },
            'after' => new List<Object>{ GeneratedTestData.a(activity) },
            'locksBefore' => new List<Object>{ '' }
          }
        }
      }
    );
  }

  /**
   * Sends body to the web address; answers [status, sentence]. A cell change hands back the week
   * as read now unless the test says what the agent saw (seen).
   */
  private static List<Object> send(String address, Map<String, Object> body) {
    if (address == 'schedule_cell' && !body.containsKey('revision')) {
      body.put('revision', GeneratedTestData.weekNow());
    }
    RestContext.request = new RestRequest();
    RestContext.request.requestURI = '/services/apexrest/v1/' + address;
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();
    if (address == 'schedule_cell') {
      AgentCell.post();
    } else if (address == 'lock_cells') {
      AgentLock.post();
    } else {
      AgentAskFirstTestCalls.answer(new AgentUndo());
    }
    Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    undo = AgentUndoTestCalls.undoIn(RestContext.response);
    return new List<Object>{
      RestContext.response.statusCode,
      answer.get('message')
    };
  }

  private static String periodTwo(Id draftId) {
    return GeneratedTestData.slots(draftId, GeneratedTestData.at(0, 0))[
      GeneratedTestData.PERIOD_2
    ];
  }

  /** Undo of the cell change sent, as the connector sends it after that change's answer. */
  private static Map<String, Object> undoOf(Map<String, Object> sent) {
    return week(
      new Map<String, Object>{
        'held' => AgentUndoTestCalls.held(
          AgentUndoTestCalls.editHeld(undo, (List<Object>) sent.get('runs'))
        )
      }
    );
  }

  // API-1.11, API-1.12, API-1.148
  @IsTest
  static void aCellChangeIsTheScreensHandEditAndKeepsNoVersion() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Test.startTest();
      Id draftId = GeneratedTestData.generated();
      Integer before = Limits.getQueries();
      List<Object> answer = send('schedule_cell', cell('Gym games', 'Soccer'));
      Integer used = Limits.getQueries() - before;
      Test.stopTest();
      Assert.areEqual(200, answer[0], String.valueOf(answer[1]));
      Assert.areEqual('Placed Soccer · ' + WHERE_A + '.', answer[1]);
      Assert.areEqual(GeneratedTestData.a('Soccer'), periodTwo(draftId));
      // The screen's hand edit marks what it fills (LOCK-1.1): so does this.
      Assert.areEqual(
        ScheduleGridLocks.BY_HAND,
        ScheduleGridLocks.markAt(
          ScheduleDays.read(draftId)[0].grid,
          GeneratedTestData.GROUP_A,
          GeneratedTestData.PERIOD_2
        )
      );
      // As on the screen, no version: what Undo needs goes back to the connector instead.
      Assert.areEqual(0, GeneratedTestData.versions());
      Assert.areEqual('edit', undo.get('kind'));
      Assert.areEqual('Placed Soccer · ' + WHERE_A, undo.get('label'));
      Assert.areEqual(String.valueOf(draftId), undo.get('schedule'));
      Assert.areEqual(GeneratedTestData.weekNow(), undo.get('seen'));
      Assert.isTrue(used < 33, 'A cell change used ' + used + ' queries');
    }
  }

  /** The screen's Lock of Group B's Monday, as Generated Schedule sends it from the week it read. */
  private static GeneratedWeek.Locked screenLocksGroupB(
    Id draftId,
    String screenRead
  ) {
    GeneratedWeek.LockChange lock = new GeneratedWeek.LockChange();
    lock.action = GeneratedWeek.LOCK;
    lock.dateValue = GeneratedTestData.MONDAY;
    lock.groupId = GeneratedTestData.ids.get('Group B');
    return GeneratedScheduleController.setLocks(
      draftId,
      new List<GeneratedWeek.LockChange>{ lock },
      screenRead
    );
  }

  // LOCK-4.8, API-1.13: AI over screen. The AI read the week, then the person locked Group B's
  // Monday; the AI's change hands back the week it read, so it is refused with nothing changed,
  // and one without seen is refused, never compared with the week read in its place.
  @IsTest
  static void anAiCellChangeFromAnOlderReadIsRefused() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      String aiRead = GeneratedTestData.weekNow();
      Test.startTest();
      GeneratedWeek.Locked screen = screenLocksGroupB(draftId, aiRead);
      Map<String, Object> asked = cell('Gym games', 'Soccer');
      asked.put('revision', aiRead);
      List<Object> answer = send('schedule_cell', asked);
      asked.put('revision', null);
      List<Object> unseen = send('schedule_cell', asked);
      Test.stopTest();
      Assert.isFalse(screen.conflict, 'Screen lock: ' + screen.message);
      Assert.areEqual(409, answer[0], 'AI change: ' + answer[1]);
      Assert.areEqual(ScheduleDaySaves.CHANGED_SINCE, answer[1]);
      Assert.areEqual(400, unseen[0], 'No seen: never read in its place');
      Assert.areEqual(AgentSchedules.SAY_SEEN, unseen[1]);
      Assert.areEqual(GeneratedTestData.a('Gym games'), periodTwo(draftId));
      Assert.areEqual(0, GeneratedTestData.versions());
    }
  }

  // LOCK-4.8: screen over AI. The person read the week, then the AI changed a cell; the
  // screen's Lock from its older read is a conflict, so it never builds on a week it didn't see.
  @IsTest
  static void aScreenChangeAfterAnAiCellChangeIsAConflict() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      String screenRead = GeneratedTestData.weekNow();
      Test.startTest();
      List<Object> answer = send('schedule_cell', cell('Gym games', 'Soccer'));
      GeneratedWeek.Locked screen = screenLocksGroupB(draftId, screenRead);
      Test.stopTest();
      Assert.areEqual(200, answer[0], 'AI change: ' + answer[1]);
      Assert.isTrue(screen.conflict, 'The screen read the week before');
      Assert.areEqual(GeneratedTestData.a('Soccer'), periodTwo(draftId));
    }
  }

  // API-1.13
  @IsTest
  static void aCellSomeoneElseChangedIsAConflictWithTheScreensWords() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Test.startTest();
      Id draftId = GeneratedTestData.generated();
      // The agent saw Soccer there; the cell holds Gym games.
      List<Object> answer = send('schedule_cell', cell('Soccer', 'Swim'));
      Test.stopTest();
      Assert.areEqual(409, answer[0], String.valueOf(answer[1]));
      Assert.areEqual(
        'Changed by someone else since you read the week: Placed Swim · ' +
          WHERE_A +
          '. Nothing was changed.',
        answer[1]
      );
      Assert.areEqual(GeneratedTestData.a('Gym games'), periodTwo(draftId));
      Assert.areEqual(0, GeneratedTestData.versions());
    }
  }

  // API-1.13
  @IsTest
  static void aLockTheRunDidntSeeIsNeverCovered() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Test.startTest();
      Id draftId = GeneratedTestData.generated();
      GeneratedWeek.LockChange lock = new GeneratedWeek.LockChange();
      lock.action = GeneratedWeek.LOCK;
      lock.dateValue = GeneratedTestData.MONDAY;
      lock.groupId = ids.get('Group A');
      lock.blockId = ids.get('Period 2');
      GeneratedScheduleController.setLocks(
        draftId,
        new List<GeneratedWeek.LockChange>{ lock },
        WeekTickets.stamp(ScheduleDays.read(draftId))
      );
      List<Object> answer = send('schedule_cell', cell('Gym games', 'Soccer'));
      Test.stopTest();
      // The connector refuses it first in the screen's words ("Locked: ..."); a run that
      // didn't see the lock is never made over it.
      Assert.areEqual(409, answer[0]);
      Assert.areEqual(GeneratedTestData.a('Gym games'), periodTwo(draftId));
      Assert.areEqual(0, GeneratedTestData.versions());
    }
  }

  /** Undo's question, as Shoresh asks it with nobody saying yes yet. */
  private static String undoAsked(Map<String, Object> body) {
    RestContext.request = new RestRequest();
    RestContext.request.requestURI = '/services/apexrest/v1/undo_last_change';
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = Blob.valueOf(JSON.serialize(body));
    RestContext.response = new RestResponse();
    AgentRequest.answer(new AgentUndo());
    return (String) ((Map<String, Object>) JSON.deserializeUntyped(
        RestContext.response.responseBody.toString()
      ))
      .get('preview');
  }

  // API-1.176: one connector serves every chat of an AI app, so Undo's question (the person's
  // Yes) names the change it takes back and when it was made, on the camp's clock; a change held
  // with no time says that can't be told.
  @IsTest
  static void undosQuestionSaysWhatItTakesBackAndWhenThatWasMade() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      GeneratedTestData.generated();
      Test.startTest();
      Map<String, Object> sent = cell('Gym games', 'Soccer');
      send('schedule_cell', sent);
      Object made = undo.get('made');
      Map<String, Object> entry = AgentUndoTestCalls.editHeld(
        undo,
        (List<Object>) sent.get('runs')
      );
      entry.put('made', '2026-07-07T18:42:00.000Z');
      String said = undoAsked(
        week(
          new Map<String, Object>{ 'held' => AgentUndoTestCalls.held(entry) }
        )
      );
      entry.remove('made');
      String untimed = undoAsked(
        week(
          new Map<String, Object>{ 'held' => AgentUndoTestCalls.held(entry) }
        )
      );
      Test.stopTest();
      Assert.isInstanceOfType(made, String.class, 'The answer says when');
      Assert.isTrue(
        said.startsWith(
          'This undoes "Placed Soccer · ' + WHERE_A + '" in Week 1'
        ),
        said
      );
      Assert.isTrue(
        said.endsWith(' It was made on Tuesday, Jul 7, 2026 at 2:42 PM.'),
        said
      );
      Assert.isTrue(
        untimed.endsWith(' Shoresh can\'t tell when that change was made.'),
        untimed
      );
    }
  }

  // API-1.176: a Rebuild's Undo question names the version it brings back and when it was made.
  @IsTest
  static void aRebuildsUndoQuestionSaysWhenItWasMade() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      // The week as Rebuild kept it, and the week now: an Undo its yes can do (API-1.181).
      Schedule__c draft = [
        SELECT Id, Program__c, Week__c, Origin__c, EngineOption__c
        FROM Schedule__c
        WHERE Id = :draftId
        WITH SYSTEM_MODE
      ];
      List<ScheduleDays.DayGrid> days = ScheduleDays.read(draftId);
      Id kept = ManualVersions.keepAutomatically(draft, 'Before Rebuild', days);
      // Made as Rebuild makes it, then sent back as the connector holds it, at a known moment.
      Map<String, Object> entry = (Map<String, Object>) JSON.deserializeUntyped(
        JSON.serialize(
          AgentUndoRecord.build(draftId, 'Rebuild')
            .after(WeekTickets.stamp(days))
            .keeping(kept, 'Before Rebuild')
            .record()
        )
      );
      entry.put('made', '2026-07-07T18:42:00.000Z');
      Test.startTest();
      String said = undoAsked(
        week(
          new Map<String, Object>{ 'held' => AgentUndoTestCalls.held(entry) }
        )
      );
      Test.stopTest();
      Assert.isTrue(said.startsWith('This undoes "Rebuild" in Week 1'), said);
      Assert.isTrue(said.contains('goes back to "Before Rebuild"'), said);
      Assert.isTrue(
        said.endsWith(' It was made on Tuesday, Jul 7, 2026 at 2:42 PM.'),
        said
      );
    }
  }

  // LOCK-5.2, API-1.176: a cell the person changed by hand since the agent read it, holding the
  // same: the change is made, and what the connector holds for Undo names their mark.
  @IsTest
  static void aCellChangeSaysTheHandEditItFoundForItsUndo() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      AgentUndoTestCalls.changedByHand(draftId);
      Test.startTest();
      List<Object> answer = send('schedule_cell', cell('Gym games', 'Soccer'));
      Test.stopTest();
      Assert.areEqual(200, answer[0], String.valueOf(answer[1]));
      Assert.areEqual(GeneratedTestData.a('Soccer'), periodTwo(draftId));
      Assert.areEqual(
        AgentUndoTestCalls.changedByHandFound(),
        undo.get('marks_found')
      );
    }
  }

  // LOCK-4.13: the lock gate is the server's too. A change an AI sends over a lock it saw, or
  // naming the locks to leave as only an Undo does, is refused, nothing changed: the person unlocks
  // first (unlock_cells), as on the screen.
  @IsTest
  static void anAiChangeNeverOverwritesALockedCellEvenOneItSaw() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Test.startTest();
      Id draftId = GeneratedTestData.generated();
      GeneratedWeek.LockChange lock = new GeneratedWeek.LockChange();
      lock.action = GeneratedWeek.LOCK;
      lock.dateValue = GeneratedTestData.MONDAY;
      lock.groupId = ids.get('Group A');
      lock.blockId = ids.get('Period 2');
      GeneratedScheduleController.setLocks(
        draftId,
        new List<GeneratedWeek.LockChange>{ lock },
        WeekTickets.stamp(ScheduleDays.read(draftId))
      );
      Map<String, Object> sawIt = cell('Gym games', 'Soccer');
      Map<String, Object> run = (Map<String, Object>) ((List<Object>) sawIt.get(
        'runs'
      ))[0];
      run.put('locksBefore', new List<Object>{ ScheduleGridLocks.LOCKED });
      List<Object> answer = send('schedule_cell', sawIt);
      Assert.areEqual(400, answer[0], String.valueOf(answer[1]));
      Assert.areEqual('Locked: ' + WHERE_A, answer[1]);
      Map<String, Object> asUndo = cell('Gym games', 'Soccer');
      Map<String, Object> undoRun = (Map<String, Object>) ((List<Object>) asUndo.get(
        'runs'
      ))[0];
      undoRun.put('locksBefore', new List<Object>{ ScheduleGridLocks.LOCKED });
      undoRun.put('locksAfter', new List<Object>{ '' });
      answer = send('schedule_cell', asUndo);
      Test.stopTest();
      Assert.areEqual(400, answer[0], String.valueOf(answer[1]));
      Assert.isTrue(
        String.valueOf(answer[1]).startsWith('That change could not be read.'),
        String.valueOf(answer[1])
      );
      Assert.areEqual(GeneratedTestData.a('Gym games'), periodTwo(draftId));
      Assert.isTrue(
        ScheduleGridLocks.isLocked(ScheduleDays.read(draftId)[0].grid, 0, 1)
      );
      Assert.areEqual(0, GeneratedTestData.versions());
    }
  }

  // API-1.176, API-1.14: what the connector held can't be read. A time it can't read is said as
  // that, never guessed; a hand edit held with no runs back is refused in plain words, with
  // nothing undone (a refusal, 400), and rain marks it can't read are left out.
  @IsTest
  static void undoOfWhatCantBeReadSaysSoAndUndoesNothing() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      Test.startTest();
      Map<String, Object> sent = cell('Gym games', 'Soccer');
      send('schedule_cell', sent);
      Map<String, Object> entry = AgentUndoTestCalls.editHeld(
        undo,
        (List<Object>) sent.get('runs')
      );
      entry.put('made', 'last Tuesday');
      String untimed = undoAsked(
        week(
          new Map<String, Object>{ 'held' => AgentUndoTestCalls.held(entry) }
        )
      );
      entry.put('runs', new List<Object>());
      entry.put('rain', new List<Object>{ 'not a day' });
      List<Object> unread = send(
        'undo_last_change',
        week(
          new Map<String, Object>{ 'held' => AgentUndoTestCalls.held(entry) }
        )
      );
      Test.stopTest();
      Assert.isTrue(
        untimed.endsWith(' Shoresh can\'t tell when that change was made.'),
        untimed
      );
      Assert.areEqual(400, unread[0], String.valueOf(unread[1]));
      Assert.areEqual(
        'That change could not be read. Download Shoresh\'s connector again from Settings in Shoresh.',
        unread[1]
      );
      Assert.areEqual(GeneratedTestData.a('Soccer'), periodTwo(draftId));
    }
  }

  // An Undo that names a mark there is none of was made up: refused, nothing undone.
  @IsTest
  static void anUndoThatNamesNoMarkIsRefused() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      Test.startTest();
      Map<String, Object> sent = cell('Gym games', 'Soccer');
      send('schedule_cell', sent);
      Map<String, Object> entry = AgentUndoTestCalls.editHeld(
        undo,
        (List<Object>) sent.get('runs')
      );
      ((Map<String, Object>) ((List<Object>) entry.get('runs'))[0])
        .put('locksAfter', new List<Object>{ '4' });
      List<Object> answer = send(
        'undo_last_change',
        week(
          new Map<String, Object>{ 'held' => AgentUndoTestCalls.held(entry) }
        )
      );
      Test.stopTest();
      Assert.areEqual(400, answer[0], String.valueOf(answer[1]));
      Assert.isTrue(
        String.valueOf(answer[1]).startsWith('That change could not be read.'),
        String.valueOf(answer[1])
      );
      Assert.areEqual(GeneratedTestData.a('Soccer'), periodTwo(draftId));
      Assert.areEqual(
        ScheduleGridLocks.BY_HAND,
        ScheduleGridLocks.markAt(ScheduleDays.read(draftId)[0].grid, 0, 1)
      );
    }
  }

  // API-1.14: Undo is the screen's: the runs back through the same save, no version kept, once.
  @IsTest
  static void undoSendsTheRunsBackAndKeepsNoVersion() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      Test.startTest();
      Map<String, Object> sent = cell('Gym games', 'Soccer');
      send('schedule_cell', sent);
      Map<String, Object> asked = undoOf(sent);
      List<Object> undone = send('undo_last_change', asked);
      Map<String, Object> left = undo;
      String mark = ScheduleGridLocks.markAt(
        ScheduleDays.read(draftId)[0].grid,
        GeneratedTestData.GROUP_A,
        GeneratedTestData.PERIOD_2
      );
      // Taken back: the connector holds nothing more for the week, as a page's Undo spent.
      List<Object> again = send(
        'undo_last_change',
        week(new Map<String, Object>{ 'held' => new Map<String, Object>() })
      );
      Test.stopTest();
      Assert.areEqual(200, undone[0], String.valueOf(undone[1]));
      Assert.areEqual('Undone: Placed Soccer · ' + WHERE_A + '.', undone[1]);
      Assert.areEqual(GeneratedTestData.a('Gym games'), periodTwo(draftId));
      Assert.areEqual('', mark, 'The mark the edit made is taken back with it');
      Assert.areEqual(0, GeneratedTestData.versions());
      Assert.areEqual('undone', left.get('kind'));
      Assert.areEqual(400, again[0]);
      Assert.isTrue(
        String.valueOf(again[1])
          .startsWith(
            'Nothing to undo: no change to Week 1 (Generated Schedule) made through your AI is held.'
          ),
        String.valueOf(again[1])
      );
    }
  }

  // API-1.14: a Lock between a change and its Undo, as on the screen: its answer says the week
  // as it left it and what it chose, and the Undo the connector then sends (the runs back, from
  // the week the Lock left, its lock kept) is made.
  @IsTest
  static void undoGoesOnPastALockAsOnTheScreen() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      Test.startTest();
      Map<String, Object> sent = cell('Gym games', 'Soccer');
      send('schedule_cell', sent);
      Map<String, Object> edit = undo;
      // The edit left the cell theirs to change; the person then locks it.
      List<Object> locked = send(
        'lock_cells',
        week(
          new Map<String, Object>{
            'day' => 'Monday',
            'group' => 'Group A',
            'time' => 'Period 2',
            'seen' => GeneratedTestData.weekNow()
          }
        )
      );
      Map<String, Object> lock = undo;
      // The connector's Undo: the edit, from the week as the Lock left it (its marks now, and the
      // cell the Lock chose left locked).
      Map<String, Object> held = AgentUndoTestCalls.editHeld(
        edit,
        (List<Object>) sent.get('runs')
      );
      held.put('seen', lock.get('seen'));
      ((Map<String, Object>) ((List<Object>) held.get('runs'))[0])
        .put('locksAfter', new List<Object>{ ScheduleGridLocks.LOCKED });
      List<Object> undone = send(
        'undo_last_change',
        week(new Map<String, Object>{ 'held' => AgentUndoTestCalls.held(held) })
      );
      Test.stopTest();
      Assert.areEqual(200, locked[0], String.valueOf(locked[1]));
      Assert.areEqual('Locked Group A · Monday · Period 2.', locked[1]);
      Assert.areEqual('lock', lock.get('kind'));
      Assert.areEqual(GeneratedWeek.LOCK, lock.get('action'));
      Assert.areEqual(
        String.valueOf(GeneratedTestData.ids.get('Period 2')),
        lock.get('blockId')
      );
      Assert.areEqual('2026-06-29', lock.get('dateValue'));
      Assert.areEqual(
        String.valueOf(GeneratedTestData.ids.get('Group A')),
        lock.get('groupId')
      );
      Assert.areEqual(200, undone[0], String.valueOf(undone[1]));
      Assert.areEqual(GeneratedTestData.a('Gym games'), periodTwo(draftId));
      Assert.areEqual(
        ScheduleGridLocks.LOCKED,
        ScheduleGridLocks.markAt(
          ScheduleDays.read(draftId)[0].grid,
          GeneratedTestData.GROUP_A,
          GeneratedTestData.PERIOD_2
        ),
        'The cell the Lock chose stays locked'
      );
      Assert.areEqual(0, GeneratedTestData.versions());
    }
  }

  // API-1.14
  @IsTest
  static void undoNeverTakesBackSomeoneElsesNewerChange() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      SlotRunsTestData.useBlocks(
        new List<Id>{
          ids.get('Period 1'),
          ids.get('Period 2'),
          ids.get('Lunch')
        }
      );
      Id draftId = GeneratedTestData.generated();
      Test.startTest();
      Map<String, Object> sent = cell('Gym games', 'Soccer');
      send('schedule_cell', sent);
      Map<String, Object> asked = undoOf(sent);
      // Then a hand edit on screen, of Group B's Monday Period 2.
      GeneratedTestData.handEdits(
        draftId,
        new List<SlotEdits.Edit>{
          SlotRunsTestData.edit(
            SlotRunsTestData.at(
              GeneratedTestData.MONDAY,
              ids.get('Group B'),
              ids.get('Period 2')
            ),
            new List<String>{ GeneratedTestData.a('Gym games') },
            new List<String>{ '' }
          )
        },
        WeekTickets.stamp(ScheduleDays.read(draftId))
      );
      List<Object> undone = send('undo_last_change', asked);
      Test.stopTest();
      Assert.areEqual(409, undone[0]);
      Assert.areEqual(ScheduleDaySaves.CHANGED_SINCE, undone[1]);
      Assert.areEqual(GeneratedTestData.a('Soccer'), periodTwo(draftId));
    }
  }

  // API-1.11: the person's own access, no more
  @IsTest
  static void someoneWithoutTheAppChangesNothing() {
    Id draftId;
    Map<String, Object> asked;
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      draftId = GeneratedTestData.generated();
      asked = cell('Gym games', 'Soccer');
    }
    System.runAs(TestData.outsider()) {
      Test.startTest();
      List<Object> answer = send('schedule_cell', asked);
      Test.stopTest();
      Assert.areEqual(400, answer[0]);
      Assert.areEqual(
        'You can\'t change schedules in Shoresh. A Salesforce admin can give you the "Shoresh Scheduler" permission set.',
        answer[1]
      );
    }
    Assert.areEqual(GeneratedTestData.a('Gym games'), periodTwo(draftId));
  }

  // API-1.13
  @IsTest
  static void aChangedCellLosesItsBuildReasonAsOnScreen() {
    System.runAs(TestData.scheduler()) {
      Map<String, Id> ids = GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      String monday = String.valueOf(GeneratedTestData.MONDAY);
      Database.update(
        new Schedule__c(
          Id = draftId,
          EngineNotes__c = JSON.serialize(
            new Map<String, Object>{
              'v' => 1,
              'open' => new List<Object>{
                new List<String>{
                  monday,
                  ids.get('Group A'),
                  ids.get('Period 2'),
                  'full'
                },
                new List<String>{
                  monday,
                  ids.get('Group B'),
                  ids.get('Period 2'),
                  'full'
                }
              },
              'blank' => new List<Object>(),
              'floor' => new Map<String, Object>{ 'kind' => 'frame' }
            }
          )
        ),
        AccessLevel.USER_MODE
      );
      Test.startTest();
      List<Object> answer = send('schedule_cell', cell('Gym games', 'Soccer'));
      Test.stopTest();
      Assert.areEqual(200, answer[0], String.valueOf(answer[1]));
      Map<String, Object> notes = (Map<String, Object>) JSON.deserializeUntyped(
        [
          SELECT EngineNotes__c
          FROM Schedule__c
          WHERE Id = :draftId
          WITH SYSTEM_MODE
        ]
        .EngineNotes__c
      );
      List<Object> open = (List<Object>) notes.get('open');
      Assert.areEqual(1, open.size());
      Assert.areEqual(ids.get('Group B'), ((List<Object>) open[0])[1]);
      Assert.isNull(notes.get('floor'));
    }
  }

  // API-1.13, API-1.25: a group, time block or station named in a cell is found as every name is
  // (FoundByName): spelled exactly so wins over a look-alike; two look-alikes are asked about.
  @IsTest
  static void lookAlikeNamesAreRefusedNamingBoth() {
    Assert.areEqual(
      1,
      FoundByName.at(new List<String>{ 'Bunk 1', 'Bunk 2' }, 'bunk 2', 'groups')
    );
    Assert.areEqual(
      -1,
      FoundByName.at(new List<String>{ 'Bunk 1' }, '', 'groups')
    );
    Assert.areEqual(
      0,
      FoundByName.at(
        new List<String>{ 'Bunk 1', 'bunk  1' },
        'Bunk 1',
        'groups'
      )
    );
    try {
      FoundByName.at(
        new List<String>{ 'Bunk 1', 'bunk  1' },
        'BUNK-1',
        'groups'
      );
      Assert.fail('Expected look-alike names to be refused');
    } catch (SchedulingException e) {
      Assert.areEqual(
        '"Bunk 1" and "bunk  1" are both groups with that name, so Shoresh can\'t tell which you mean. Nothing was changed.',
        e.getMessage()
      );
    }
  }
}
