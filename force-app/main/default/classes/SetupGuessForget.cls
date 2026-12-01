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
 * history (a camp narrowed to read-only, ADR 0001 point 7). Only guesses about records this
 * request saved, or a person who can edit it said looks right on (touched), are ever deleted:
 * never an Id a caller hands in.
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
  // The records this request saved, or said looks right on with edit access: the only records
  // whose guesses Write deletes.
  private static Set<String> touched = new Set<String>();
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

  /** Looks right, by a person who can edit the record (SetupGuessConfirm checks first). */
  public static void lookedAt(Id recordId, String field) {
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

  /** Records a save of this request is changing (from their triggers). */
  private static void saving(Set<Id> recordIds) {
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
        throw new ShoreshException(
          ScreenErrors.messageOf(outcomes[i].getErrors()[0])
        );
      }
    }
    return events;
  }

  // ---------- from the records' triggers ----------

  /** Activities saved (before update): times a week changed. */
  public static void activitiesSaved(
    List<Activity__c> rows,
    Map<Id, Activity__c> before
  ) {
    saving(before.keySet());
    Map<Id, Set<String>> changed = new Map<Id, Set<String>>();
    for (Activity__c row : rows) {
      if (
        SetupGuessValues.often(row) !=
        SetupGuessValues.often(before.get(row.Id))
      ) {
        changed.put(row.Id, new Set<String>{ SetupGuessValues.OFTEN });
      }
    }
    fields(changed);
  }

  /** Places saved (before update): how many groups fit changed. */
  public static void locationsSaved(
    List<Location__c> rows,
    Map<Id, Location__c> before
  ) {
    saving(before.keySet());
    Map<Id, Set<String>> changed = new Map<Id, Set<String>>();
    for (Location__c row : rows) {
      if (row.GroupsThatFit__c != before.get(row.Id).GroupsThatFit__c) {
        changed.put(row.Id, new Set<String>{ SetupGuessValues.FITS });
      }
    }
    fields(changed);
  }

  /** Groups saved (before update): moved to another division. */
  public static void groupsSaved(
    List<Group__c> rows,
    Map<Id, Group__c> before
  ) {
    saving(before.keySet());
    Map<Id, Set<String>> changed = new Map<Id, Set<String>>();
    for (Group__c row : rows) {
      if (row.Division__c != before.get(row.Id).Division__c) {
        changed.put(row.Id, new Set<String>{ SetupGuessValues.DIVISION });
      }
    }
    fields(changed);
  }

  /** Who can do an activity added, changed or taken away (rows as saved, and as they were). */
  public static void eligibilitiesSaved(
    List<ActivityEligibility__c> rows,
    List<ActivityEligibility__c> before
  ) {
    Map<Id, Set<String>> changed = new Map<Id, Set<String>>();
    for (
      List<ActivityEligibility__c> side : new List<List<ActivityEligibility__c>>{
        rows,
        before
      }
    ) {
      for (
        ActivityEligibility__c row : side == null
          ? new List<ActivityEligibility__c>()
          : side
      ) {
        if (row.Activity__c != null) {
          changed.put(row.Activity__c, new Set<String>{ SetupGuessValues.WHO });
        }
      }
    }
    saving(changed.keySet());
    fields(changed);
  }

  /** A linked choice's periods added, changed or taken away (rows as saved, and as they were). */
  public static void linkedChoiceTimesSaved(
    List<LinkedChoiceTime__c> rows,
    List<LinkedChoiceTime__c> before
  ) {
    Map<Id, Set<String>> changed = new Map<Id, Set<String>>();
    for (
      List<LinkedChoiceTime__c> side : new List<List<LinkedChoiceTime__c>>{
        rows,
        before
      }
    ) {
      for (
        LinkedChoiceTime__c row : side == null
          ? new List<LinkedChoiceTime__c>()
          : side
      ) {
        if (row.LinkedChoice__c != null) {
          changed.put(
            row.LinkedChoice__c,
            new Set<String>{ SetupGuessValues.PERIODS }
          );
        }
      }
    }
    saving(changed.keySet());
    fields(changed);
  }
}
