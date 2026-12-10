/**
 * WeekTickets, the week's ticket (ADR 0005 §9): its stamp, what each kind of change takes a
 * ticket that is missing, blank, empty, different or the same to mean, and the ticket a write
 * leaves. The write is on GeneratedTestData's synthetic camp.
 */
@IsTest
private class WeekTicketsTest {
  private static final String WEEK = '2026-06-29:3,2026-06-30:1';

  private static ScheduleDays.DayGrid dayAt(Date dateValue, Integer revision) {
    ScheduleDays.DayGrid read = new ScheduleDays.DayGrid();
    read.day = dateValue;
    read.revision = revision;
    return read;
  }

  @IsTest
  static void theStampIsEachDaysRevisionInOrder() {
    Assert.areEqual(
      WEEK,
      WeekTickets.stamp(
        new List<ScheduleDays.DayGrid>{
          dayAt(Date.newInstance(2026, 6, 29), 3),
          dayAt(Date.newInstance(2026, 6, 30), 1)
        }
      )
    );
    Assert.areEqual('', WeekTickets.stamp(new List<ScheduleDays.DayGrid>()));
  }

  private static Boolean seen(
    WeekTickets.Change change,
    String now,
    String ticket
  ) {
    return WeekTickets.stillAsSeen(change, now, ticket);
  }

  // LOCK-4.7: a lock, or a change the AI makes, must say what it saw.
  @IsTest
  static void aLockOrTheAisChangeIsAsSeenOnlyWithTheExactTicket() {
    WeekTickets.Change ai = WeekTickets.Change.LOCK_OR_AI;
    Assert.isTrue(seen(ai, WEEK, WEEK), 'match');
    Assert.isFalse(seen(ai, WEEK, WEEK + '1'), 'mismatch');
    Assert.isFalse(seen(ai, WEEK, null), 'null');
    Assert.isFalse(seen(ai, '', ''), 'empty, on no days');
    Assert.isFalse(seen(ai, '', ' '), 'blank, on no days');
    Assert.isFalse(seen(ai, '', null), 'null, on no days');
    Assert.isFalse(
      seen(ai, '2026-06-29:null', '2026-06-29:NULL'),
      'capitals count'
    );
  }

  @IsTest
  static void aSaveReadsNoTicketAsAWeekWithNoDays() {
    WeekTickets.Change save = WeekTickets.Change.SAVE;
    Assert.isTrue(seen(save, WEEK, WEEK), 'match');
    Assert.isFalse(seen(save, WEEK, WEEK + '1'), 'mismatch');
    Assert.isFalse(seen(save, WEEK, null), 'null');
    Assert.isFalse(seen(save, WEEK, ''), 'empty');
    Assert.isTrue(seen(save, '', ''), 'empty, on no days');
    Assert.isTrue(seen(save, '', null), 'null, on no days');
    Assert.isFalse(seen(save, '', ' '), 'blank, on no days');
    Assert.isFalse(
      seen(save, '2026-06-29:null', '2026-06-29:NULL'),
      'capitals count'
    );
  }

  @IsTest
  static void aWholeWeekChangeTakesEmptyAsAWeekWithNoDaysAndNoTicketAsNever() {
    WeekTickets.Change wholeWeek = WeekTickets.Change.WHOLE_WEEK;
    Assert.isTrue(seen(wholeWeek, WEEK, WEEK), 'match');
    Assert.isFalse(seen(wholeWeek, WEEK, WEEK + '1'), 'mismatch');
    Assert.isFalse(seen(wholeWeek, WEEK, null), 'null');
    Assert.isFalse(seen(wholeWeek, WEEK, ''), 'empty');
    Assert.isTrue(seen(wholeWeek, '', ''), 'empty, on no days');
    Assert.isFalse(seen(wholeWeek, '', null), 'null, on no days');
    Assert.isFalse(seen(wholeWeek, '', ' '), 'blank, on no days');
    Assert.isTrue(
      seen(wholeWeek, '2026-06-29:null', '2026-06-29:NULL'),
      'capitals ignored'
    );
  }

  @IsTest
  static void aPreviewDoesNotCheckAnUnknownTicket() {
    WeekTickets.Change preview = WeekTickets.Change.PREVIEW;
    Assert.isTrue(seen(preview, WEEK, WEEK), 'match');
    Assert.isFalse(seen(preview, WEEK, WEEK + '1'), 'mismatch');
    Assert.isTrue(seen(preview, WEEK, null), 'null');
    Assert.isFalse(seen(preview, WEEK, ''), 'empty');
    Assert.isTrue(seen(preview, '', ''), 'empty, on no days');
    Assert.isFalse(seen(preview, '', ' '), 'blank, on no days');
    Assert.isTrue(
      seen(preview, '2026-06-29:null', '2026-06-29:NULL'),
      'capitals ignored'
    );
  }

  @IsTest
  static void afterWriteTakesTheWrittenRevisionsAndKeepsTheRest() {
    List<ScheduleDays.DayGrid> read = new List<ScheduleDays.DayGrid>{
      dayAt(Date.newInstance(2026, 6, 29), 3),
      dayAt(Date.newInstance(2026, 6, 30), 1),
      dayAt(Date.newInstance(2026, 7, 1), null)
    };
    Assert.areEqual(
      '2026-06-29:3,2026-06-30:2,2026-07-01:1',
      WeekTickets.afterWrite(
        read,
        new Map<Date, Integer>{
          Date.newInstance(2026, 6, 30) => 2,
          Date.newInstance(2026, 7, 1) => 1
        }
      )
    );
    Assert.areEqual(
      WeekTickets.stamp(read),
      WeekTickets.afterWrite(read, new Map<Date, Integer>()),
      'Nothing written'
    );
  }

  // The ticket a write leaves is the one the week is then read at, without reading it again.
  @IsTest
  static void theTicketAfterADayWriteIsTheWeekAsReadAgain() {
    System.runAs(TestData.scheduler()) {
      GeneratedTestData.camp();
      Id draftId = GeneratedTestData.generated();
      List<ScheduleDays.DayGrid> read = ScheduleDays.read(draftId);
      String was = WeekTickets.stamp(read);
      Test.startTest();
      Map<Date, Integer> written = ScheduleDaySaves.write(
        draftId,
        new List<ScheduleDaySaves.DaySave>{
          new ScheduleDaySaves.DaySave(
            read[1].day,
            read[1].grid,
            read[1].revision
          )
        }
      );
      String left = WeekTickets.afterWrite(read, written);
      Test.stopTest();
      Assert.areEqual(
        new Map<Date, Integer>{ read[1].day => read[1].revision + 1 },
        written
      );
      Assert.areNotEqual(was, left);
      Assert.areEqual(WeekTickets.stamp(ScheduleDays.read(draftId)), left);
    }
  }
}
