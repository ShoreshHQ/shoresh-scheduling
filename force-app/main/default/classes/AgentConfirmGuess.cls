/**
 * mark_looks_right: "Looks right" on something the setup screens mark as guessed from a file
 * (ADR 0006 §21), through an agent or the command line (docs/protocol/api.md API-1.60). Web
 * address /v1/mark_looks_right, POST {season, kind, name, program, elective_set, field, seen}.
 * It is the mark's own Looks right (SetupGuessesController.confirmGuess), done only while the guess
 * is still marked with the value the AI read in read_setup_guesses (seen, capitals and all), with
 * the record locked; otherwise refused (409), nothing changed.
 */
@RestResource(urlMapping='/v1/mark_looks_right')
global with sharing class AgentConfirmGuess implements AgentRequest.Change {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'kind',
    'name',
    'program',
    'elective_set',
    'field',
    'seen'
  };
  private static final List<String> TERMS = new List<String>{
    'Activity',
    'Location',
    'Group'
  };
  private static final List<String> FIELD_NAMES = new List<String>{
    'how_often',
    'who',
    'groups_that_fit',
    'division',
    'times'
  };
  private static final String NOTHING = ' Nothing was changed.';

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentConfirmGuess());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  public String run(Map<String, Object> body) {
    Season__c season = AgentChangeCampWords.seasonOf(
      AgentFields.text(body, 'season')
    );
    CampLabels labels = CampLabels.forCamp(season.Camp__c);
    String term = termOf(AgentFields.text(body, 'kind'), labels);
    String field = fieldOf(AgentFields.text(body, 'field'));
    if (!body.containsKey('seen') || body.get('seen') == null) {
      throw new ShoreshException(
        'Say its value as read_setup_guesses gave it (seen), so a change someone made since isn\'t marked Looks right.'
      );
    }
    String seen = String.valueOf(body.get('seen'));
    AgentGuesses.Entry asked = new AgentGuesses.Entry(
      null,
      term,
      AgentFields.text(body, term == 'Group' ? 'program' : 'elective_set')
    );
    asked.name = AgentFields.text(body, 'name');
    asked.field = field;
    // The guess found as every name is found (onlyOne), then its own record locked and the
    // guesses read again: no one else's save of it can come between that read and Looks right.
    AgentGuesses.Entry found = onlyOne(
      AgentGuesses.standing(season.Id, labels),
      asked
    );
    lock(found.recordId);
    AgentGuesses.Entry now = still(
      AgentGuesses.standing(season.Id, labels),
      found
    );
    // "2 to 3 a week" is what was read; capitals count in names (Apex's == ignores case).
    if (!SeenSaves.value(now.value, seen)) {
      throw new AgentWeeks.ConflictException(
        'Someone changed the ' +
          now.kind +
          ' "' +
          now.name +
          '" or said it looks right since, so nothing was marked. Read it again with read_setup_guesses.'
      );
    }
    try {
      // The mark's own Looks right.
      SetupGuessesController.confirmGuess(now.recordId, now.guessField);
    } catch (Exception e) {
      throw new ShoreshException(ScreenErrors.words(e) + NOTHING);
    }
    return 'Marked Looks right: the ' +
      now.kind +
      ' "' +
      now.name +
      '", ' +
      now.fieldWords +
      ': ' +
      now.value +
      '. Camp Setup no longer marks it as guessed.';
  }

  /**
   * The guess named (asked: its term, field, name and, when given, program or elective set),
   * the program or elective set asked about when a name is in two.
   */
  @TestVisible
  private static AgentGuesses.Entry onlyOne(
    List<AgentGuesses.Entry> standing,
    AgentGuesses.Entry asked
  ) {
    List<AgentGuesses.Entry> kindAndPlace = new List<AgentGuesses.Entry>();
    List<String> names = new List<String>();
    for (AgentGuesses.Entry entry : standing) {
      if (matches(entry, asked)) {
        kindAndPlace.add(entry);
        names.add(entry.name);
      }
    }
    // The name as every name is found (FoundByName): spelled exactly so wins over a look-alike.
    List<AgentGuesses.Entry> matched = new List<AgentGuesses.Entry>();
    List<String> places = new List<String>();
    for (Integer i : FoundByName.called(names, asked.name)) {
      matched.add(kindAndPlace[i]);
      places.add(kindAndPlace[i].place);
    }
    if (matched.isEmpty()) {
      throw new AgentWeeks.ConflictException(
        'The ' +
          asked.field +
          ' of "' +
          asked.name.left(80) +
          '" isn\'t marked as guessed now: someone may have changed it or said it looks right since.' +
          NOTHING +
          ' read_setup_guesses says what is marked.'
      );
    }
    if (matched.size() > 1) {
      places.sort();
      Boolean bunk = asked.term == 'Group';
      throw new ShoreshException(
        'More than one "' +
          asked.name.left(80) +
          '" is marked. Say which ' +
          (bunk ? 'program (program)' : 'elective set (elective_set)') +
          ': ' +
          String.join(places, ', ') +
          '.' +
          NOTHING
      );
    }
    return matched[0];
  }

  /** The same kind and field, in the place asked, if any (capitals and spacing aside). */
  private static Boolean matches(
    AgentGuesses.Entry entry,
    AgentGuesses.Entry asked
  ) {
    Boolean anyPlace = String.isBlank(asked.place);
    return entry.term == asked.term &&
      entry.field == asked.field &&
      (anyPlace ||
      (entry.place != null &&
      IncomingBatch.fold(entry.place) == IncomingBatch.fold(asked.place)));
  }

  /** The kind asked about, by the model's word or the camp's; only kinds an import guesses. */
  private static String termOf(String kind, CampLabels labels) {
    String asked = IncomingBatch.fold(kind.replace('_', ' '));
    List<String> said = new List<String>();
    for (String term : TERMS) {
      if (
        asked == IncomingBatch.fold(term) ||
        asked ==
        IncomingBatch.fold(CampLabels.modelTermsOnly().singular(term)) ||
        asked == IncomingBatch.fold(labels.singular(term))
      ) {
        return term;
      }
      said.add(labels.singularInSentence(term));
    }
    if (asked == 'linked choice' || asked == 'linkedchoice') {
      return 'LinkedChoice';
    }
    said.add('linked choice');
    throw new ShoreshException(
      (String.isBlank(kind)
          ? 'Say what kind of thing it is (kind). '
          : 'Shoresh doesn\'t guess a "' + kind.left(40) + '". ') +
        'The kinds it guesses: ' +
        String.join(said, ', ') +
        '.'
    );
  }

  private static String fieldOf(String field) {
    String asked = field.trim().toLowerCase().replace(' ', '_');
    if (FIELD_NAMES.contains(asked)) {
      return asked;
    }
    throw new ShoreshException(
      (String.isBlank(field)
          ? 'Say which field (field). '
          : 'Shoresh doesn\'t guess "' + field.left(40) + '". ') +
        'The fields it guesses: ' +
        String.join(FIELD_NAMES, ', ') +
        '.'
    );
  }

  /** The guess found, as the guesses read again under the lock have it; a conflict if gone. */
  private static AgentGuesses.Entry still(
    List<AgentGuesses.Entry> standing,
    AgentGuesses.Entry found
  ) {
    for (AgentGuesses.Entry entry : standing) {
      // The same record and field (one key, so one comparison).
      if (
        String.valueOf(entry.recordId) + entry.field ==
        String.valueOf(found.recordId) + found.field
      ) {
        return entry;
      }
    }
    throw new AgentWeeks.ConflictException(
      'Someone changed the ' +
        found.kind +
        ' "' +
        found.name +
        '" or said it looks right since, so nothing was marked. Read it again with read_setup_guesses.'
    );
  }

  /** The record of the guess found, locked (its own kind, whichever of the four it is). */
  private static Integer lock(Id recordId) {
    return Database.queryWithBinds(
        'SELECT Id FROM ' +
          ShoreshSchema.queryName(recordId.getSObjectType()) +
          ' WHERE Id = :recordId FOR UPDATE',
        new Map<String, Object>{ 'recordId' => recordId },
        AccessLevel.USER_MODE
      )
      .size();
  }
}
