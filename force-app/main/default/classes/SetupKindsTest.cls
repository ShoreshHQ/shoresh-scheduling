/**
 * The shared setup-kinds description (staticresources/SetupKinds.json), which the screens
 * (c/setupKinds setupKinds.test.js) and the AI connector's field list (connect
 * setupKinds.test.js) must also pass: the server describes each kind as they do, and an AI sets
 * exactly what the screen saves (API-1.49), every other field the screen saves named with the
 * AI's own way of setting it.
 */
@IsTest
private class SetupKindsTest {
  private static List<Object> kinds() {
    String ours = PackageSchema.namespace();
    StaticResource read = [
      SELECT Body
      FROM StaticResource
      WHERE Name = 'SetupKinds' AND NamespacePrefix = :ours
      LIMIT 1
    ];
    return (List<Object>) ((Map<String, Object>) JSON.deserializeUntyped(
        read.Body.toString()
      ))
      .get('kinds');
  }

  private static String localOf(Schema.SObjectField field) {
    return field == null ? null : PackageSchema.localName(field);
  }

  private static Schema.SObjectField fieldOf(
    Schema.SObjectType type,
    Object localName
  ) {
    Schema.SObjectField field = PackageSchema.field(type, (String) localName);
    Assert.isNotNull(field, String.valueOf(type) + ' ' + localName);
    return field;
  }

  @IsTest
  static void eachKindIsDescribedAsTheScreensDescribeIt() {
    List<Object> examples = kinds();
    List<String> terms = new List<String>();
    List<String> foundByName = new List<String>();
    for (Object each : examples) {
      Map<String, Object> example = (Map<String, Object>) each;
      String term = (String) example.get('kind');
      terms.add(term);
      SetupKinds.Kind kind = SetupKinds.of(term);
      Assert.isNotNull(kind, term);
      Assert.areEqual(kind, SetupKinds.of(kind.type), term);
      Assert.areEqual(
        example.get('object'),
        PackageSchema.localName(kind.type),
        term
      );
      Assert.areEqual(example.get('parent'), localOf(kind.parent), term);
      Assert.areEqual(example.get('order'), localOf(kind.order), term);
      Assert.areEqual(example.get('named'), kind.named, term);
      Assert.areEqual(example.get('foundByName'), kind.foundByName, term);
      if (kind.foundByName) {
        foundByName.add(term);
      }
      Assert.areEqual(example.get('inProgram'), kind.inProgram, term);
      // What an AI sets, by plain name, in the screen's order: as the AI's own field reader has it.
      List<String> names = new List<String>();
      List<String> fields = new List<String>();
      for (Object field : (List<Object>) example.get('fields')) {
        Map<String, Object> pair = (Map<String, Object>) field;
        names.add((String) pair.get('name'));
        fields.add((String) pair.get('field'));
      }
      if (kind.foundByName || !kind.fields.isEmpty()) {
        Assert.areEqual(names, AgentSetupFields.namesOf(term), term);
        Assert.areEqual(kind.inProgram, AgentSetupFields.inProgram(term), term);
        List<String> read = new List<String>();
        for (String name : names) {
          read.add(localOf(AgentSetupFields.fieldOf(term, name)));
        }
        Assert.areEqual(fields, read, term);
      } else {
        Assert.isTrue(names.isEmpty(), term);
      }
      Assert.areEqual(
        String.join((List<Object>) example.get('required'), ','),
        String.join(kind.required, ','),
        term
      );
      Set<String> elsewhere = new Set<String>();
      for (Object field : (List<Object>) example.get('elsewhere')) {
        Map<String, Object> said = (Map<String, Object>) field;
        // Each says how an AI sets it instead, or that none does yet.
        Assert.isTrue(
          String.isNotBlank((String) said.get('how')),
          term + ' ' + said.get('field')
        );
        elsewhere.add((String) said.get('field'));
      }
      Set<String> described = new Set<String>();
      for (Schema.SObjectField field : kind.elsewhere) {
        described.add(localOf(field));
      }
      Assert.areEqual(elsewhere, described, term);
    }
    List<String> ordered = new List<String>();
    for (SetupKinds.Kind kind : SetupKinds.all()) {
      ordered.add(kind.term);
    }
    Assert.areEqual(terms, ordered);
    Assert.areEqual(foundByName, SetupKinds.foundByName());
  }

  // API-1.49
  @IsTest
  static void theScreensSaveWhatAnAiSetsAndNothingTheDescriptionLeavesOut() {
    List<Object> examples = kinds();
    Assert.isFalse(examples.isEmpty());
    for (Object each : examples) {
      Map<String, Object> example = (Map<String, Object>) each;
      String term = (String) example.get('kind');
      Schema.SObjectType type = SetupKinds.of(term).type;
      // A new row with every field described: its name, order, what an AI sets, what it sets
      // elsewhere, and the record it is made under.
      Set<Schema.SObjectField> described = new Set<Schema.SObjectField>();
      if (example.get('named') == true) {
        described.add(fieldOf(type, 'Name'));
      }
      for (String key : new List<String>{ 'parent', 'order' }) {
        if (example.get(key) != null) {
          described.add(fieldOf(type, example.get(key)));
        }
      }
      for (String key : new List<String>{ 'fields', 'elsewhere' }) {
        for (Object field : (List<Object>) example.get(key)) {
          described.add(
            fieldOf(type, ((Map<String, Object>) field).get('field'))
          );
        }
      }
      SObject row = type.newSObject();
      for (Schema.SObjectField field : described) {
        row.put(field, null);
      }
      ScreenSaves.refuseWhatCannotBeSaved(new List<SObject>{ row });
      // Any other field a person can set is refused: the screens never save one the
      // description doesn't name.
      for (
        Schema.SObjectField field : type.getDescribe().fields.getMap().values()
      ) {
        Schema.DescribeFieldResult about = field.getDescribe();
        if (
          described.contains(field) ||
          !(about.isCreateable() || about.isUpdateable())
        ) {
          continue;
        }
        SObject other = type.newSObject();
        other.put(field, null);
        Boolean refused = false;
        try {
          ScreenSaves.refuseWhatCannotBeSaved(new List<SObject>{ other });
        } catch (Exception e) {
          refused = true;
        }
        Assert.isTrue(refused, term + ' ' + about.getLocalName());
      }
    }
  }
}
