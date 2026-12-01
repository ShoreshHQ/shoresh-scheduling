/**
 * ELECT-4.12: what one gesture on a linked choice may change, checked by the one save every door
 * uses (LinkedChoiceSaves: the Electives screen's editor and an AI's make_linked_choice and
 * change_linked_choice), so each refuses the same things in the same words. A name is at most 80
 * characters (what the field holds). A period ticked is where the set sits on a working schedule
 * now (LinkedChoicePlaces, as the editor's small week offers it), one the linked choice already
 * has, or one the caller saw it holding (a mis-clicked untick ticked back, ADR 0018 choice 42). A division ticked is one of the season's where the set sits (every one of the season when
 * it sits nowhere), or one it already names, as the editor's chips offer them. While it applies to
 * All it names no division. Unticking is never refused. Reads only what a gesture ticks, and
 * more only to word a refusal. In user mode.
 */
public with sharing class LinkedChoiceChecks {
  public static final Integer LONGEST_NAME = 80;
  private static final String NOTHING = ' Nothing was changed.';

  private ElectiveSet__c electiveSet;
  private LinkedChoice__c choice;
  private LinkedChoicePlaces.Places places;
  private Set<String> placedKeys;
  private CampLabels words;

  /**
   * electiveSet: Id, Name, Season__c, Season__r.Camp__c. choice: the linked choice held, with its
   * Times__r and Coverages__r and AppliesTo__c; null for a new one. places: where the set sits, when
   * the caller has read it already; null reads it if a tick needs it.
   */
  public LinkedChoiceChecks(
    ElectiveSet__c electiveSet,
    LinkedChoice__c choice,
    LinkedChoicePlaces.Places places
  ) {
    this.electiveSet = electiveSet;
    this.choice = choice;
    this.places = places;
  }

  /** A name longer than the field holds, refused before anything is read. */
  public static void refuseLongName(String name) {
    if (name != null && name.trim().length() > LONGEST_NAME) {
      throw new ShoreshException(
        '"' +
          name.trim().left(LONGEST_NAME) +
          '…" is longer than ' +
          LONGEST_NAME +
          ' characters.' +
          NOTHING
      );
    }
  }

  /** Refuses what the editor would not offer; returns quietly otherwise. */
  public void refuse(LinkedChoiceSaves.Edit edit) {
    refuseDivisionsWhileAll(edit);
    refusePeriodsNotThere(edit);
    refuseDivisionsNotThere(edit);
  }

  private void refuseDivisionsWhileAll(LinkedChoiceSaves.Edit edit) {
    String appliesTo =
      edit.appliesTo ?? (choice == null ? 'All' : choice.AppliesTo__c);
    if (
      appliesTo == 'All' &&
      !(idsOf(edit.divisionsOn).isEmpty() && idsOf(edit.divisionsOff).isEmpty())
    ) {
      throw new ShoreshException(
        (choice == null ? 'It' : '"' + choice.Name + '"') +
          ' applies to All, so it names no ' +
          labels().pluralInSentence('Division') +
          '.' +
          NOTHING
      );
    }
  }

  private void refusePeriodsNotThere(LinkedChoiceSaves.Edit edit) {
    Set<String> held = new Set<String>();
    if (choice != null) {
      for (LinkedChoiceTime__c row : choice.Times__r) {
        held.add(row.Weekday__c + '|' + row.TimeBlock__c);
      }
      // Seen held by the caller: only of a linked choice there is.
      for (
        LinkedChoiceSaves.Period seen : LinkedChoiceRows.periodsOf(
          edit.seenPeriods
        )
      ) {
        held.add(seen.weekday + '|' + seen.blockId);
      }
    }
    for (LinkedChoiceSaves.Period each : LinkedChoiceRows.periodsOf(edit.periodsOn)) {
      String key = each.weekday + '|' + each.blockId;
      if (!held.contains(key) && !placed().contains(key)) {
        throw new ShoreshException(
          electiveSet.Name +
            ' isn\'t at ' +
            periodWords(each) +
            ' on any schedule.' +
            missing() +
            NOTHING
        );
      }
    }
  }

  private void refuseDivisionsNotThere(LinkedChoiceSaves.Edit edit) {
    Set<Id> asked = new Set<Id>(idsOf(edit.divisionsOn));
    asked.remove(null);
    if (choice != null) {
      for (Coverage__c row : choice.Coverages__r) {
        asked.remove(row.Division__c);
      }
    }
    if (asked.isEmpty()) {
      return;
    }
    Set<Id> there = new Set<Id>();
    for (LinkedChoicePlaces.Cell cell : places().cells) {
      there.addAll(cell.divisionIds);
    }
    Map<Id, Division__c> found = new Map<Id, Division__c>(
      [
        SELECT Id, Name, NoDivision__c, Program__r.Season__c
        FROM Division__c
        WHERE Id IN :asked
        WITH USER_MODE
      ]
    );
    for (Id divisionId : asked) {
      Division__c division = found.get(divisionId);
      Boolean offered =
        division != null &&
        division.Program__r.Season__c == electiveSet.Season__c &&
        // DIV-1.1: a holding record is no division.
        division.NoDivision__c != true &&
        (there.isEmpty() || there.contains(divisionId));
      if (!offered) {
        throw new ShoreshException(
          electiveSet.Name +
            ' has no ' +
            labels().singularInSentence('Division') +
            (division == null ? '' : ' "' + division.Name + '"') +
            ' to choose here.' +
            NOTHING
        );
      }
    }
  }

  /** Where the set sits, as "Monday|<block>". */
  private Set<String> placed() {
    if (placedKeys == null) {
      placedKeys = new Set<String>();
      for (LinkedChoicePlaces.Cell cell : places().cells) {
        placedKeys.add(cell.weekday + '|' + cell.blockId);
      }
    }
    return placedKeys;
  }

  private LinkedChoicePlaces.Places places() {
    places = places ?? LinkedChoicePlaces.of(electiveSet.Id);
    return places;
  }

  /** "Friday Period 1", the day as the season says it (read only for a refusal). */
  private String periodWords(LinkedChoiceSaves.Period period) {
    DayWords.use(electiveSet.Season__c);
    List<TimeBlock__c> blocks = [
      SELECT Name
      FROM TimeBlock__c
      WHERE Id = :period.blockId
      WITH USER_MODE
    ];
    return DayWords.sayWeekday(period.weekday) +
      (blocks.isEmpty() ? '' : ' ' + blocks[0].Name);
  }

  /** " Not every schedule could be read…", when that's so. */
  private String missing() {
    return places().complete
      ? ''
      : ' Not every schedule could be read, so some places ' +
        electiveSet.Name +
        ' sits may be missing.';
  }

  private CampLabels labels() {
    words = words ?? CampLabels.forCamp(electiveSet.Season__r.Camp__c);
    return words;
  }

  private static List<Id> idsOf(List<Id> ids) {
    return ids == null ? new List<Id>() : ids;
  }
}
