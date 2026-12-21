/**
 * The shared rule examples (staticresources/RuleExamples.json), which the screens' code must
 * also pass (importEngine ruleExamples.test.js), so the two can't drift apart.
 */
@IsTest
private class RuleExamplesTest {
  private static Map<String, Object> examples() {
    String ours = PackageSchema.namespace();
    StaticResource found = [
      SELECT Body
      FROM StaticResource
      WHERE Name = 'RuleExamples' AND NamespacePrefix = :ours
      LIMIT 1
    ];
    return (Map<String, Object>) JSON.deserializeUntyped(found.Body.toString());
  }

  private static List<String> texts(Object values) {
    List<String> out = new List<String>();
    for (Object each : (List<Object>) values) {
      out.add((String) each);
    }
    return out;
  }

  // INGEST-2.2
  @IsTest
  static void namesFoldAsTheImportFoldsThem() {
    List<Object> cases = (List<Object>) examples().get('foldedNames');
    Assert.isFalse(cases.isEmpty());
    for (Object each : cases) {
      Map<String, Object> example = (Map<String, Object>) each;
      Assert.areEqual(
        (String) example.get('fold'),
        IncomingBatch.fold((String) example.get('name'))
      );
    }
  }

  // API-1.25: the one way a name finds a record, the connector's foundByName passing the same
  // examples (connect common.test.js).
  @IsTest
  static void aNameFindsAsTheConnectorFindsIt() {
    List<Object> cases = (List<Object>) examples().get('foundByName');
    Assert.isFalse(cases.isEmpty());
    for (Object each : cases) {
      Map<String, Object> example = (Map<String, Object>) each;
      List<Integer> expected = new List<Integer>();
      for (Object at : (List<Object>) example.get('found')) {
        expected.add((Integer) at);
      }
      Assert.areEqual(
        expected,
        FoundByName.called(
          texts(example.get('names')),
          (String) example.get('asked')
        ),
        (String) example.get('about')
      );
    }
  }

  // API-1.25, API-1.182: two or more found for one name are asked about in one wording, the
  // connector's sameNameSaid passing the same examples (connect common.test.js).
  @IsTest
  static void twoFoundAreAskedAboutAsTheConnectorAsks() {
    List<Object> cases = (List<Object>) examples().get('sameNameSaid');
    Assert.isFalse(cases.isEmpty());
    for (Object each : cases) {
      Map<String, Object> example = (Map<String, Object>) each;
      Assert.areEqual(
        (String) example.get('said'),
        FoundByName.sameNameSaid(
          texts(example.get('names')),
          (String) example.get('things')
        ),
        (String) example.get('about')
      );
    }
  }

  // INGEST-2.22, API-4.9: one answer to "was this renamed?", the same fold as the import screens'
  // (importEngine renamedExamples.test.js passes these examples through similarPairs): once,
  // twice, back, capitals and spacing, a name another record has now, an outside system's new item
  // under an old name. An example's history is replayed through FormerNames.note, the trigger's
  // rule, to give its former names.
  @IsTest
  static void aRenameIsFoundAsTheImportScreensFindIt() {
    List<Object> cases = (List<Object>) examples().get('renamedFrom');
    Assert.isFalse(cases.isEmpty());
    for (Object each : cases) {
      Map<String, Object> example = (Map<String, Object>) each;
      List<SObject> records = new List<SObject>();
      for (Object item : (List<Object>) example.get('records')) {
        records.add(activityOf((Map<String, Object>) item, example));
      }
      SObject found = FormerNames.renamedFrom(
        (String) example.get('asked'),
        records
      );
      Assert.areEqual(
        (String) example.get('renamedTo'),
        found == null ? null : (String) found.get('Name'),
        (String) example.get('about')
      );
    }
  }

  /**
   * An example's record as an activity; with a history, first checks that renaming through it
   * keeps these former names (FormerNames.note, the trigger's rule).
   */
  private static Activity__c activityOf(
    Map<String, Object> record,
    Map<String, Object> example
  ) {
    Activity__c activity = new Activity__c(
      Name = (String) record.get('name'),
      FormerNames__c = String.join(texts(record.get('formerNames')), '\n')
    );
    if (record.get('history') != null) {
      Activity__c replayed = replay(texts(record.get('history')));
      String about = (String) example.get('about');
      Assert.areEqual(activity.Name, replayed.Name, about);
      Assert.areEqual(
        blankAsNull(activity.FormerNames__c),
        blankAsNull(replayed.FormerNames__c),
        about
      );
    }
    return activity;
  }

  private static String blankAsNull(String text) {
    return String.isBlank(text) ? null : text;
  }

  /** An activity renamed through these names in turn, as its trigger keeps its former names. */
  private static Activity__c replay(List<String> names) {
    Id fakeId =
      Activity__c.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED)
        .getKeyPrefix() + '000000000001';
    Activity__c now = new Activity__c(Id = fakeId, Name = names[0]);
    for (Integer i = 1; i < names.size(); i++) {
      Activity__c next = new Activity__c(
        Id = fakeId,
        Name = names[i],
        FormerNames__c = now.FormerNames__c
      );
      FormerNames.note(
        new List<SObject>{ next },
        new Map<Id, SObject>{ fakeId => now },
        Activity__c.FormerNames__c
      );
      now = next;
    }
    return now;
  }

  // MEMO-4.2
  @IsTest
  static void aDeletedLinkedChoiceIsRememberedByTheNameTheImportLooksFor() {
    List<Object> cases = (List<Object>) examples().get('deletedLinkedChoices');
    Assert.isFalse(cases.isEmpty());
    for (Object each : cases) {
      Map<String, Object> example = (Map<String, Object>) each;
      Assert.areEqual(
        (String) example.get('name'),
        SetupDeletionElectives.linkedChoiceName(
          (String) example.get('activity'),
          texts(example.get('days')),
          texts(example.get('blocks'))
        )
      );
    }
  }

  // MEMO-4.4
  @IsTest
  static void aLearnedAnswerIsChangedOnlyToWhatTheScreenOffers() {
    List<Object> cases = (List<Object>) examples().get('learnedChoices');
    Assert.isFalse(cases.isEmpty());
    for (Object each : cases) {
      Map<String, Object> example = (Map<String, Object>) each;
      String question = (String) example.get('question');
      List<String> answers = texts(example.get('answers'));
      Set<String> allowed = LearnedChoices.allowed(
        question,
        null,
        LearnedChoices.PairNames.NEITHER
      );
      Assert.areEqual(
        new Set<String>(answers),
        allowed ?? new Set<String>(),
        question
      );
      for (String answer : answers) {
        Assert.isTrue(
          LearnedChoices.allows(
            question,
            null,
            answer,
            LearnedChoices.PairNames.NEITHER
          ),
          question
        );
      }
    }
  }

  // GEN-2.6
  @IsTest
  static void aGroupIsAtCampWhereTheEngineAndCampSetupSayItIs() {
    List<Object> cases = (List<Object>) examples().get('atCamp');
    Assert.isFalse(cases.isEmpty());
    for (Object each : cases) {
      Map<String, Object> example = (Map<String, Object>) each;
      Group__c grp = new Group__c(
        Availability__c = (String) example.get('availability')
      );
      TimeBlock__c block = new TimeBlock__c(
        PartOfDay__c = (String) example.get('partOfDay')
      );
      Assert.areEqual(
        (Boolean) example.get('atCamp'),
        SetTimePlan.atCamp(grp, block),
        JSON.serialize(example)
      );
    }
  }
}
