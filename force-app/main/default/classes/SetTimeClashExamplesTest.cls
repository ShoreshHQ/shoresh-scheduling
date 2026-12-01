/**
 * The shared set-time clash examples (staticresources/ShoreshRuleExamples.json, setTimeClashes):
 * the clash the save refuses first is the one the import's review finds first
 * (shoreshImportEngine setTimeClashes.js, ruleExamples.test.js), so the review can ask about every
 * clash before Add (INGEST-3.16). Each example is a made-up camp held in memory, as
 * SetTimePlanReader would read it.
 */
@IsTest
private class SetTimeClashExamplesTest {
  // INGEST-3.16
  @IsTest
  static void theSaveRefusesTheClashTheImportReviewFindsFirst() {
    List<Object> cases = examples();
    Assert.isFalse(cases.isEmpty());
    for (Object each : cases) {
      Map<String, Object> example = (Map<String, Object>) each;
      SetTimeClash clash = SetTimeClashes.first(
        SetTimeClashExamples.planOf(example)
      );
      Assert.areEqual(
        (Map<String, Object>) example.get('first'),
        clashSaid(clash),
        (String) example.get('about')
      );
    }
  }

  private static List<Object> examples() {
    String ours = ShoreshSchema.namespace();
    StaticResource found = [
      SELECT Body
      FROM StaticResource
      WHERE Name = 'ShoreshRuleExamples' AND NamespacePrefix = :ours
      LIMIT 1
    ];
    Map<String, Object> all = (Map<String, Object>) JSON.deserializeUntyped(
      found.Body.toString()
    );
    return (List<Object>) all.get('setTimeClashes');
  }

  /** A clash in the examples' words. */
  private static Map<String, Object> clashSaid(SetTimeClash clash) {
    if (clash == null) {
      return null;
    }
    Map<String, Object> said = new Map<String, Object>{
      'kind' => clash.kind.name(),
      'item' => clash.item.name
    };
    if (clash.kind == SetTimeClash.Kind.CLOSED_DAY) {
      said.put('day', clash.day);
    } else if (clash.kind == SetTimeClash.Kind.SAME_GROUP) {
      said.put('other', clash.other.name);
      said.put('group', clash.groupName);
      said.putAll(whenOf(clash));
    } else if (clash.kind == SetTimeClash.Kind.OVER_LOCATION) {
      said.put('location', clash.location.Name);
      said.put('count', clash.count);
      said.putAll(whenOf(clash));
    }
    return said;
  }

  private static Map<String, Object> whenOf(SetTimeClash clash) {
    return new Map<String, Object>{
      'block' => clash.blockName,
      'day' => clash.day,
      'week' => clash.weekName
    };
  }
}
