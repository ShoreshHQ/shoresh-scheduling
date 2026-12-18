/**
 * The rulebook's learned-answers cases of what a guess's question is about (guessOf, MEMO-8.1;
 * rulebook/cases/learned/cases.json) passed by today's SetupGuessValues.guessOf(question): the
 * same cases the Rust core passes. A case's question names its record by the case's id, with the
 * record's kind beside it, as the core takes it; here a made-up Id of that kind stands in for the
 * id in the question, and the case's id for it in the answer. Synthetic data only.
 */
@IsTest
private class GuessOfCasesTest {
  // Cases from rulebook/cases/learned/cases.json (npm run rulebook:apex).
  private static final List<String> CASES = new List<String>{
    '{"id":"guess-001","name":"Times a week guessed for an activity","protocol":["MEMO-8.1"],"ask":{"call":"guessOf","question":"guessed|s1|Activity||Swim|often|a1","record":{"id":"a1","kind":"Activity"}},"reply":{"answer":{"guess":"a1|often"}}}',
    '{"id":"guess-002","name":"Who can do an activity, guessed","protocol":["MEMO-8.1"],"ask":{"call":"guessOf","question":"guessed|s1|Activity||Swim|who|a1","record":{"id":"a1","kind":"Activity"}},"reply":{"answer":{"guess":"a1|who"}}}',
    '{"id":"guess-003","name":"How many groups fit a place, guessed","protocol":["MEMO-8.1"],"ask":{"call":"guessOf","question":"guessed|s1|Location||Pool|fits|l1","record":{"id":"l1","kind":"Location"}},"reply":{"answer":{"guess":"l1|fits"}}}',
    '{"id":"guess-004","name":"A group\'s division, guessed","protocol":["MEMO-8.1"],"ask":{"call":"guessOf","question":"guessed|s1|Group|Junior Camp|Bunk 1|division|g1","record":{"id":"g1","kind":"Group"}},"reply":{"answer":{"guess":"g1|division"}}}',
    '{"id":"guess-005","name":"A linked choice\'s periods, guessed","protocol":["MEMO-8.1"],"ask":{"call":"guessOf","question":"guessed|s1|LinkedChoice|Set A|Swim + Art|periods|k1","record":{"id":"k1","kind":"LinkedChoice"}},"reply":{"answer":{"guess":"k1|periods"}}}',
    '{"id":"guess-006","name":"A field the record\'s kind can\'t have guessed","protocol":["MEMO-8.1"],"ask":{"call":"guessOf","question":"guessed|s1|Activity||Swim|fits|a1","record":{"id":"a1","kind":"Activity"}},"reply":{"answer":{"guess":null}}}',
    '{"id":"guess-007","name":"A field in other capitals","protocol":["MEMO-8.1"],"ask":{"call":"guessOf","question":"guessed|s1|Activity||Swim|Often|a1","record":{"id":"a1","kind":"Activity"}},"reply":{"answer":{"guess":null}}}',
    '{"id":"guess-008","name":"A record of a kind with no guesses","protocol":["MEMO-8.1"],"ask":{"call":"guessOf","question":"guessed|s1|Camp||Maple|often|c1","record":{"id":"c1","kind":"Camp"}},"reply":{"answer":{"guess":null}}}',
    '{"id":"guess-009","name":"A last part that names no record","protocol":["MEMO-8.1"],"ask":{"call":"guessOf","question":"guessed|s1|Activity||Swim|often|nope","record":null},"reply":{"answer":{"guess":null}}}',
    '{"id":"guess-010","name":"Fewer than seven parts","protocol":["MEMO-8.1"],"ask":{"call":"guessOf","question":"guessed|s1|Activity|Swim|often|a1","record":{"id":"a1","kind":"Activity"}},"reply":{"answer":{"guess":null}}}',
    '{"id":"guess-011","name":"Empty parts at the end are dropped","protocol":["MEMO-8.1"],"ask":{"call":"guessOf","question":"guessed|s1|Activity||Swim|often|a1||","record":{"id":"a1","kind":"Activity"}},"reply":{"answer":{"guess":"a1|often"}}}',
    '{"id":"guess-012","name":"An escaped bar in a name still splits","protocol":["MEMO-8.1"],"ask":{"call":"guessOf","question":"guessed|s1|Activity||Swim\\\\|Art|often|a1","record":{"id":"a1","kind":"Activity"}},"reply":{"answer":{"guess":"a1|often"}}}',
    '{"id":"guess-013","name":"Not a guess\'s question","protocol":["MEMO-8.1"],"ask":{"call":"guessOf","question":"kind|Lunch","record":{"id":"a1","kind":"Activity"}},"reply":{"answer":{"guess":null}}}',
    '{"id":"guess-014","name":"No question","protocol":["MEMO-8.1"],"ask":{"call":"guessOf","question":null,"record":null},"reply":{"answer":{"guess":null}}}'
  };
  // End of the cases.

  // MEMO-8.1
  @IsTest
  static void guessesReadAsTheRulebookSays() {
    List<Map<String, Object>> cases = casesOf('guessOf');
    Assert.isFalse(cases.isEmpty(), 'no guessOf case');
    for (Map<String, Object> testCase : cases) {
      Map<String, Object> ask = askOf(testCase);
      String question = (String) ask.get('question');
      Map<String, Object> record = (Map<String, Object>) ask.get('record');
      String caseId = record == null ? null : (String) record.get('id');
      String recordId = record == null
        ? null
        : String.valueOf(idOfKind((String) record.get('kind')));
      if (recordId != null) {
        // The case's record id, as the question's last part, made a real Id of its kind.
        Integer at = question.lastIndexOf('|' + caseId);
        Assert.isTrue(
          at >= 0,
          testCase.get('id') + ': the record\'s id is not in its question'
        );
        question =
          question.substring(0, at + 1) +
          recordId +
          question.substring(at + 1 + caseId.length());
      }
      String guess = SetupGuessValues.guessOf(question);
      if (guess != null && recordId != null) {
        guess = guess.replace(recordId, caseId);
      }
      RulebookCases.assertReply(
        testCase,
        answer(new Map<String, Object>{ 'guess' => guess })
      );
    }
  }

  /** A made-up Id of the kind's records (the kinds the cases name). */
  private static Id idOfKind(String kind) {
    Map<String, Schema.SObjectType> types = new Map<String, Schema.SObjectType>{
      'Activity' => Activity__c.SObjectType,
      'Location' => Location__c.SObjectType,
      'Group' => Group__c.SObjectType,
      'LinkedChoice' => LinkedChoice__c.SObjectType,
      'Camp' => Camp__c.SObjectType
    };
    String prefix = types.get(kind)
      .getDescribe(SObjectDescribeOptions.DEFERRED)
      .getKeyPrefix();
    return Id.valueOf(prefix + '000000000001');
  }

  /** The cases of one call: only those are read (a case's text names its call). */
  private static List<Map<String, Object>> casesOf(String call) {
    return RulebookCases.read(
      RulebookCases.ofCalls(CASES, new Set<String>{ call })
    );
  }

  private static Map<String, Object> askOf(Map<String, Object> testCase) {
    return (Map<String, Object>) testCase.get('ask');
  }

  private static Map<String, Object> answer(Object value) {
    return new Map<String, Object>{ 'answer' => value };
  }
}
