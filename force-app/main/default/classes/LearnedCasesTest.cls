/**
 * The rulebook's learned-answers cases (rulebook/cases/learned/cases.json) passed by today's
 * Apex: LearnedChoices.allows (MEMO-4.4), LearnedAnswers.forgetPattern (MEMO-4.5, MEMO-3.1),
 * ImportAnswers.keyOf and rememberEach (MEMO-2.1), and SetupGuessValues (MEMO-8.1): the same
 * cases the Rust core passes. What a guess's question is about is GuessOfCasesTest's. Each case asking of a camp's answers has a synthetic camp of its
 * own, set up before it is asked. An answer's key is compared with the case's camp in place of
 * the synthetic camp's Id; the digest after it is compared exactly.
 */
@IsTest
private class LearnedCasesTest {
  // Cases from rulebook/cases/learned/cases.json (npm run rulebook:apex).
  private static final List<String> CASES = new List<String>{
    '{"id":"allows-001","name":"A kind question may be changed to another kind","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"kind|Lunch","answer":"fixed"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-002","name":"Capitals count in the answer","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"kind|Lunch","answer":"Fixed"},"reply":{"answer":{"allowed":false}}}',
    '{"id":"allows-003","name":"A kind question takes no other family\'s answer","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"kind|Lunch","answer":"keep"},"reply":{"answer":{"allowed":false}}}',
    '{"id":"allows-004","name":"A remembered change may be kept or changed","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"change|activity|Swim","answer":"keep"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-005","name":"A time block\'s change can only be forgotten","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"change|block|Swim A","answer":"change"},"reply":{"answer":{"allowed":false}}}',
    '{"id":"allows-006","name":"Capitals count in a time block\'s family","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"change|Block|Swim A","answer":"keep"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-007","name":"A question answered with a name can only be forgotten","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"program|Junior Camp","answer":"Junior Camp"},"reply":{"answer":{"allowed":false}}}',
    '{"id":"allows-008","name":"A guessed value can only be forgotten","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"guessed|s1|Activity||Swim|often|a1","answer":"2-3"},"reply":{"answer":{"allowed":false}}}',
    '{"id":"allows-009","name":"A deleted item can only be forgotten","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"deleted|Activity||Riflery","answer":"deleted"},"reply":{"answer":{"allowed":false}}}',
    '{"id":"allows-010","name":"Capitals count in the family","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"Kind|Lunch","answer":"fixed"},"reply":{"answer":{"allowed":false}}}',
    '{"id":"allows-011","name":"A family with nothing after it is still its family","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"kind","answer":"recurring"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-012","name":"A blank question has no answers","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"   ","answer":"fixed"},"reply":{"answer":{"allowed":false}}}',
    '{"id":"allows-013","name":"No question has no answers","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":null,"answer":"fixed"},"reply":{"answer":{"allowed":false}}}',
    '{"id":"allows-014","name":"No answer is never allowed","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"kind|Lunch","answer":null},"reply":{"answer":{"allowed":false}}}',
    '{"id":"allows-015","name":"Similar names, neither the camp\'s: the other spelling","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"similar|Archery|Archary","current":"a","names":"neither","answer":"b"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-016","name":"Similar names: different","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"similar|Archery|Archary","answer":"different"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-017","name":"Morning or evening","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"ampm|7:00","answer":"evening"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-018","name":"Tuesday or Thursday, in their capitals","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"tueThu|Tu","answer":"Tuesday"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-019","name":"Tuesday or Thursday, not in other capitals","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"tueThu|Tu","answer":"tuesday"},"reply":{"answer":{"allowed":false}}}',
    '{"id":"allows-020","name":"A dash: range or list","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"dash|1-3","answer":"range"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-021","name":"A program day: add or drop","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"programDay|Sunday","answer":"drop"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-022","name":"A list: one or several","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"list|Swim, Art","answer":"several"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-023","name":"The change family ignores capitals, as Apex == does","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"Change|activity|Swim","answer":"keep"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-024","name":"A time block\'s change in other capitals can be kept or changed (startsWith counts capitals)","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"CHANGE|block|A","answer":"keep"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-025","name":"Similar names, neither the camp\'s: the same one","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"similar|Archery|Archary","current":"b","names":"neither","answer":"a"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-026","name":"Similar names, neither the camp\'s: different","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"similar|Archery|Archary","current":"a","names":"neither","answer":"different"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-027","name":"Similar names, one the camp\'s: its own \\"same\\" (a)","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"similar|Archery|Archary","current":"a","names":"oneIsCamps","answer":"a"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-028","name":"Similar names, one the camp\'s: not the other \\"same\\" (the screen doesn\'t offer it)","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"similar|Archery|Archary","current":"a","names":"oneIsCamps","answer":"b"},"reply":{"answer":{"allowed":false}}}',
    '{"id":"allows-029","name":"Similar names, one the camp\'s: its own \\"same\\" (b)","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"similar|Archery|Archary","current":"b","names":"oneIsCamps","answer":"b"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-030","name":"Similar names, one the camp\'s: not the other \\"same\\" when it is b","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"similar|Archery|Archary","current":"b","names":"oneIsCamps","answer":"a"},"reply":{"answer":{"allowed":false}}}',
    '{"id":"allows-031","name":"Similar names, one the camp\'s: different, from a","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"similar|Archery|Archary","current":"a","names":"oneIsCamps","answer":"different"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-032","name":"Similar names, one the camp\'s: different, from b","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"similar|Archery|Archary","current":"b","names":"oneIsCamps","answer":"different"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-033","name":"Similar names, one the camp\'s: an answer that is neither a nor \\"a\\" is read as b","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"similar|Archery|Archary","current":"different","names":"oneIsCamps","answer":"b"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-034","name":"Similar names, one the camp\'s: no answer now reads as b, so not a","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"similar|Archery|Archary","current":null,"names":"oneIsCamps","answer":"a"},"reply":{"answer":{"allowed":false}}}',
    '{"id":"allows-035","name":"Similar names, one the camp\'s: capitals count in a","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"similar|Archery|Archary","current":"a","names":"oneIsCamps","answer":"A"},"reply":{"answer":{"allowed":false}}}',
    '{"id":"allows-036","name":"Similar names, one the camp\'s: capitals count in the answer now (A reads as b)","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"similar|Archery|Archary","current":"A","names":"oneIsCamps","answer":"b"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"allows-037","name":"Another family ignores the camp\'s name","protocol":["MEMO-4.4"],"ask":{"call":"learnedAllows","question":"kind|Lunch","current":"a","names":"oneIsCamps","answer":"fixed"},"reply":{"answer":{"allowed":true}}}',
    '{"id":"pattern-001","name":"A numbered pattern\'s marker","protocol":["MEMO-4.5","MEMO-3.1"],"ask":{"call":"forgetPattern","template":"numbered","antecedent":"Lunch"},"reply":{"answer":{"question":"pattern|numbered|Lunch"}}}',
    '{"id":"pattern-002","name":"Each part of the marker is escaped","protocol":["MEMO-4.5","MEMO-3.1"],"ask":{"call":"forgetPattern","template":"together","antecedent":"Swim|Art\\\\Craft"},"reply":{"answer":{"question":"pattern|together|Swim\\\\|Art\\\\\\\\Craft"}}}',
    '{"id":"pattern-003","name":"A meal pattern with a white space Java doesn\'t count as blank","protocol":["MEMO-4.5","MEMO-3.1"],"ask":{"call":"forgetPattern","template":"meal","antecedent":" "},"reply":{"answer":{"question":"pattern|meal| "}}}',
    '{"id":"pattern-004","name":"The longest antecedent kept","protocol":["MEMO-4.5","MEMO-3.1"],"ask":{"call":"forgetPattern","template":"spelling","antecedent":"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"},"reply":{"answer":{"question":"pattern|spelling|xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"}}}',
    '{"id":"pattern-005","name":"A template off the menu is refused","protocol":["MEMO-4.5","MEMO-3.1"],"ask":{"call":"forgetPattern","template":"colour","antecedent":"Lunch"},"reply":{"failure":{"kind":"refused","problem":{"says":"notAPattern"}}},"says":"That isn\'t a pattern Shoresh knows."}',
    '{"id":"pattern-006","name":"A template in other capitals is refused","protocol":["MEMO-4.5","MEMO-3.1"],"ask":{"call":"forgetPattern","template":"Meal","antecedent":"Lunch"},"reply":{"failure":{"kind":"refused","problem":{"says":"notAPattern"}}},"says":"That isn\'t a pattern Shoresh knows."}',
    '{"id":"pattern-007","name":"No template is refused","protocol":["MEMO-4.5","MEMO-3.1"],"ask":{"call":"forgetPattern","template":null,"antecedent":"Lunch"},"reply":{"failure":{"kind":"refused","problem":{"says":"notAPattern"}}},"says":"That isn\'t a pattern Shoresh knows."}',
    '{"id":"pattern-008","name":"A blank antecedent is refused","protocol":["MEMO-4.5","MEMO-3.1"],"ask":{"call":"forgetPattern","template":"list","antecedent":" \\t"},"reply":{"failure":{"kind":"refused","problem":{"says":"notAPattern"}}},"says":"That isn\'t a pattern Shoresh knows."}',
    '{"id":"pattern-009","name":"An empty antecedent is refused","protocol":["MEMO-4.5","MEMO-3.1"],"ask":{"call":"forgetPattern","template":"list","antecedent":""},"reply":{"failure":{"kind":"refused","problem":{"says":"notAPattern"}}},"says":"That isn\'t a pattern Shoresh knows."}',
    '{"id":"pattern-010","name":"No antecedent is refused","protocol":["MEMO-4.5","MEMO-3.1"],"ask":{"call":"forgetPattern","template":"list","antecedent":null},"reply":{"failure":{"kind":"refused","problem":{"says":"notAPattern"}}},"says":"That isn\'t a pattern Shoresh knows."}',
    '{"id":"pattern-011","name":"An antecedent longer than 1,000 is refused","protocol":["MEMO-4.5","MEMO-3.1"],"ask":{"call":"forgetPattern","template":"spelling","antecedent":"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"},"reply":{"failure":{"kind":"refused","problem":{"says":"notAPattern"}}},"says":"That isn\'t a pattern Shoresh knows."}',
    '{"id":"key-001","name":"An answer\'s key is its camp and the question\'s digest","protocol":["MEMO-2.1"],"ask":{"call":"answerKey","campId":"camp1","question":"kind|Lunch"},"reply":{"answer":{"key":"camp1:a3ce64045d9451bc1a4841147252b041c9043716f771b269bd6ed37d4b9355a1"}}}',
    '{"id":"key-002","name":"The digest is of the question\'s UTF-8","protocol":["MEMO-2.1"],"ask":{"call":"answerKey","campId":"camp1","question":"kind|Café ☕ 🏕"},"reply":{"answer":{"key":"camp1:e0dcc21c25d2f4050f1e78d432692dd3aeeb6380db47afe091d60438bc74858b"}}}',
    '{"id":"key-003","name":"Capitals give another key","protocol":["MEMO-2.1"],"ask":{"call":"answerKey","campId":"camp1","question":"kind|lunch"},"reply":{"answer":{"key":"camp1:6ca8e8f256d94f74d8cdbbbaff17454df1dee173cb8272a2d3c6c3b8afe74c8d"}}}',
    '{"id":"remember-001","name":"A new answer is added","protocol":["MEMO-2.1"],"ask":{"call":"answersRemember","saved":[],"answers":[["kind|Lunch","fixed"]]},"reply":{"answer":{"answers":[{"question":"kind|Lunch","answer":"fixed","kept":false}]}}}',
    '{"id":"remember-002","name":"The same answer again is left, with who gave it and when","protocol":["MEMO-2.1"],"ask":{"call":"answersRemember","saved":[{"question":"kind|Lunch","answer":"fixed"}],"answers":[["kind|Lunch","fixed"]]},"reply":{"answer":{"answers":[{"question":"kind|Lunch","answer":"fixed","kept":true}]}}}',
    '{"id":"remember-003","name":"Another answer replaces it","protocol":["MEMO-2.1"],"ask":{"call":"answersRemember","saved":[{"question":"kind|Lunch","answer":"fixed"}],"answers":[["kind|Lunch","activity"]]},"reply":{"answer":{"answers":[{"question":"kind|Lunch","answer":"activity","kept":false}]}}}',
    '{"id":"remember-004","name":"An answer in other capitals replaces it","protocol":["MEMO-2.1"],"ask":{"call":"answersRemember","saved":[{"question":"kind|Lunch","answer":"fixed"}],"answers":[["kind|Lunch","Fixed"]]},"reply":{"answer":{"answers":[{"question":"kind|Lunch","answer":"Fixed","kept":false}]}}}',
    '{"id":"remember-005","name":"A question in other capitals is another question","protocol":["MEMO-2.1"],"ask":{"call":"answersRemember","saved":[{"question":"kind|Lunch","answer":"fixed"}],"answers":[["kind|lunch","fixed"]]},"reply":{"answer":{"answers":[{"question":"kind|Lunch","answer":"fixed","kept":true},{"question":"kind|lunch","answer":"fixed","kept":false}]}}}',
    '{"id":"remember-006","name":"A later answer to the same question wins","protocol":["MEMO-2.1"],"ask":{"call":"answersRemember","saved":[{"question":"kind|Lunch","answer":"activity"}],"answers":[["kind|Lunch","fixed"],["kind|Lunch","activity"]]},"reply":{"answer":{"answers":[{"question":"kind|Lunch","answer":"activity","kept":true}]}}}',
    '{"id":"remember-007","name":"A question not given is left","protocol":["MEMO-2.1"],"ask":{"call":"answersRemember","saved":[{"question":"kind|Lunch","answer":"fixed"},{"question":"kind|Swim","answer":"activity"}],"answers":[["kind|Swim","recurring"]]},"reply":{"answer":{"answers":[{"question":"kind|Lunch","answer":"fixed","kept":true},{"question":"kind|Swim","answer":"recurring","kept":false}]}}}',
    '{"id":"remember-008","name":"A long answer is cut to 255","protocol":["MEMO-2.1"],"ask":{"call":"answersRemember","saved":[],"answers":[["program|Long","yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy"]]},"reply":{"answer":{"answers":[{"question":"program|Long","answer":"yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy","kept":false}]}}}',
    '{"id":"remember-009","name":"A long answer cut to what is saved is the same answer","protocol":["MEMO-2.1"],"ask":{"call":"answersRemember","saved":[{"question":"program|Long","answer":"yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy"}],"answers":[["program|Long","yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy"]]},"reply":{"answer":{"answers":[{"question":"program|Long","answer":"yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy","kept":true}]}}}',
    '{"id":"remember-010","name":"Nothing given leaves every answer","protocol":["MEMO-2.1"],"ask":{"call":"answersRemember","saved":[{"question":"kind|Lunch","answer":"fixed"}],"answers":[]},"reply":{"answer":{"answers":[{"question":"kind|Lunch","answer":"fixed","kept":true}]}}}',
    '{"id":"remember-011","name":"Answers are listed by question, capitals first","protocol":["MEMO-2.1"],"ask":{"call":"answersRemember","saved":[{"question":"kind|swim","answer":"fixed"}],"answers":[["kind|Swim","activity"],["ampm|7:00","morning"]]},"reply":{"answer":{"answers":[{"question":"ampm|7:00","answer":"morning","kept":false},{"question":"kind|Swim","answer":"activity","kept":false},{"question":"kind|swim","answer":"fixed","kept":true}]}}}',
    '{"id":"remember-012","name":"A saved answer of none is replaced by any answer given","protocol":["MEMO-2.1"],"ask":{"call":"answersRemember","saved":[{"question":"kind|Lunch","answer":null},{"question":"kind|Swim","answer":null}],"answers":[["kind|Lunch","fixed"]]},"reply":{"answer":{"answers":[{"question":"kind|Lunch","answer":"fixed","kept":false},{"question":"kind|Swim","answer":null,"kept":true}]}}}',
    '{"id":"often-001","name":"Times a week, fewest and most","protocol":["MEMO-8.1"],"ask":{"call":"guessOften","min":2,"max":3,"noMax":false},"reply":{"answer":{"value":"2-3"}}}',
    '{"id":"often-002","name":"Times a week with no most set","protocol":["MEMO-8.1"],"ask":{"call":"guessOften","min":2,"max":null,"noMax":false},"reply":{"answer":{"value":"2-"}}}',
    '{"id":"often-003","name":"Times a week with no weekly maximum","protocol":["MEMO-8.1"],"ask":{"call":"guessOften","min":2,"max":5,"noMax":true},"reply":{"answer":{"value":"2-none"}}}',
    '{"id":"often-004","name":"Times a week with neither set","protocol":["MEMO-8.1"],"ask":{"call":"guessOften","min":null,"max":null,"noMax":false},"reply":{"answer":{"value":"-"}}}',
    '{"id":"often-005","name":"Times a week keep their whole part","protocol":["MEMO-8.1"],"ask":{"call":"guessOften","min":2.7,"max":3.2,"noMax":false},"reply":{"answer":{"value":"2-3"}}}',
    '{"id":"who-001","name":"No target is everyone","protocol":["MEMO-8.1"],"ask":{"call":"guessWho","targets":[]},"reply":{"answer":{"value":"everyone"}}}',
    '{"id":"who-002","name":"Targets in order","protocol":["MEMO-8.1"],"ask":{"call":"guessWho","targets":["summit/bunk 2","base/bunk 1"]},"reply":{"answer":{"value":"base/bunk 1|summit/bunk 2"}}}',
    '{"id":"who-003","name":"Targets sort by code unit","protocol":["MEMO-8.1"],"ask":{"call":"guessWho","targets":["b/x","B/x","a/y"]},"reply":{"answer":{"value":"B/x|a/y|b/x"}}}',
    '{"id":"who-004","name":"A who list of 255 is kept as it is","protocol":["MEMO-8.1"],"ask":{"call":"guessWho","targets":["p/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","p/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"]},"reply":{"answer":{"value":"p/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa|p/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}}}',
    '{"id":"who-005","name":"A who list longer than 255 is kept as its digest","protocol":["MEMO-8.1"],"ask":{"call":"guessWho","targets":["p/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","p/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"]},"reply":{"answer":{"value":"sha256:8fc4cb3b0e01ee6d7437d9271345711b574fc0daad2f8ead79a9a1b70e7ff2cc"}}}',
    '{"id":"target-001","name":"A group by its program, lower case","protocol":["MEMO-8.1"],"ask":{"call":"guessTarget","program":"Summit","name":"Bunk 2"},"reply":{"answer":{"value":"summit/bunk 2"}}}',
    '{"id":"target-002","name":"No program","protocol":["MEMO-8.1"],"ask":{"call":"guessTarget","program":null,"name":"Bunk 2"},"reply":{"answer":{"value":"/bunk 2"}}}',
    '{"id":"target-003","name":"Lower case beyond English letters","protocol":["MEMO-8.1"],"ask":{"call":"guessTarget","program":"ÉTÉ","name":"X"},"reply":{"answer":{"value":"été/x"}}}',
    '{"id":"periods-001","name":"A linked choice\'s periods, lower case and sorted","protocol":["MEMO-8.1"],"ask":{"call":"guessPeriods","times":[{"weekday":"Tuesday","block":"Swim A"},{"weekday":"Monday","block":"Art"}]},"reply":{"answer":{"value":"monday/art|tuesday/swim a"}}}',
    '{"id":"periods-002","name":"A period with no weekday","protocol":["MEMO-8.1"],"ask":{"call":"guessPeriods","times":[{"weekday":null,"block":"Art"},{"weekday":"Monday","block":"Art"}]},"reply":{"answer":{"value":"/art|monday/art"}}}',
    '{"id":"periods-003","name":"A period whose time block has no name","protocol":["MEMO-8.1"],"ask":{"call":"guessPeriods","times":[{"weekday":"Monday","block":null}]},"reply":{"answer":{"value":"monday/null"}}}',
    '{"id":"part-001","name":"A bar in a name is escaped","protocol":["MEMO-8.1"],"ask":{"call":"keyPart","value":"Swim|Art"},"reply":{"answer":{"value":"Swim\\\\|Art"}}}',
    '{"id":"part-002","name":"A backslash in a name is escaped","protocol":["MEMO-8.1"],"ask":{"call":"keyPart","value":"Arts\\\\Crafts"},"reply":{"answer":{"value":"Arts\\\\\\\\Crafts"}}}',
    '{"id":"part-003","name":"No name is nothing","protocol":["MEMO-8.1"],"ask":{"call":"keyPart","value":null},"reply":{"answer":{"value":""}}}'
  };
  // End of the cases.

