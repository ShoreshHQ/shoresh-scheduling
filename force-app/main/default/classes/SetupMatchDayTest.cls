/**
 * One day of "Update to match setup" (SetupMatchDay), through its interface: the draft's day and
 * the day setup makes now go in; the dots, and the changes with their reasons, come out. One
 * group's day of six time blocks, setup held in memory (nothing saved). Where a placement moved:
 * it is paired, in order, with a new placement of the same thing in the same group's day, a
 * placement of several time blocks being one; anything else moved nowhere (SetupMatchMoves).
 */
@IsTest
private class SetupMatchDayTest {
  private static final Date MONDAY = Date.newInstance(2026, 6, 29);
  private static final Id GROUP_ID = fakeId(Group__c.SObjectType, 1);
  private static final ScheduleGrid.Item REST = new ScheduleGrid.Item(
    'R',
    fakeId(RecurringActivity__c.SObjectType, 1),
    'Rest'
  );
  private static final ScheduleGrid.Item SWIM = new ScheduleGrid.Item(
    'A',
    fakeId(Activity__c.SObjectType, 1),
    'Swim'
  );

  private static Id fakeId(Schema.SObjectType type, Integer n) {
    return Id.valueOf(
      type.getDescribe(SObjectDescribeOptions.DEFERRED).getKeyPrefix() +
      String.valueOf(n).leftPad(12, '0')
    );
  }

  private static Id blockId(Integer period) {
    return fakeId(TimeBlock__c.SObjectType, period);
  }

  /** Program Main: one group at camp all day, six time blocks, no activity set up. */
  private static SetupMatchRules rules() {
    GeneratedSetup setup = new GeneratedSetup(
      new Program__c(Name = 'Main'),
      new Week__c(Name = 'Week 1')
    );
    setup.groups = new List<Group__c>{
      new Group__c(Id = GROUP_ID, Name = 'Group A')
    };
    setup.blocks = new List<TimeBlock__c>();
    for (Integer b = 1; b <= 6; b++) {
      setup.blocks.add(new TimeBlock__c(Id = blockId(b), Name = 'Period ' + b));
    }
    setup.exceptions = new List<WeekException__c>();
    return new SetupMatchRules(setup);
  }

  /** The group's day: a token per time block ('' Open, '1' the item, '^' carries on). */
  private static ScheduleGrid day(ScheduleGrid.Item item, List<String> row) {
    ScheduleGrid grid = new ScheduleGrid();
    grid.groups.add(
      new ScheduleGrid.GroupRef(String.valueOf(GROUP_ID), 'Group A')
    );
    for (Integer b = 1; b <= row.size(); b++) {
      grid.blocks.add(
        new ScheduleGrid.Block(String.valueOf(blockId(b)), 'Period ' + b)
      );
    }
    grid.items.add(item);
    grid.rows.add(row);
    return grid;
  }

  private static SetupMatchDay compare(ScheduleGrid was, ScheduleGrid target) {
    return new SetupMatchDay(rules(), MONDAY).compare(was, target);
  }

  /** The day's dots by period ("2" for Period 2). */
  private static Map<String, String> dotsOf(SetupMatchDay compared) {
    Map<String, String> result = new Map<String, String>();
    for (SetupMatch.Dot dot : compared.dots) {
      for (Integer b = 1; b <= 6; b++) {
        if (dot.key.endsWith('|' + blockId(b))) {
          result.put(String.valueOf(b), dot.words);
        }
      }
    }
    return result;
  }

  /** Whether any dot of the day says something moved. */
  private static Boolean saysMoved(SetupMatchDay compared) {
    for (SetupMatch.Dot dot : compared.dots) {
      if (dot.words.contains(' moved to ')) {
        return true;
      }
    }
    return false;
  }

  @IsTest
  static void aPlainMoveNamesWhereItWent() {
    SetupMatchDay compared = compare(
      day(REST, new List<String>{ '', '1', '', '', '', '' }),
      day(REST, new List<String>{ '', '', '', '1', '', '' })
    );
    Assert.areEqual(
      new Map<String, String>{
        '2' => 'Rest moved to Period 4',
        '4' => 'Rest moved to Period 4'
      },
      dotsOf(compared)
    );
    Assert.areEqual(
      String.valueOf(MONDAY) + '|' + GROUP_ID + '|' + blockId(2),
      compared.dots[0].key,
      'The screen key, in the order of the day'
    );
  }

