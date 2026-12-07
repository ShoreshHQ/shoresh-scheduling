/**
 * Rows to write held as their values (HeldRows; CORE-6.22): each made a record again as it was
 * given, a field set to blank kept blank and one never set left unset; and held so, they take a
 * fraction of the heap the same rows take as records (each record holds its fields' names, 14
 * characters longer each with the package's namespace). Made-up rows, never saved.
 */
@IsTest
private class HeldRowsTest {
  private static Id seatId(Integer i) {
    return Id.valueOf(
      Assignment__c.SObjectType.getDescribe().getKeyPrefix() +
      String.valueOf(i).leftPad(12, '0')
    );
  }

  @IsTest
  static void eachRowIsMadeAgainAsItWasGiven() {
    Assignment__c added = new Assignment__c(
      Date__c = Date.newInstance(2026, 7, 6),
      SpecialBlock__c = 'b2'
    );
    // An update that clears the linked choice: set to blank, not left unset.
    Assignment__c changed = new Assignment__c(
      Id = seatId(1),
      LinkedChoice__c = null,
      ByHand__c = false
    );
    HeldRows held = new HeldRows(new List<SObject>{ added, changed });
    held.add(new Assignment__c(SpecialBlock__c = 'b3'));

    Assert.areEqual(3, held.size());
    Assert.isFalse(held.isEmpty());
    List<SObject> made = held.all();
    Assert.areEqual(
      added.getPopulatedFieldsAsMap(),
      made[0].getPopulatedFieldsAsMap()
    );
    Assert.areEqual(
      changed.getPopulatedFieldsAsMap(),
      made[1].getPopulatedFieldsAsMap()
    );
    Assert.isTrue(
      made[1].isSet(Assignment__c.LinkedChoice__c),
      'A field set to blank stays set'
    );
    Assert.isFalse(
      made[0].isSet(Assignment__c.LinkedChoice__c),
      'A field never set stays unset'
    );
    Assert.areEqual(Assignment__c.SObjectType, made[2].getSObjectType());
    Assert.areEqual('b3', ((Assignment__c) held.get(2)).SpecialBlock__c);
    Assert.isNull(made[2].Id);
    Assert.isTrue(new HeldRows().isEmpty());
  }

  // Rows that each set the same fields, held by their values (as Assign holds its seats to
  // write): each of those fields is set on the row made again, a blank one to blank, and no other.
  @IsTest
  static void rowsGivenByTheirValuesSetEachOfTheirFields() {
    HeldRows held = new HeldRows(
      Assignment__c.SObjectType,
      new List<SObjectField>{
        Assignment__c.Id,
        Assignment__c.TimeBlock__c,
        Assignment__c.SpecialBlock__c,
        Assignment__c.Date__c
      }
    );
    held.add(
      new List<Object>{ seatId(7), null, 'b2', Date.newInstance(2026, 7, 6) }
    );
    // A record given to them is held by the same fields, and only those.
    held.add(new Assignment__c(SpecialBlock__c = 'b3', Locked__c = true));
    Assert.areEqual(2, held.size());
    Assignment__c fromRecord = (Assignment__c) held.get(1);
    Assert.areEqual('b3', fromRecord.SpecialBlock__c);
    Assert.isTrue(fromRecord.isSet(Assignment__c.Date__c));
    Assert.isFalse(fromRecord.isSet(Assignment__c.Locked__c));
    Assignment__c made = (Assignment__c) held.all()[0];
    Assert.areEqual(seatId(7), made.Id);
    Assert.isTrue(made.isSet(Assignment__c.TimeBlock__c));
    Assert.isNull(made.TimeBlock__c);
    Assert.areEqual('b2', made.SpecialBlock__c);
    Assert.areEqual(Date.newInstance(2026, 7, 6), made.Date__c);
    Assert.isFalse(
      made.isSet(Assignment__c.Locked__c),
      'Not one of its fields'
    );
    Assert.areEqual(4, made.getPopulatedFieldsAsMap().size());
  }

  @IsTest
  static void heldAsValuesTheyTakeUnderHalfTheHeapOfRecords() {
    Date day = Date.newInstance(2026, 7, 6);
    Integer before = Limits.getHeapSize();
    List<Assignment__c> records = new List<Assignment__c>();
    for (Integer i = 0; i < 2000; i++) {
      records.add(
        new Assignment__c(
          Id = seatId(i),
          Date__c = day,
          SpecialBlock__c = 'b2',
          Locked__c = false,
          ByHand__c = false
        )
      );
    }
    Integer asRecords = Limits.getHeapSize() - before;
    before = Limits.getHeapSize();
    HeldRows held = new HeldRows();
    for (Integer i = 0; i < records.size(); i++) {
      held.add(records[i]);
    }
    Integer asValues = Limits.getHeapSize() - before;
    Assert.areEqual(2000, held.size());
    Assert.isTrue(
      asValues * 2 < asRecords,
      'Held: ' + asValues + ' bytes; as records: ' + asRecords
    );
  }
}