  // The case's "names": none given, or "neither", is neither; "oneIsCamps" is one name the camp's.
  private static LearnedChoices.PairNames namesOf(String names) {
    if (names == null || names == 'neither') {
      return LearnedChoices.PairNames.NEITHER;
    }
    Assert.areEqual('oneIsCamps', names, 'a names this test does not know');
    return LearnedChoices.PairNames.ONE_IS_CAMPS;
  }

  // MEMO-4.4
  @IsTest
  static void changesAllowedAsTheRulebookSays() {
    List<Map<String, Object>> cases = casesOf('learnedAllows');
    Assert.isFalse(cases.isEmpty(), 'no learnedAllows case');
    for (Map<String, Object> testCase : cases) {
      Map<String, Object> ask = askOf(testCase);
      Boolean allowed = LearnedChoices.allows(
        (String) ask.get('question'),
        (String) ask.get('current'),
        (String) ask.get('answer'),
        namesOf((String) ask.get('names'))
      );
      RulebookCases.assertReply(
        testCase,
        answer(new Map<String, Object>{ 'allowed' => allowed })
      );
    }
  }

  // MEMO-4.5, MEMO-3.1
  @IsTest
  static void patternsForgottenAsTheRulebookSays() {
    List<Map<String, Object>> cases = casesOf('forgetPattern');
    Assert.isFalse(cases.isEmpty(), 'no forgetPattern case');
    Camp__c camp = TestData.camp('Camp Forget');
    // Each case's marker, by case id, read back together after every case is asked.
    Map<String, Id> markerOf = new Map<String, Id>();
    Test.startTest();
    for (Map<String, Object> testCase : cases) {
      Map<String, Object> ask = askOf(testCase);
      try {
        markerOf.put(
          (String) testCase.get('id'),
          LearnedAnswers.forgetPattern(
            camp.Id,
            (String) ask.get('template'),
            (String) ask.get('antecedent')
          )[0]
        );
      } catch (SchedulingException e) {
        Assert.isTrue(
          ((String) testCase.get('says')).equals(e.getMessage()),
          testCase.get('id') + ': ' + e.getMessage()
        );
        RulebookCases.assertReply(
          testCase,
          new Map<String, Object>{
            'failure' => new Map<String, Object>{
              'kind' => 'refused',
              'problem' => new Map<String, Object>{ 'says' => 'notAPattern' }
            }
          }
        );
      }
    }
    Test.stopTest();
    Map<Id, ImportAnswer__c> markers = new Map<Id, ImportAnswer__c>(
      [
        SELECT QuestionKey__c
        FROM ImportAnswer__c
        WHERE Id IN :markerOf.values()
        WITH SYSTEM_MODE
      ]
    );
    for (Map<String, Object> testCase : cases) {
      Id markerId = markerOf.get((String) testCase.get('id'));
      if (markerId != null) {
        RulebookCases.assertReply(
          testCase,
          answer(
            new Map<String, Object>{
              'question' => markers.get(markerId).QuestionKey__c
            }
          )
        );
      }
    }
  }

