/**
 * Forgets what an import guessed (SetupGuesses, ADR 0006 §21) once a person has had their say:
 * Looks right (SetupGuessConfirm), a change to the field, or a merge's choice. The records'
 * triggers call it, so every path counts the same: Camp Setup, Salesforce's record page, a list
 * import, an Undo, the AI (MEMO-8.2). Each guess forgotten is kept as an event, as every answer
 * forgotten is (MEMO-7.3). A record deleted keeps its guesses: no read shows a guess about a
 * record that is gone, and one brought back comes back as it was (MEMO-8.3).
 *
 * The read is in system mode and the write (Write) without sharing, on purpose (ADR 0001 point 6;
 * reviewer notes, register row 15): a guess goes with its record, so whoever may change the
 * record forgets the guess, whatever their access to the camp's remembered answers and their
 * history (a camp narrowed to read-only, ADR 0001 point 7). Write deletes only guesses about the
 * records in touched, and only two methods add to it, both public, not global, so only the
 * package's own code can call them: fromTrigger, refused unless a trigger is running
 * (Trigger.isExecuting, true for any of the package's code inside any trigger, so it is the
 * caller's trigger, not the record's, that it proves), and lookedAt, refused unless
 * UserRecordAccess says the person can edit the record. Both take record Ids from their caller;
 * those guards are what limit them. picked adds nothing: it forgets only a record already in
 * touched.
 * One query, and none when nothing it watches changed or every guess it would forget was looked
 * for already in this request and isn't there; then the writes.
 */