  @IsTest
  static void twiceADayOnlyTheOneThatMovedIsPaired() {
    // Draft: Rest at Period 1 and Period 5; setup now: Period 1 and Period 6.
    SetupMatchDay compared = compare(
      day(REST, new List<String>{ '1', '', '', '', '1', '' }),
      day(REST, new List<String>{ '1', '', '', '', '', '1' })
    );
    Assert.areEqual(
      new Map<String, String>{
        '5' => 'Rest moved to Period 6',
        '6' => 'Rest moved to Period 6'
      },
      dotsOf(compared),
      'Not Period 1, which stayed'
    );
  }

  @IsTest
  static void aSecondPlacementAddedMovedNowhere() {
    // Draft: Rest at Period 1 and Period 5; setup now adds a third at Period 6.
    SetupMatchDay compared = compare(
      day(REST, new List<String>{ '1', '', '', '', '1', '' }),
      day(REST, new List<String>{ '1', '', '', '', '1', '1' })
    );
    Assert.areEqual(
      new Map<String, String>{ '6' => 'Rest goes here' },
      dotsOf(compared),
      'Nothing moved: it goes here'
    );
    Assert.isFalse(saysMoved(compared), 'Moved nowhere');
  }

  @IsTest
  static void aTwoPeriodPlacementMovesAsOne() {
    // Draft: Rest over Period 1 and 2; setup now: over Period 3 and 4.
    SetupMatchDay compared = compare(
      day(REST, new List<String>{ '1', '^', '', '', '', '' }),
      day(REST, new List<String>{ '', '', '1', '^', '', '' })
    );
    Assert.areEqual(
      new Map<String, String>{
        '1' => 'Rest moved to Period 3',
        '2' => 'Rest moved to Period 3',
        '3' => 'Rest moved to Period 3',
        '4' => 'Rest moved to Period 3'
      },
      dotsOf(compared),
      'Every cell of both placements, its second period included'
    );
  }

  @IsTest
  static void aPlacementGoneWithNothingNewMovedNowhere() {
    SetupMatchDay compared = compare(
      day(REST, new List<String>{ '', '1', '', '', '', '' }),
      day(REST, new List<String>{ '', '', '', '', '', '' })
    );
    Assert.areEqual(
      new Map<String, String>{ '2' => 'Rest is no longer set up here' },
      dotsOf(compared)
    );
    Assert.isFalse(saysMoved(compared), 'Moved nowhere');
    Assert.areEqual(
      'Rest is no longer set up here',
      compared.changes[0].lines[0].reason
    );
  }

  @IsTest
  static void aPlacementLeftOutSaysWhyOnItsDotAndItsChange() {
    // Swim is no longer in setup: it is left out of the day now, and both say why.
    SetupMatchDay compared = compare(
      day(SWIM, new List<String>{ '', '1', '', '', '', '' }),
      day(SWIM, new List<String>{ '', '', '', '', '', '' })
    );
    Assert.areEqual(
      new Map<String, String>{ '2' => SetupMatchRules.DELETED },
      dotsOf(compared)
    );
    Assert.areEqual(1, compared.changes.size());
    Assert.areEqual(
      SetupMatchRules.DELETED,
      compared.changes[0].lines[0].reason
    );
    Assert.isTrue(compared.changes[0].takesChoices);
  }

  @IsTest
  static void aDayNoLongerOfTheWeekIsOneChange() {
    SetupMatchDay compared = compare(
      day(SWIM, new List<String>{ '', '1', '', '', '', '' }),
      null
    );
    Assert.areEqual(
      new Map<String, String>{ '2' => 'Not a day of Main now' },
      dotsOf(compared)
    );
    Assert.areEqual(1, compared.changes.size());
    Assert.isTrue(compared.goes());
  }

  // LOCK-5.6: the one question of each cell a change takes, a director's choice and its kind. A
  // locked placement is said "(Locked)", a cell kept empty "Locked empty"; both take a choice.
  @IsTest
  static void aChangeSaysTheLockOfEachCellItTakes() {
    // Rest (recurring) is now set up in Period 2 and Period 4.
    List<String> rows = new List<String>{ '', '1', '', '1', '', '' };
    ScheduleGrid target = day(REST, rows);
    // The draft: Swim locked in Period 2; Period 4 locked empty.
    ScheduleGrid was = day(SWIM, new List<String>{ '', '1', '', '', '', '' });
    ScheduleGridLocks.lock(was, new List<Integer>{ 0, 1 });
    ScheduleGridLocks.lock(was, new List<Integer>{ 0, 3 });
    SetupMatchDay compared = compare(was, target);
    Assert.areEqual(
      2,
      compared.changes.size(),
      JSON.serialize(compared.changes)
    );
    SetupMatch.Change swim = compared.changes[0];
    Assert.areEqual('Swim (Locked)', swim.lines[0].before);
    Assert.areEqual('Rest', swim.lines[0].after);
    Assert.isTrue(swim.takesChoices);
    SetupMatch.Change keptEmpty = compared.changes[1];
    Assert.areEqual('Locked empty', keptEmpty.lines[0].before);
    Assert.areEqual('Rest', keptEmpty.lines[0].after);
    Assert.areEqual('Rest goes here', keptEmpty.lines[0].reason);
    Assert.isTrue(keptEmpty.takesChoices);
  }