  // MEMO-2.1
  @IsTest
  static void keysAsTheRulebookSays() {
    List<Map<String, Object>> cases = casesOf('answerKey');
    Assert.isFalse(cases.isEmpty(), 'no answerKey case');
    Camp__c camp = TestData.camp('Camp Key');
    String campId = String.valueOf(camp.Id);
    for (Map<String, Object> testCase : cases) {
      Map<String, Object> ask = askOf(testCase);
      String key = ImportAnswers.keyOf(camp.Id, (String) ask.get('question'));
      Assert.isTrue(
        key.startsWith(campId + ':'),
        testCase.get('id') + ': ' + key
      );
      RulebookCases.assertReply(
        testCase,
        answer(
          new Map<String, Object>{
            'key' => (String) ask.get('campId') + key.substring(campId.length())
          }
        )
      );
    }
  }

  // MEMO-2.1
  @IsTest
  static void answersRememberedAsTheRulebookSays() {
    List<Map<String, Object>> cases = casesOf('answersRemember');
    Assert.isFalse(cases.isEmpty(), 'no answersRemember case');
    // Each case's camp and its saved answers are set up; the saves get their own limits.
    Map<String, Camp__c> camps = new Map<String, Camp__c>();
    for (Map<String, Object> testCase : cases) {
      camps.put(
        (String) testCase.get('id'),
        new Camp__c(
          Name = 'Camp ' + testCase.get('id'),
          TimeZone__c = 'America/New_York'
        )
      );
    }
    Database.insert(camps.values(), AccessLevel.SYSTEM_MODE);
    List<ImportAnswer__c> saved = new List<ImportAnswer__c>();
    for (Map<String, Object> testCase : cases) {
      Id campId = camps.get((String) testCase.get('id')).Id;
      for (Object raw : (List<Object>) askOf(testCase).get('saved')) {
        Map<String, Object> row = (Map<String, Object>) raw;
        String question = (String) row.get('question');
        saved.add(
          new ImportAnswer__c(
            Camp__c = campId,
            Key__c = ImportAnswers.keyOf(campId, question),
            QuestionKey__c = question,
            Answer__c = (String) row.get('answer')
          )
        );
      }
    }
    Database.insert(saved, AccessLevel.SYSTEM_MODE);
    Set<Id> before = new Map<Id, ImportAnswer__c>(saved).keySet();
    Test.startTest();
    for (Map<String, Object> testCase : cases) {
      Id campId = camps.get((String) testCase.get('id')).Id;
      Map<String, String> given = new Map<String, String>();
      for (Object raw : (List<Object>) askOf(testCase).get('answers')) {
        List<String> pair = RulebookCases.texts(raw);
        given.put(pair[0], pair[1]);
      }
      ImportAnswers.rememberEach(campId, given);
    }
    Test.stopTest();
    // Every camp's answers read together after every case is saved, then each case checked.
    Map<Id, Map<String, ImportAnswer__c>> byCamp = answersByCamp(
      camps.values()
    );
    for (Map<String, Object> testCase : cases) {
      Id campId = camps.get((String) testCase.get('id')).Id;
      RulebookCases.assertReply(
        testCase,
        answer(answersOf(byCamp.get(campId), before))
      );
    }
  }

