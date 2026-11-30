/**
 * elective_looks_right: Camp Setup's Confirm on a proposed offering, through an agent or the
 * command line (docs/protocol/api.md API-1.101). Web address /v1/elective_looks_right, POST
 * {season, elective_set, activity, seen}. It is the screen's own save of the row's Confirm
 * (SetupTablesController.saveRow with Proposed off, proposed as seen), done only while the
 * offering, locked, is still proposed as the AI read it (seen "guessed"); otherwise refused
 * (409), nothing changed.
 */
@RestResource(urlMapping='/v1/elective_looks_right')
global with sharing class AgentConfirmProposed implements AgentRequest.Change {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'elective_set',
    'activity',
    'seen'
  };
  private static final String NOTHING = ' Nothing was changed.';
  // The camp's words, for what is refused (CORE-1.0).
  private CampLabels words;

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentConfirmProposed());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  public String run(Map<String, Object> body) {
    Season__c season = AgentChangeCampWords.seasonOf(
      AgentFields.text(body, 'season')
    );
    words = CampLabels.forCamp(season.Camp__c);
    String activity = AgentFields.text(body, 'activity');
    String setName = AgentFields.text(body, 'elective_set');
    refuseUnsaid(body, activity);
    // Locked first: no one else's save comes between this read and the Confirm.
    Offering__c now = onlyOne(
      [
        SELECT Id, Proposed__c, ElectiveSet__r.Name, Activity__r.Name
        FROM Offering__c
        WHERE
          ElectiveSet__r.Season__c = :season.Id
          AND Activity__r.Name = :activity
        WITH USER_MODE
        FOR UPDATE
      ],
      activity,
      setName
    );
    String named =
      '"' +
      now.Activity__r.Name +
      '" in ' +
      now.ElectiveSet__r.Name;
    if (!now.Proposed__c) {
      throw new AgentWeeks.ConflictException(
        named +
          ' isn\'t guessed now: someone said it looks right since.' +
          NOTHING +
          ' read_guessed_electives says what is guessed.'
      );
    }
    RowSaves.Result result;
    try {
      // The row's Confirm, saved as Camp Setup's table saves it (ADR 0011).
      result = SetupTablesController.saveRow(
        new Offering__c(Id = now.Id, Proposed__c = false),
        new Offering__c(Id = now.Id, Proposed__c = true),
        null
      );
    } catch (Exception e) {
      throw new ShoreshException(ScreenErrors.words(e) + NOTHING);
    }
    if (!result.saved()) {
      throw new AgentWeeks.ConflictException(
        'Someone else changed ' + named + ' since.' + NOTHING
      );
    }
    return 'Confirmed ' +
      named +
      ': it is offered now, and ' +
      words.pluralInSentence('Camper') +
      ' can get ' +
      words.withArticle('Seats') +
      ' in it.';
  }

  /** No activity, or no seen "guessed", is refused before anything is read. */
  private static void refuseUnsaid(Map<String, Object> body, String activity) {
    if (String.isBlank(activity)) {
      throw new ShoreshException(
        'Say which activity is offered (activity), as read_guessed_electives said it.'
      );
    }
    if (AgentFields.text(body, 'seen') != 'guessed') {
      throw new ShoreshException(
        'Say what read_guessed_electives said it is (seen: "guessed"), so one marked Looks right since isn\'t marked again.'
      );
    }
  }

  /**
   * The offering named, in the elective set asked about when the activity is in two; refused in
   * the camp's words.
   */
  private Offering__c onlyOne(
    List<Offering__c> found,
    String activity,
    String setName
  ) {
    List<String> setNames = new List<String>();
    List<Integer> picked = new List<Integer>();
    for (Integer i = 0; i < found.size(); i++) {
      setNames.add(found[i].ElectiveSet__r.Name);
      picked.add(i);
    }
    // The set, when said, as every name is found (FoundByName): spelled exactly so wins.
    if (String.isNotBlank(setName)) {
      picked = FoundByName.called(setNames, setName);
    }
    List<Offering__c> matched = new List<Offering__c>();
    List<String> sets = new List<String>();
    for (Integer i : picked) {
      matched.add(found[i]);
      sets.add(setNames[i]);
    }
    if (matched.isEmpty()) {
      throw new ShoreshException(
        'No ' +
          words.singularInSentence('ElectiveSet') +
          (String.isBlank(setName) ? '' : ' "' + setName.left(80) + '"') +
          ' offers "' +
          activity.left(80) +
          '".' +
          NOTHING +
          ' read_guessed_electives says what is guessed.'
      );
    }
    if (matched.size() > 1) {
      sets.sort();
      throw new ShoreshException(
        'More than one ' +
          words.singularInSentence('ElectiveSet') +
          ' offers "' +
          activity.left(80) +
          '". Say which (elective_set): ' +
          String.join(sets, ', ') +
          '.' +
          NOTHING
      );
    }
    return matched[0];
  }
}
