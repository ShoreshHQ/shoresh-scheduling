/**
 * The linked choices editor's saves (electives slice E8; repo ADR 0018 choices 38 to 44; desktop
 * BundleEditor.jsx and ElectiveSetDetail.jsx). Each gesture is one save, as the desktop writes
 * each click: a linked choice made with its first period, its name, who it applies to, a period
 * ticked or unticked, a division ticked or unticked. A change says only what it changes, so a
 * period ticked twice is the same as once and two people ticking different periods never undo
 * each other. Every door checks the same things here (ELECT-4.12, LinkedChoiceChecks): the
 * screen's editor and an AI's make and change. All or none, in user mode; LinkedChoiceTriggers
 * keep the rows inside the season.
 */
public with sharing class LinkedChoiceSaves {
  public static final Set<String> APPLIES_TO = new Set<String>{
    'All',
    'OnlyThese',
    'AllExcept'
  };
  private static final Set<String> WEEKDAYS = new Set<String>{
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday'
  };

  /** What one gesture changes. Blank parts are left as they are. */
  public class Edit {
    // The linked choice; blank for a new one, made under offeringId.
    public Id id;
    public Id offeringId;
    public String name;
    public String appliesTo;
    // What the name and who it applies to showed when the person changed them (CORE-6.26).
    public String seenName;
    public String seenAppliesTo;
    public List<Period> periodsOn = new List<Period>();
    public List<Period> periodsOff = new List<Period>();
    // Periods the person saw it holding (the editor while its details are open; an AI as it
    // read it): one may be ticked back where the set no longer sits (ELECT-4.12, ADR 0018
    // choice 42).
    public List<Period> seenPeriods = new List<Period>();
    public List<Id> divisionsOn = new List<Id>();
    public List<Id> divisionsOff = new List<Id>();
  }

  /** A period of the week: a weekday and a time block. */
  public class Period {
    public String weekday;
    public Id blockId;
  }

  /** Saves one gesture; returns the linked choice's Id. */
  public static Id save(Edit edit) {
    return save(edit, null);
  }

  /**
   * The same, where the caller has already read where the set sits (an AI's request, which
   * found the periods and divisions it names there); null reads it if a tick needs it.
   */
  public static Id save(Edit edit, LinkedChoicePlaces.Places places) {
    if (edit == null || (edit.id == null && edit.offeringId == null)) {
      throw ScreenRequests.notSent(
        'That change',
        'LinkedChoiceSaves: an edit with no linked choice or offering'
      );
    }
    refuseUnknownValues(edit);
    LinkedChoiceChecks.refuseLongName(edit.name);
    Savepoint before = Database.setSavepoint();
    try {
      LinkedChoice__c choice = edit.id == null
        ? made(edit, places)
        : changed(edit, places);
      LinkedChoiceRows.savePeriods(choice, edit);
      LinkedChoiceRows.saveDivisions(choice, edit);
      return choice.Id;
    } catch (Exception e) {
      Database.rollback(before);
      throw e;
    }
  }

  private static void refuseUnknownValues(Edit edit) {
    if (edit.appliesTo != null && !APPLIES_TO.contains(edit.appliesTo)) {
      throw ScreenRequests.notSent(
        'That change',
        'LinkedChoiceSaves: unknown appliesTo ' + edit.appliesTo
      );
    }
    for (Period each : LinkedChoiceRows.periodsOf(edit.periodsOn)) {
      if (!WEEKDAYS.contains(each.weekday) || each.blockId == null) {
        throw ScreenRequests.notSent(
          'That time',
          'LinkedChoiceSaves: a period with an unknown day or no time block'
        );
      }
    }
  }

  /** A new linked choice of the offering, after the set's others. */
  private static LinkedChoice__c made(
    Edit edit,
    LinkedChoicePlaces.Places places
  ) {
    List<Offering__c> found = [
      SELECT
        Id,
        ElectiveSet__c,
        ElectiveSet__r.Id,
        ElectiveSet__r.Name,
        ElectiveSet__r.Season__c,
        ElectiveSet__r.Season__r.Camp__c
      FROM Offering__c
      WHERE Id = :edit.offeringId
      WITH USER_MODE
    ];
    if (found.isEmpty()) {
      throw new SchedulingException(
        AgentRefusal.withFix(
          'That ' +
            CampLabels.modelTermsOnly().singularInSentence('Offering') +
            ' is no longer there.',
          'Reload the page.'
        )
      );
    }
    Offering__c offering = found[0];
    refuseBlankName(edit.name, offering.ElectiveSet__r.Season__r.Camp__c);
    new LinkedChoiceChecks(offering.ElectiveSet__r, null, places).refuse(edit);
    List<AggregateResult> most = [
      SELECT MAX(SortOrder__c) highest
      FROM LinkedChoice__c
      WHERE ElectiveSet__c = :offering.ElectiveSet__c
      WITH USER_MODE
    ];
    Decimal highest = (Decimal) most[0].get('highest');
    LinkedChoice__c choice = new LinkedChoice__c(
      ElectiveSet__c = offering.ElectiveSet__c,
      Offering__c = offering.Id,
      Name = edit.name.trim(),
      AppliesTo__c = edit.appliesTo == null ? 'All' : edit.appliesTo,
      SortOrder__c = highest == null ? 1 : highest + 1
    );
    Database.insert(choice, AccessLevel.USER_MODE);
    return held(choice.Id);
  }

  /** The linked choice with its name and who it applies to as the gesture says. */
  private static LinkedChoice__c changed(
    Edit edit,
    LinkedChoicePlaces.Places places
  ) {
    LinkedChoice__c choice = held(edit.id);
    LinkedChoiceSeen.refuseChanged(edit, choice);
    if (edit.name != null) {
      refuseBlankName(edit.name, choice.ElectiveSet__r.Season__r.Camp__c);
    }
    new LinkedChoiceChecks(choice.ElectiveSet__r, choice, places).refuse(edit);
    LinkedChoice__c changes = new LinkedChoice__c(Id = choice.Id);
    Boolean changing = false;
    if (edit.name != null) {
      changes.Name = edit.name.trim();
      changing = true;
    }
    if (edit.appliesTo != null) {
      changes.AppliesTo__c = edit.appliesTo;
      changing = true;
    }
    if (changing) {
      Database.update(changes, AccessLevel.USER_MODE);
    }
    return choice;
  }

  /**
   * The linked choice, its periods and divisions, held for this save: two saves of one linked
   * choice take turns, so a period ticked by both is added once.
   */
  private static LinkedChoice__c held(Id choiceId) {
    if (
      [
          SELECT Id
          FROM LinkedChoice__c
          WHERE Id = :choiceId
          WITH USER_MODE
          FOR UPDATE
        ]
        .isEmpty()
    ) {
      throw new SchedulingException(
        AgentRefusal.withFix(
          'That ' +
            wordsOfGone(choiceId).singularInSentence('LinkedChoice') +
            ' is no longer there.',
          'Reload the page.'
        )
      );
    }
    return [
      SELECT
        Id,
        Name,
        AppliesTo__c,
        ElectiveSet__c,
        ElectiveSet__r.Id,
        ElectiveSet__r.Name,
        ElectiveSet__r.Season__c,
        ElectiveSet__r.Season__r.Camp__c,
        (SELECT Id, Weekday__c, TimeBlock__c FROM Times__r),
        (SELECT Id, Division__c FROM Coverages__r)
      FROM LinkedChoice__c
      WHERE Id = :choiceId
      WITH USER_MODE
    ];
  }

  /**
   * The camp's words for a linked choice deleted since (read from the Recycle Bin, in user mode);
   * the standard words when even that can't say which camp it was in.
   */
  private static CampLabels wordsOfGone(Id choiceId) {
    for (LinkedChoice__c gone : [
      SELECT ElectiveSet__r.Season__r.Camp__c
      FROM LinkedChoice__c
      WHERE Id = :choiceId
      WITH USER_MODE
      ALL ROWS
    ]) {
      Id campId = gone.ElectiveSet__r?.Season__r?.Camp__c;
      if (campId != null) {
        return CampLabels.forCamp(campId);
      }
    }
    return CampLabels.modelTermsOnly();
  }

  /** A linked choice's name is what a sheet says, so it can't be blank. */
  private static void refuseBlankName(String name, Id campId) {
    if (String.isBlank(name)) {
      CampLabels labels = CampLabels.forCamp(campId);
      throw new SchedulingException(
        'Give the ' +
          labels.singularInSentence('LinkedChoice') +
          ' a name: it is what a sheet says to choose it.'
      );
    }
  }
}
