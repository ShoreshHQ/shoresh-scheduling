/**
 * change_special_schedule_frame: a special day's or event's own time blocks, an event's stations,
 * or Clear, as its screen changes them, through an agent or the command line
 * (docs/protocol/api.md API-1.78). Web address /v1/change_special_schedule_frame, POST {season,
 * special, kind, action, target, name, start_time, end_time, direction, seen}. It is the screen's
 * own change (SpecialScheduleController.changeFrame) at the revision the agent read (seen),
 * compared under the item's lock: saved since is refused (409), nothing changed.
 */
@RestResource(urlMapping='/v1/change_special_schedule_frame')
global with sharing class AgentSpecialFrame implements AgentRequest.Change, AgentAskFirst.Preview {
  // Why the plan can't be read, when this request's preview asked about replacing it
  // (SPECIAL-6.4); only then does the change replace it, after the person's yes.
  private String askedUnreadable;
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'special',
    'kind',
    'action',
    'target',
    'name',
    'start_time',
    'end_time',
    'direction',
    'seen'
  };
  // The plain action names, and the screen's.
  private static final Map<String, String> ACTIONS = new Map<String, String>{
    'add_time_block' => 'addBlock',
    'change_time_block' => 'changeBlock',
    'move_time_block' => 'moveBlock',
    'remove_time_block' => 'removeBlock',
    'add_station' => 'addStation',
    'rename_station' => 'renameStation',
    'move_station' => 'moveStation',
    'remove_station' => 'removeStation',
    'clear' => 'clear'
  };
  private static final Map<String, Integer> DIRECTIONS = new Map<String, Integer>{
    'earlier' => -1,
    'later' => 1,
    'left' => -1,
    'right' => 1
  };

  // The actions that take cells away for good (API-1.106).
  private static final Set<String> TAKES_CELLS = new Set<String>{
    'remove_time_block',
    'remove_station',
    'clear'
  };

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentSpecialFrame());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  /** What removing or clearing takes away; null for the changes that keep every cell. */
  public String preview(Map<String, Object> body) {
    String asked = AgentFields.text(body, 'action').toLowerCase();
    if (!TAKES_CELLS.contains(asked)) {
      return null;
    }
    AgentSpecials.Found found = AgentSpecials.find(body);
    String target = AgentFields.text(body, 'target');
    // A plan that can't be read can only be cleared (or replaced by an import): anything else is
    // refused before a question, so no Yes is ever asked for and then refused (SPECIAL-6.4).
    if (asked != 'clear' && found.plan.problem != null) {
      throw new SchedulingException(
        SpecialPlanState.unreadable(found.plan.problem) +
        ' Only clearing it, or importing a file into it, can replace it.'
      );
    }
    if (asked == 'clear' && found.plan.problem != null) {
      askedUnreadable = found.plan.problem;
      AgentAskFirst.stateIs(AgentSpecials.revisionOf(found.plan));
      return SpecialPlanState.clearingSaid(
        found.owner.name,
        found.plan.problem
      );
    }
    return asked == 'clear'
      ? 'This clears every cell of "' +
        found.owner.name +
        '". It can\'t be undone here.'
      : 'This removes ' +
        'the ' +
        found.labels.singularInSentence(
          asked == 'remove_station' ? 'Station' : 'TimeBlock'
        ) +
        ' "' +
        target +
        '" from "' +
        found.owner.name +
        '", with what is in its cells. It can\'t be undone here.';
  }

  public String run(Map<String, Object> body) {
    String asked = AgentFields.text(body, 'action').toLowerCase();
    if (
      !ACTIONS.containsKey(asked) ||
      String.isBlank(AgentFields.text(body, 'seen'))
    ) {
      throw new SchedulingException(
        'Nothing was changed. Say the action (one of ' +
          String.join(new List<String>(ACTIONS.keySet()), ', ') +
          ') and seen, as read_special_schedule said it.'
      );
    }
    AgentSpecials.Found found = AgentSpecials.find(body);
    SpecialScheduleFrame.Change change = new SpecialScheduleFrame.Change();
    change.action = ACTIONS.get(asked);
    change.name = AgentFields.text(body, 'name');
    change.unreadableSeen = askedUnreadable;
    String target = AgentFields.text(body, 'target');
    aimed(body, found, change);
    SpecialSchedule.PlanView view = changed(
      found,
      change,
      AgentSpecials.seenOf(body, 'changed')
    );
    // The page reads the plan again and its Undo starts over; it has no Undo for this (API-1.14).
    AgentSpecials.undoNone(found, asked.replace('_', ' '));
    return 'Done: ' +
      asked.replace('_', ' ') +
      (String.isBlank(target) ? '' : ' "' + target + '"') +
      ' in "' +
      found.owner.name +
      '". seen is now ' +
      (view.revision == null
        ? AgentSpecials.NEVER_SAVED
        : String.valueOf(view.revision)) +
      '.';
  }

  /** What the change is aimed at (a time block or station, by name), its times and its step. */
  private static void aimed(
    Map<String, Object> body,
    AgentSpecials.Found found,
    SpecialScheduleFrame.Change change
  ) {
    ScheduleGrid grid = found.grid;
    String asked = AgentFields.text(body, 'action').toLowerCase();
    String target = AgentFields.text(body, 'target');
    if (asked == 'add_time_block') {
      timesOf(body, change, null);
    } else if (asked.endsWith('time_block')) {
      ScheduleGrid.Block block = grid.blocks[
        AgentSpecials.blockIn(grid, target, found.labels)
      ];
      change.targetId = block.id;
      timesOf(body, change, block);
    } else if (asked.endsWith('station') && asked != 'add_station') {
      change.targetId = grid.groups[
          AgentSpecials.stationIn(grid, target, found.labels)
        ]
        .id;
    }
    if (asked.startsWith('move')) {
      change.direction = DIRECTIONS.get(
        AgentFields.text(body, 'direction').toLowerCase()
      );
    }
  }

  /** The screen's change at the revision seen; saved since is a conflict. */
  private static SpecialSchedule.PlanView changed(
    AgentSpecials.Found found,
    SpecialScheduleFrame.Change change,
    Integer revision
  ) {
    try {
      return SpecialScheduleController.changeFrame(
        found.owner.itemId,
        revision,
        change
      );
    } catch (ChangedSinceException e) {
      throw new AgentWeeks.ConflictException(
        'Changed by someone else since you read it. Nothing was changed. Read it again with read_special_schedule.'
      );
    } catch (Exception e) {
      throw AgentRefusal.wrapped('Nothing was changed. ', e);
    }
  }

  /**
   * A time block's name and times as the screen sends them ("HH:mm"); left out, they stay as the
   * block has them (a name made of its times is made again from the new ones).
   */
  private static void timesOf(
    Map<String, Object> body,
    SpecialScheduleFrame.Change change,
    ScheduleGrid.Block block
  ) {
    change.startTime = clock(body, 'start_time', block?.startTime);
    change.endTime = clock(body, 'end_time', block?.endTime);
    if (
      block != null &&
      String.isBlank(change.name) &&
      block.name != SpecialPlanClock.rangeName(block.startTime, block.endTime)
    ) {
      change.name = block.name;
    }
  }

  private static String clock(
    Map<String, Object> body,
    String key,
    String kept
  ) {
    String asked = AgentFields.text(body, key);
    if (String.isBlank(asked)) {
      return kept;
    }
    return String.valueOf(AgentSetupTimes.timeOf(key, asked)).left(5);
  }
}