  // LOCK-5.7 (N4): an elective set setup puts at its time in an Open cell is dotted and said.
  @IsTest
  static void aSetAtItsTimeInAnOpenCellIsDotted() {
    ScheduleGrid.Item chugim = new ScheduleGrid.Item(
      'E',
      fakeId(ElectiveSet__c.SObjectType, 1),
      'Chugim'
    );
    SetupMatchDay compared = compare(
      day(SWIM, new List<String>{ '', '', '', '', '', '' }),
      day(chugim, new List<String>{ '', '', '1', '', '', '' })
    );
    Assert.areEqual('Chugim goes here', dotsOf(compared).get('3'));
    Assert.areEqual('Chugim goes here', compared.changes[0].lines[0].reason);
    Assert.isFalse(compared.changes[0].takesChoices);
  }

  // LOCK-5.6: every placement a change takes is a choice; on Generated Schedule only a lock shows
  // it was chosen by hand; on Manual Build every one was but an elective set, which a new week
  // puts at its own time.
  @IsTest
  static void onGeneratedScheduleOnlyALockShowsAChoiceWasMadeByHand() {
    ScheduleGrid.Item chugim = new ScheduleGrid.Item(
      'E',
      fakeId(ElectiveSet__c.SObjectType, 1),
      'Chugim'
    );
    List<String> row = new List<String>{ '', '1', '', '', '', '' };
    ScheduleGrid locked = day(SWIM, row.clone());
    ScheduleGridLocks.lock(locked, new List<Integer>{ 0, 1 });
    List<ScheduleGrid> grids = new List<ScheduleGrid>{
      day(SWIM, row.clone()),
      locked,
      day(chugim, row.clone())
    };
    List<Boolean> handOnGenerated = new List<Boolean>{ false, true, false };
    for (Boolean built : new List<Boolean>{ true, false }) {
      SetupMatchRules rules = rules();
      rules.built = built;
      for (Integer i = 0; i < grids.size(); i++) {
        SetupMatch.Change change = new SetupMatchDay(rules, MONDAY)
          .compare(grids[i], null)
          .changes[0];
        Assert.isTrue(change.takesChoices);
        // The last is the elective set.
        Boolean byHand = handOnGenerated[i] || (!built && i == 0);
        Assert.areEqual(
          byHand,
          AgentUpdateToMatch.said(change)
            .contains('(replaces what was chosen by hand)'),
          AgentUpdateToMatch.said(change)
        );
      }
    }
  }

  // DIV-1.4: a day's groups coming and going are named with their division too.
  @IsTest
  static void aDaysSummaryNamesAGroupOfASharedNameWithItsDivision() {
    Id other = fakeId(Group__c.SObjectType, 2);
    Division__c juniors = new Division__c(Name = 'Juniors');
    Division__c seniors = new Division__c(Name = 'Seniors');
    GeneratedSetup setup = new GeneratedSetup(
      new Program__c(Name = 'Main'),
      new Week__c(Name = 'Week 1')
    );
    setup.groups = new List<Group__c>{
      new Group__c(Id = GROUP_ID, Name = 'Group A', Division__r = juniors),
      new Group__c(Id = other, Name = 'Group A', Division__r = seniors)
    };
    ScheduleGrid was = day(SWIM, new List<String>{ '', '', '', '', '', '' });
    ScheduleGrid target = day(SWIM, new List<String>{ '', '', '', '', '', '' });
    target.groups.add(
      new ScheduleGrid.GroupRef(String.valueOf(other), 'Group A')
    );
    target.rows.add(new List<String>{ '', '', '', '', '', '' });
    setup.blocks = new List<TimeBlock__c>();
    setup.exceptions = new List<WeekException__c>();
    SetupMatchRules rules = new SetupMatchRules(setup)
      .shownOver(new List<ScheduleGrid>{ was, target });
    Assert.areEqual(
      'Monday: Group A (Seniors) added',
      new SetupMatchDay(rules, MONDAY).compare(was, target).changes[0].summary
    );
  }
}
