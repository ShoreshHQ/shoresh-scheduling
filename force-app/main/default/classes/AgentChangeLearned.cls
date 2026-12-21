/** change_learned_answer: Change on "What Shoresh has learned", API-1.94 (docs/protocol/api.md). Shared parts: AgentLearned. */
@RestResource(urlMapping='/v1/change_learned_answer')
global with sharing class AgentChangeLearned implements AgentRequest.Change {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'answer_id',
    'answer',
    'seen'
  };

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentChangeLearned());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  public String run(Map<String, Object> body) {
    return change(body);
  }

  /** change_learned_answer: the screen's Change and Save, while the answer is still as seen. */
  private static String change(Map<String, Object> body) {
    Season__c season = AgentChangeCampWords.seasonOf(
      AgentFields.text(body, 'season')
    );
    Id campId = season.Camp__c;
    ImportAnswer__c row = AgentLearned.locked(campId, body);
    String answer = AgentFields.text(body, 'answer');
    requireChoice(row, answer, season.Id);
    Id newId;
    try {
      newId = LearnedController.changeLearned(
        campId,
        season.Id,
        row.Id,
        answer
      );
    } catch (Exception e) {
      throw AgentLearned.refused(e);
    }
    if (newId == null) {
      throw AgentLearned.stale();
    }
    return 'Changed "' +
      row.Answer__c +
      '" to "' +
      answer +
      '". Shoresh remembers it as changed by you, today. To undo it, use undo_learned_answer with undo "change:' +
      newId +
      ':' +
      row.Id +
      '".';
  }

  /**
   * Only an answer the screen offers for that question in this season, and not the one it is now.
   * A pair of similar names with one the camp's offers its one "same" and "different".
   */
  private static void requireChoice(
    ImportAnswer__c row,
    String answer,
    Id seasonId
  ) {
    Set<String> choices = LearnedChoices.allowed(
      row.QuestionKey__c,
      row.Answer__c,
      seasonId
    );
    if (choices == null) {
      throw new SchedulingException(
        'That answer can only be forgotten, not changed: the screen offers no Change for it.' +
        AgentLearned.NOTHING
      );
    }
    if (!choices.contains(answer)) {
      List<String> said = new List<String>(choices);
      said.sort();
      throw new SchedulingException(
        (String.isBlank(answer)
            ? 'Say the answer to change it to (answer). '
            : '"' + answer.left(40) + '" can\'t be given to this question. ') +
          'It can be: ' +
          String.join(said, ', ') +
          '.' +
          AgentLearned.NOTHING
      );
    }
    if (answer.equals(row.Answer__c)) {
      throw new SchedulingException(
        'It is already "' + answer + '".' + AgentLearned.NOTHING
      );
    }
  }
}
