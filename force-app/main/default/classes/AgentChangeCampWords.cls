/**
 * change_camp_words: change the camp's own words for Shoresh's terms, as Camp Setup's Camp words
 * screen saves them, through an agent or the command line (docs/protocol/api.md API-1.56). Web
 * address /v1/change_camp_words, POST {season, words, seen}: words and seen by Shoresh's word
 * ("Group"), each "singular / plural", or (blank) for Shoresh's own word. It is the screen's own
 * save (CampLabelSaves.save, as SeasonSetupController.saveCampLabels), done only while each word changed is still what the
 * AI read, capitals and all, with the camp's words locked by that save (CORE-6.26); otherwise
 * refused (409), nothing saved.
 */
@RestResource(urlMapping='/v1/change_camp_words')
global with sharing class AgentChangeCampWords implements AgentRequest.Change {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'words',
    'seen'
  };
  private static final String NOT_SAVED = 'Camp words not saved. ';

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentChangeCampWords());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  public String run(Map<String, Object> body) {
    Season__c season = seasonOf(AgentFields.text(body, 'season'));
    Map<String, Object> words = AgentSetupFields.given(body.get('words'));
    if (words.isEmpty()) {
      throw new SchedulingException(
        'Say which words to change (words), like {"Group": "Bunk / Bunks"}.'
      );
    }
    Map<String, Object> seen = AgentSetupFields.given(body.get('seen'));
    List<CampLabels.TermLabel> all = CampLabels.forCamp(season.Camp__c).all();
    List<CampLabels.TermLabel> changed = new List<CampLabels.TermLabel>();
    List<String> said = new List<String>();
    Set<String> terms = new Set<String>();
    for (String key : words.keySet()) {
      CampLabels.TermLabel row = termOf(key, all);
      if (!terms.add(row.term)) {
        throw new SchedulingException(
          NOT_SAVED + 'Say "' + row.modelSingular + '" once.'
        );
      }
      row.seen = seenOf(row, seen, key);
      put(row, String.valueOf(words.get(key)));
      changed.add(row);
      said.add(saidOf(row));
    }
    save(season.Camp__c, changed);
    return 'Changed the camp words of "' +
      season.Camp__r.Name +
      '": ' +
      String.join(said, '; ') +
      '.';
  }

  /** What was asked for a word: "Group: Bunk / Bunks", or back to Shoresh's own. */
  private static String saidOf(CampLabels.TermLabel row) {
    return row.modelSingular +
      ': ' +
      (String.isBlank(row.singular)
        ? 'back to Shoresh\'s own, ' +
          row.modelSingular +
          ' / ' +
          row.modelPlural
        : shown(row));
  }

  /**
   * Camp Setup's own Camp words save: who may, then the camp's words locked and each compared
   * with what the AI read (CORE-6.26); a word changed since is a conflict (409).
   */
  private static void save(Id campId, List<CampLabels.TermLabel> changed) {
    try {
      CampLabelSaves.save(campId, changed);
    } catch (CampLabelSaves.ChangedException e) {
      throw new AgentWeeks.ConflictException(
        'Someone else changed the camp\'s word for "' +
          e.words[0] +
          '" since, so nothing was saved. Read it again in Shoresh.'
      );
    } catch (Exception e) {
      throw AgentRefusal.wrapped(NOT_SAVED, e);
    }
  }

  /**
   * What the agent read for the word (read_camp_words), compared by the save itself, capitals
   * and all; it must be said.
   */
  private static String seenOf(
    CampLabels.TermLabel row,
    Map<String, Object> seen,
    String key
  ) {
    if (!seen.containsKey(key)) {
      throw new SchedulingException(
        NOT_SAVED +
          'Say what "' +
          row.modelSingular +
          '" was when you read it with read_camp_words (seen).'
      );
    }
    return String.valueOf(seen.get(key)).normalizeSpace();
  }

  /** The season named (or the one the screens open on), with its camp. */
  public static Season__c seasonOf(String name) {
    AgentWeeks.requireScheduler();
    Id seasonId = OutgoingRows.seasonCalled(name).Id;
    return [
      SELECT Id, Name, Camp__c, Camp__r.Name
      FROM Season__c
      WHERE Id = :seasonId
      WITH USER_MODE
    ];
  }

  /** A word as the screen shows it: "Bunk / Bunks". */
  public static String shown(CampLabels.TermLabel row) {
    return CampLabelSaves.shown(row);
  }

  /**
   * The term a key names: Shoresh's word for it, its plural, or the camp's own word. Only the words
   * the Camp words screen shows (CampLabels.UNSHOWN left off, word walk W1): a word for any other
   * is refused naming the words that can be set.
   */
  private static CampLabels.TermLabel termOf(
    String key,
    List<CampLabels.TermLabel> all
  ) {
    List<CampLabels.TermLabel> shownRows = new List<CampLabels.TermLabel>();
    List<String> settable = new List<String>();
    for (CampLabels.TermLabel each : all) {
      if (!CampLabels.UNSHOWN.contains(each.term)) {
        shownRows.add(each);
        settable.add(each.modelSingular);
      }
    }
    CampLabels.TermLabel row = matchOf(IncomingBatch.fold(key), shownRows);
    if (row != null) {
      return row;
    }
    throw new SchedulingException(
      NOT_SAVED +
        'Shoresh has no word "' +
        key.left(40) +
        '" a camp can set. The words a camp can set: ' +
        String.join(settable, ', ') +
        '.'
    );
  }

  /** The row a folded key names, Shoresh's own words first; null when none does. */
  private static CampLabels.TermLabel matchOf(
    String asked,
    List<CampLabels.TermLabel> rows
  ) {
    // Shoresh's own words first: a camp word never hides one of them.
    for (CampLabels.TermLabel row : rows) {
      Set<String> own = new Set<String>{
        IncomingBatch.fold(row.term),
        IncomingBatch.fold(row.modelSingular),
        IncomingBatch.fold(row.modelPlural)
      };
      if (own.contains(asked)) {
        return row;
      }
    }
    for (CampLabels.TermLabel row : rows) {
      if (asked == IncomingBatch.fold(row.singular)) {
        return row;
      }
    }
    return null;
  }

  /** The word asked: "singular / plural", or (blank) for Shoresh's own word. */
  private static void put(CampLabels.TermLabel row, String asked) {
    String text = asked == null ? '' : asked.normalizeSpace();
    if (text == '(blank)' || text == '') {
      row.singular = '';
      row.plural = '';
      return;
    }
    List<String> parts = text.split(' / ');
    if (
      parts.size() != 2 ||
      String.isBlank(parts[0]) ||
      String.isBlank(parts[1])
    ) {
      throw new SchedulingException(
        NOT_SAVED +
          'Give "' +
          row.modelSingular +
          '" both a singular and a plural word, like "Bunk / Bunks", or (blank) for Shoresh\'s own.'
      );
    }
    row.singular = parts[0].trim();
    row.plural = parts[1].trim();
  }
}
