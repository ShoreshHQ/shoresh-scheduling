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

  /** Each entry of an example's list (fields, elsewhere) by its key: their names or their fields. */
  private static List<String> listed(
    Map<String, Object> example,
    String entries,
    String key
  ) {
    List<String> result = new List<String>();
    for (Object entry : (List<Object>) example.get(entries)) {
      result.add((String) ((Map<String, Object>) entry).get(key));
    }
    return result;
  }

  /** The kind's object, parent, order and flags, as the example has them. */
  private static void assertShape(
    Map<String, Object> example,
    SetupKinds.Kind kind
  ) {
    String term = kind.term;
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
    Assert.areEqual(example.get('inProgram'), kind.inProgram, term);
    Assert.areEqual(
      String.join((List<Object>) example.get('required'), ','),
      String.join(kind.required, ','),
      term
    );
  }

  /** What an AI sets, by plain name, in the screen's order: as the AI's own field reader has it. */
  private static void assertAiFields(
    Map<String, Object> example,
    SetupKinds.Kind kind
  ) {
    String term = kind.term;
    List<String> names = listed(example, 'fields', 'name');
    Assert.areEqual(names, new List<String>(kind.fields.keySet()), term);
    if (names.isEmpty()) {
      return;
    }
    Assert.areEqual(names, AgentSetupFields.namesOf(term), term);
    List<String> read = new List<String>();
    for (String name : names) {
      read.add(localOf(AgentSetupFields.fieldOf(term, name)));
    }
    Assert.areEqual(listed(example, 'fields', 'field'), read, term);
  }

  /** What the screen saves that an AI sets elsewhere, each saying how (or that none does yet). */
  private static void assertElsewhere(
    Map<String, Object> example,
    SetupKinds.Kind kind
  ) {
    for (String how : listed(example, 'elsewhere', 'how')) {
      Assert.isTrue(String.isNotBlank(how), kind.term);
    }
    Set<String> described = new Set<String>();
    for (Schema.SObjectField field : kind.elsewhere) {
      described.add(localOf(field));
    }
    Assert.areEqual(
      new Set<String>(listed(example, 'elsewhere', 'field')),
      described,
      kind.term
    );
  }

  @IsTest
  static void eachKindIsDescribedAsTheScreensDescribeIt() {
    List<String> terms = new List<String>();
    for (Object each : kinds()) {
      Map<String, Object> example = (Map<String, Object>) each;
      String term = (String) example.get('kind');
      terms.add(term);
      SetupKinds.Kind kind = SetupKinds.of(term);
      Assert.isNotNull(kind, term);
      assertShape(example, kind);
      assertAiFields(example, kind);
      assertElsewhere(example, kind);
      Assert.areEqual(kind.inProgram, AgentSetupFields.inProgram(term), term);
    }
    List<String> ordered = new List<String>();
    List<String> found = new List<String>();
    for (SetupKinds.Kind kind : SetupKinds.all()) {
      ordered.add(kind.term);
      if (kind.foundByName) {
        found.add(kind.term);
      }
    }
    Assert.areEqual(terms, ordered);
    Assert.areEqual(found, SetupKinds.foundByName());
  }

  /** Every field an example describes: its name, parent, order, AI fields and fields set elsewhere. */
  private static Set<Schema.SObjectField> described(
    Map<String, Object> example,
    Schema.SObjectType type
  ) {
    Set<Schema.SObjectField> result = new Set<Schema.SObjectField>();
    if (example.get('named') == true) {
      result.add(fieldOf(type, 'Name'));
    }
    for (String key : new List<String>{ 'parent', 'order' }) {
      if (example.get(key) != null) {
        result.add(fieldOf(type, example.get(key)));
      }
    }
    List<String> fields = listed(example, 'fields', 'field');
    fields.addAll(listed(example, 'elsewhere', 'field'));
    for (String name : fields) {
      result.add(fieldOf(type, name));
    }
    return result;
  }

  /**
   * Whether the screens' save refuses a new row of that kind with that field set, as a field the
   * screens can't change. Any other failure is no refusal of the field: it fails the test.
   */
  private static Boolean refused(
    Schema.SObjectType type,
    Schema.SObjectField field
  ) {
    SObject row = type.newSObject();
    row.put(field, null);
    try {
      ScreenSaves.refuseWhatCannotBeSaved(new List<SObject>{ row });
    } catch (AuraHandledException e) {
      Assert.areEqual(
        'These screens can\'t change that.',
        e.getMessage(),
        String.valueOf(field)
      );
      return true;
    }
    return false;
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
      // A new row with every described field is saved.
      Set<Schema.SObjectField> fields = described(example, type);
      SObject row = type.newSObject();
      for (Schema.SObjectField field : fields) {
        row.put(field, null);
      }
      ScreenSaves.refuseWhatCannotBeSaved(new List<SObject>{ row });
      // Any other field a person can set is refused: the screens never save one the
      // description doesn't name.
      for (
        Schema.SObjectField field : type.getDescribe().fields.getMap().values()
      ) {
        Schema.DescribeFieldResult about = field.getDescribe();
        Boolean settable = about.isCreateable() || about.isUpdateable();
        if (settable && !fields.contains(field)) {
          Assert.isTrue(
            refused(type, field),
            term + ' ' + about.getLocalName()
          );
        }
      }
    }
  }
}
