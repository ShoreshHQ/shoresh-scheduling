/**
 * Rows to write held as their values (HeldRows; CORE-6.22): each made a record again with every
 * field the rows set, a blank one set to blank, and no other; a row that doesn't fit the fields is
 * refused; and held so, they take under half the heap the same rows take as records (each record
 * holds its fields' names, 14 characters longer each with the package's namespace). Made-up rows,
 * never saved.
 */
@IsTest
private class HeldRowsTest {
  private static String seatPrefix = Assignment__c.SObjectType.getDescribe(
      SObjectDescribeOptions.DEFERRED
    )
    .getKeyPrefix();

  private static Id seatId(Integer i) {
    return Id.valueOf(seatPrefix + String.valueOf(i).leftPad(12, '0'));
  }

  private static HeldRows seats() {
    return new HeldRows(
      Assignment__c.SObjectType,
      new List<SObjectField>{
        Assignment__c.Id,
        Assignment__c.TimeBlock__c,
        Assignment__c.SpecialBlock__c,
        Assignment__c.Date__c
      }
    );
  }

  @IsTest
  static void eachRowIsMadeAgainWithEveryFieldTheRowsSet() {
    HeldRows held = seats();
    held.add(
      new List<Object>{ seatId(7), null, 'b2', Date.newInstance(2026, 7, 6) }
    );
    held.add(new List<Object>{ null, null, 'b3', null });

    Assert.areEqual(2, held.size());
    Assignment__c made = (Assignment__c) held.get(0);
    Assert.areEqual(seatId(7), made.Id);
    Assert.areEqual('b2', made.SpecialBlock__c);
    Assert.areEqual(Date.newInstance(2026, 7, 6), made.Date__c);
    // A blank one is set to blank (an update that clears it), and no field the rows don't set.
    Assert.isTrue(made.isSet(Assignment__c.TimeBlock__c));
    Assert.isNull(made.TimeBlock__c);
    Assert.isFalse(made.isSet(Assignment__c.Locked__c));
    Assert.areEqual(4, made.getPopulatedFieldsAsMap().size());
    List<SObject> all = held.takeAll();
    Assert.areEqual(2, all.size());
    Assert.areEqual(0, held.size(), 'Taken, none is held');
    Assert.areEqual(Assignment__c.SObjectType, all[1].getSObjectType());
    Assert.areEqual('b3', ((Assignment__c) all[1]).SpecialBlock__c);
    Assert.isNull(all[1].Id);
    Assert.areEqual(0, new HeldRows().size());
  }

  @IsTest
  static void aRowThatDoesntFitTheFieldsIsRefused() {
    for (HeldRows held : new List<HeldRows>{ seats(), new HeldRows() }) {
      try {
        held.add(new List<Object>{ seatId(1), 'b2' });
        Assert.fail('A row of 2 values was held');
      } catch (IllegalArgumentException e) {
        Assert.isTrue(e.getMessage().contains('2 values'), e.getMessage());
      }
      Assert.areEqual(0, held.size());
    }
  }

  // Each kept from the values given, made fresh for each row, as Assign's are (CORE-6.22).
  @IsTest
  static void heldAsValuesTheyTakeUnderHalfTheHeapOfRecords() {
    Integer before = Limits.getHeapSize();
    List<Assignment__c> records = new List<Assignment__c>();
    for (Integer i = 0; i < 2000; i++) {
      records.add(
        new Assignment__c(
          Id = seatId(i),
          TimeBlock__c = null,
          SpecialBlock__c = 'b' + i,
          Date__c = Date.newInstance(2026, 7, 6).addDays(i)
        )
      );
    }
    Integer asRecords = Limits.getHeapSize() - before;
    records = null;
    before = Limits.getHeapSize();
    HeldRows held = seats();
    for (Integer i = 0; i < 2000; i++) {
      held.add(
        new List<Object>{
          seatId(i),
          null,
          'b' + i,
          Date.newInstance(2026, 7, 6).addDays(i)
        }
      );
    }
    Integer asValues = Limits.getHeapSize() - before;
    Assert.areEqual(2000, held.size());
    Assert.isTrue(
      asValues * 2 < asRecords,
      'Held: ' + asValues + ' bytes; as records: ' + asRecords
    );
  }
}