public with sharing class SetupGuessForget {
  // Guesses looked for in this request and not there. A large save comes 200 rows at a time (Copy
  // season's who-can-do-it rows), so each is looked for once, not once per 200 (CORE-6.22). Only
  // an absence is kept: a guess forgotten in a save that is then rolled back is looked for again.
  // Any answer saved (ImportAnswers, LearnedUndo) starts it again (anew).
  private static Set<String> notGuessed = new Set<String>();
  // Activities and linked choices made in this request, since the last answer saved: nothing can
  // have been guessed about them yet, so who can do them and their periods, added after them
  // (an import, Copy season), are looked for not at all.
  private static Set<Id> madeNow = new Set<Id>();
  // The records this request's triggers saved, or Looks right named with edit access: the only
  // records whose guesses Write deletes.
  private static Set<String> touched = new Set<String>();
  // As the screens refuse a save without access (ScreenErrors).
  private static final String NO_ACCESS = 'You don\'t have access to change this. Ask the person who set it up, or a Salesforce admin.';
  // A caller outside a record's trigger (never a person's words: a bug).
  private static final String ONLY_A_SAVE = 'Only a record\'s own save forgets what was guessed about it.';
  // Tests only: someone else forgets the guesses between this read and its delete.
  @TestVisible
  private static Boolean goneFirst = false;

  /** Answers were saved: what was not there may be now. */
  public static void anew() {
    notGuessed.clear();
    madeNow.clear();
  }

  /** Records just made (after insert): no guess is about them until an answer is saved. */
  public static void made(Set<Id> recordIds) {
    madeNow.addAll(recordIds);
  }

  /**
   * Looks right: refused, with the screens' words, unless the person can edit the record
   * (UserRecordAccess, register row 4).
   */
  public static void lookedAt(Id recordId, String field) {
    if (!canEdit(recordId)) {
      throw new SchedulingException(NO_ACCESS);
    }
    touched.add(String.valueOf(recordId));
    fields(new Map<Id, Set<String>>{ recordId => new Set<String>{ field } });
  }

  /**
   * A field a person picked in a save of this request, even to the value guessed ("Same
   * location?"'s number that fits). Only a record this request saved is forgotten.
   */
  public static void picked(Id recordId, String field) {
    fields(new Map<Id, Set<String>>{ recordId => new Set<String>{ field } });
  }

  /** The person may edit the record: the platform's answer about them. */
  private static Boolean canEdit(Id recordId) {
    List<UserRecordAccess> access = [
      SELECT RecordId, HasEditAccess
      FROM UserRecordAccess
      WHERE UserId = :UserInfo.getUserId() AND RecordId = :recordId
      WITH SYSTEM_MODE
    ];
    return !access.isEmpty() && access[0].HasEditAccess;
  }

  /** Records a save of this request is changing: only from their triggers. */
  private static void saving(Set<Id> recordIds) {
    if (!Trigger.isExecuting) {
      throw new SchedulingException(ONLY_A_SAVE);
    }
    for (Id recordId : recordIds) {
      touched.add(String.valueOf(recordId));
    }
  }

  /** Forgets these fields' guesses: record Id -> the fields a person has had their say on. */
  private static void fields(Map<Id, Set<String>> fieldsOf) {
    Set<String> guesses = new Set<String>();
    for (Id recordId : fieldsOf.keySet()) {
      if (madeNow.contains(recordId)) {
        continue;
      }
      for (String field : fieldsOf.get(recordId)) {
        guesses.add(SetupGuessValues.guessOf(recordId, field));
      }
    }
    guesses.removeAll(notGuessed);
    if (guesses.isEmpty()) {
      return;
    }
    List<ImportAnswer__c> rows = [
      SELECT
        Id,
        Camp__c,
        Guess__c,
        QuestionKey__c,
        Answer__c,
        Shape__c,
        FromSuggestion__c
      FROM ImportAnswer__c
      WHERE Guess__c IN :guesses
      WITH SYSTEM_MODE
    ];
    Set<String> absent = new Set<String>(guesses);
    for (ImportAnswer__c row : rows) {
      absent.remove(row.Guess__c);
    }
    notGuessed.addAll(absent);
    new Write().forget(rows);
  }

  /**
   * Deletes the guesses about records this request touched, each kept as an event. One already
   * gone (someone else's Looks right or save in the meantime) is simply gone: the save goes on,
   * and only what this deleted is kept. Without sharing on purpose (register row 15): a camp
   * narrowed to read-only still lets its schedulers change their records. Only this write.
   */
  private without sharing class Write {
    void forget(List<ImportAnswer__c> rows) {
      List<ImportAnswer__c> mine = touchedOnly(rows);
      if (mine.isEmpty()) {
        return;
      }
      if (goneFirst) {
        Database.delete(mine, true, AccessLevel.SYSTEM_MODE);
      }
      List<LearnedEvent__c> events = eventsFor(
        mine,
        Database.delete(mine, false, AccessLevel.SYSTEM_MODE)
      );
      if (!events.isEmpty()) {
        Database.insert(events, AccessLevel.SYSTEM_MODE);
      }
    }
  }

  /** The guesses about records this request touched; never any other. */
  private static List<ImportAnswer__c> touchedOnly(List<ImportAnswer__c> rows) {
    List<ImportAnswer__c> result = new List<ImportAnswer__c>();
    for (ImportAnswer__c row : rows) {
      if (touched.contains(row.Guess__c.substringBefore('|'))) {
        result.add(row);
      }
    }
    return result;
  }

  /**
   * An event for each guess deleted; one already gone is simply gone, and anything else refuses
   * the save in the screens' words.
   */
  private static List<LearnedEvent__c> eventsFor(
    List<ImportAnswer__c> rows,
    List<Database.DeleteResult> outcomes
  ) {
    List<LearnedEvent__c> events = new List<LearnedEvent__c>();
    for (Integer i = 0; i < outcomes.size(); i++) {
      if (outcomes[i].isSuccess()) {
        events.add(LearnedEvents.of(LearnedEvents.FORGOTTEN, rows[i]));
      } else if (
        outcomes[i].getErrors()[0].getStatusCode() !=
        StatusCode.ENTITY_IS_DELETED
      ) {
        throw new SchedulingException(
          ScreenErrors.messageOf(outcomes[i].getErrors()[0])
        );
      }
    }
    return events;
  }

  /**
   * From a record's trigger (SetupGuessTriggers): the records the save is changing, and the
   * fields of them changed. Refused outside a trigger.
   */
  public static void fromTrigger(
    Set<Id> savedIds,
    Map<Id, Set<String>> changed
  ) {
    saving(savedIds);
    fields(changed);
  }
}
