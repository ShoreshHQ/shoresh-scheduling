/**
 * SlotSetTimeItems: a fixed activity moved by hand onto a day that doesn't list it is listed there
 * as another day names it; one no day names is refused with the screen's reload advice.
 */
@IsTest
private class SlotSetTimeItemsTest {
  private static ScheduleGrid gridWith(List<ScheduleGrid.Item> items) {
    ScheduleGrid grid = new ScheduleGrid();
    grid.items.addAll(items);
    return grid;
  }

  private static ScheduleDays.DayGrid day(ScheduleGrid grid) {
    ScheduleDays.DayGrid day = new ScheduleDays.DayGrid();
    day.grid = grid;
    return day;
  }

  @IsTest
  static void aFixedActivityIsListedAsAnotherDayNamesIt() {
    ScheduleGrid grid = gridWith(new List<ScheduleGrid.Item>());
    ScheduleGrid tuesday = gridWith(
      new List<ScheduleGrid.Item>{
        new ScheduleGrid.Item('F', 'flag', 'Flag Raising')
      }
    );
    SlotSetTimeItems.bring(
      grid,
      'F:flag',
      new List<ScheduleDays.DayGrid>{ day(null), day(tuesday) }
    );
    Assert.areEqual(1, grid.items.size(), 'listed once');
    Assert.areEqual('Flag Raising', grid.items[0].name);
    Assert.areEqual('F', grid.items[0].kind);
    Assert.areEqual('flag', grid.items[0].id);
  }

  @IsTest
  static void oneNoDayNamesIsRefusedWithTheReloadAdvice() {
    ScheduleGrid grid = gridWith(new List<ScheduleGrid.Item>());
    try {
      SlotSetTimeItems.bring(
        grid,
        'F:flag',
        new List<ScheduleDays.DayGrid>{ day(null) }
      );
      Assert.fail('refused');
    } catch (SchedulingException e) {
      Assert.areEqual(
        'That change could not be read. Reload the page and try again.',
        e.getMessage()
      );
    }
    Assert.isTrue(grid.items.isEmpty(), 'nothing listed');
  }
}
