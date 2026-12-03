/**
 * The shared new-row examples (staticresources/ShoreshNewRowExamples.json), which the screens must
 * also pass (shoreshNewRows newRowExamples.test.js): the server starts a new location or activity
 * with what the screens start it with (Greg, 2026-10-16), and a time block saved with no part of
 * day gets the part the screens give it from its start.
 */
@IsTest
private class NewRowExamplesTest {
  private static List<Object> rows() {
    return examples('rows');
  }

  private static List<Object> examples(String key) {
    String ours = ShoreshSchema.namespace();
    StaticResource read = [
      SELECT Body
      FROM StaticResource
      WHERE Name = 'ShoreshNewRowExamples' AND NamespacePrefix = :ours
      LIMIT 1
    ];
    return (List<Object>) ((Map<String, Object>) JSON.deserializeUntyped(
        read.Body.toString()
      ))
      .get(key);
  }

  @IsTest
  static void aNewRowStartsAsTheScreensStartIt() {
    List<Object> rows = rows();
    Assert.isFalse(rows.isEmpty());
    for (Object each : rows) {
      Map<String, Object> example = (Map<String, Object>) each;
      String kind = (String) example.get('kind');
      SObject row;
      if (kind == 'Location') {
        row = new Location__c();
      } else {
        row = new Activity__c();
      }
      AgentSetupNewRow.startsWith(kind, row);
      // Each field by its local name, as the examples write it; numbers as text (1 and 1.0).
      Map<String, String> started = new Map<String, String>();
      for (Schema.SObjectField field : ShoreshSchema.populatedFields(row)) {
        started.put(
          ShoreshSchema.localName(field),
          String.valueOf(row.get(field))
        );
      }
      Map<String, String> expected = new Map<String, String>();
      Map<String, Object> fields = (Map<String, Object>) example.get('fields');
      for (String name : fields.keySet()) {
        expected.put(name, String.valueOf(fields.get(name)));
      }
      Assert.areEqual(expected, started, kind);
    }
  }

  // PROG-1.4
  @IsTest
  static void aTimeBlockSavedWithNoPartOfDayGetsTheSharedExamplesPart() {
    List<Object> parts = examples('partOfDay');
    Assert.isFalse(parts.isEmpty());
    // The scheduler makes the camp, so it is theirs to see under sharing.
    User scheduler = ShoreshTestData.scheduler();
    Id programId;
    System.runAs(scheduler) {
      Camp__c camp = ShoreshTestData.camp('Test Camp');
      Season__c season = ShoreshTestData.season(camp.Id, 'Summer 2026');
      programId = ShoreshTestData.program(season.Id, 'Main').Id;
    }
    System.runAs(scheduler) {
      List<SObject> blocks = new List<SObject>();
      for (Object each : parts) {
        List<String> clock = ((String) ((Map<String, Object>) each)
            .get('start'))
          .split(':');
        Time start = Time.newInstance(
          Integer.valueOf(clock[0]),
          Integer.valueOf(clock[1]),
          0,
          0
        );
        blocks.add(
          new TimeBlock__c(
            Program__c = programId,
            Name = 'Block ' + (blocks.size() + 1),
            StartTime__c = start,
            EndTime__c = start.addMinutes(1),
            PartOfDay__c = null
          )
        );
      }
      // Saved as the screens save a new row.
      List<Id> ids = SeasonSetupController.saveRecords(blocks);
      Map<Id, TimeBlock__c> saved = new Map<Id, TimeBlock__c>(
        [SELECT PartOfDay__c FROM TimeBlock__c WHERE Id IN :ids]
      );
      for (Integer i = 0; i < parts.size(); i++) {
        Map<String, Object> example = (Map<String, Object>) parts[i];
        Assert.areEqual(
          (String) example.get('part'),
          saved.get(ids[i]).PartOfDay__c,
          (String) example.get('start')
        );
      }
    }
  }
}