  // MEMO-8.1
  @IsTest
  static void guessValuesAsTheRulebookSays() {
    List<Map<String, Object>> cases = new List<Map<String, Object>>();
    for (
      String call : new List<String>{
        'guessOften',
        'guessWho',
        'guessTarget',
        'guessPeriods',
        'keyPart'
      }
    ) {
      List<Map<String, Object>> ofCall = casesOf(call);
      Assert.isFalse(ofCall.isEmpty(), 'no ' + call + ' case');
      cases.addAll(ofCall);
    }
    for (Map<String, Object> testCase : cases) {
      RulebookCases.assertReply(
        testCase,
        answer(
          new Map<String, Object>{ 'value' => guessValue(askOf(testCase)) }
        )
      );
    }
  }

  private static String guessValue(Map<String, Object> ask) {
    String call = (String) ask.get('call');
    if (call == 'guessOften') {
      return SetupGuessValues.often(
        new Activity__c(
          TimesPerWeekMin__c = decimalOf(ask.get('min')),
          TimesPerWeekMax__c = decimalOf(ask.get('max')),
          NoWeeklyMax__c = (Boolean) ask.get('noMax')
        )
      );
    }
    if (call == 'guessWho') {
      return SetupGuessValues.who(RulebookCases.texts(ask.get('targets')));
    }
    if (call == 'guessTarget') {
      return SetupGuessValues.target(
        (String) ask.get('program'),
        (String) ask.get('name')
      );
    }
    if (call == 'guessPeriods') {
      return periodsOf((List<Object>) ask.get('times'));
    }
    return SetupGuessValues.part((String) ask.get('value'));
  }

  /** A linked choice's periods, each time block a made-up Id: one with no name isn't in the map. */
  private static String periodsOf(List<Object> times) {
    String prefix = TimeBlock__c.SObjectType.getDescribe(
        SObjectDescribeOptions.DEFERRED
      )
      .getKeyPrefix();
    List<LinkedChoiceTime__c> rows = new List<LinkedChoiceTime__c>();
    Map<Id, String> blockNames = new Map<Id, String>();
    for (Integer i = 0; i < times.size(); i++) {
      Map<String, Object> period = (Map<String, Object>) times[i];
      Id blockId = Id.valueOf(prefix + String.valueOf(i + 1).leftPad(12, '0'));
      if (period.get('block') != null) {
        blockNames.put(blockId, (String) period.get('block'));
      }
      rows.add(
        new LinkedChoiceTime__c(
          Weekday__c = (String) period.get('weekday'),
          TimeBlock__c = blockId
        )
      );
    }
    return SetupGuessValues.periods(rows, blockNames);
  }

  private static Decimal decimalOf(Object raw) {
    return raw == null ? null : Decimal.valueOf(String.valueOf(raw));
  }

  /** Each camp's answers, by question: one query. */
  private static Map<Id, Map<String, ImportAnswer__c>> answersByCamp(
    List<Camp__c> camps
  ) {
    Map<Id, Map<String, ImportAnswer__c>> byCamp = new Map<Id, Map<String, ImportAnswer__c>>();
    for (Camp__c camp : camps) {
      byCamp.put(camp.Id, new Map<String, ImportAnswer__c>());
    }
    for (ImportAnswer__c row : [
      SELECT Id, Camp__c, QuestionKey__c, Answer__c
      FROM ImportAnswer__c
      WHERE Camp__c IN :byCamp.keySet()
      WITH SYSTEM_MODE
    ]) {
      byCamp.get(row.Camp__c).put(row.QuestionKey__c, row);
    }
    return byCamp;
  }

  private static Map<String, Object> answersOf(
    Map<String, ImportAnswer__c> byQuestion,
    Set<Id> before
  ) {
    List<String> questions = new List<String>(byQuestion.keySet());
    questions.sort();
    List<Object> answers = new List<Object>();
    for (String question : questions) {
      ImportAnswer__c row = byQuestion.get(question);
      answers.add(
        new Map<String, Object>{
          'question' => question,
          'answer' => row.Answer__c,
          'kept' => before.contains(row.Id)
        }
      );
    }
    return new Map<String, Object>{ 'answers' => answers };
  }

  private static Map<String, Object> answer(Object value) {
    return new Map<String, Object>{ 'answer' => value };
  }

  private static Map<String, Object> askOf(Map<String, Object> testCase) {
    return (Map<String, Object>) testCase.get('ask');
  }

  /** The cases of one call: only those are read (a case's text names its call). */
  private static List<Map<String, Object>> casesOf(String call) {
    return RulebookCases.read(
      RulebookCases.ofCalls(CASES, new Set<String>{ call })
    );
  }
}
