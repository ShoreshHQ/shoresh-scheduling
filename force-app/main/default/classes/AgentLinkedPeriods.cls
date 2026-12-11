/**
 * The periods a person's AI names on a linked choice (docs/protocol/api.md API-1.132, API-1.133),
 * as the linked choices editor offers them: where the set sits, and any it has already. A time
 * block two programs share there is asked about, never picked. Read in user mode: the person's
 * own access.
 */
public with sharing class AgentLinkedPeriods {
  private AgentLinkedChoiceRefs refs;
  // Its own periods: one of them settles a name two programs share.
  public Set<String> held = new Set<String>();
  private static final List<String> WEEKDAYS = new List<String>{
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday'
  };

  public AgentLinkedPeriods(AgentLinkedChoiceRefs refs) {
    this.refs = refs;
  }

  /** Where the set sits, as "Monday|<block>". */
  public Set<String> placed() {
    Set<String> keys = new Set<String>();
    for (LinkedChoicePlaces.Cell cell : refs.places().cells) {
      keys.add(cell.weekday + '|' + cell.blockId);
    }
    return keys;
  }

  /**
   * The periods an AI read a linked choice holding (seen.times), wherever the set sits now: any
   * weekday and time block of the season. One may be ticked back (ELECT-4.12).
   */
  public List<LinkedChoiceSaves.Period> seen(List<Object> asked) {
    Set<String> anywhere = new Set<String>();
    if (!asked.isEmpty()) {
      for (TimeBlock__c block : [
        SELECT Id
        FROM TimeBlock__c
        WHERE Program__r.Season__c = :refs.season.Id
        WITH USER_MODE
      ]) {
        for (String weekday : WEEKDAYS) {
          anywhere.add(weekday + '|' + block.Id);
        }
      }
    }
    return of(asked, anywhere);
  }

  /** Periods as "Monday|<block>". */
  public static Set<String> keysOf(List<LinkedChoiceSaves.Period> periods) {
    Set<String> keys = new Set<String>();
    for (LinkedChoiceSaves.Period each : periods) {
      keys.add(each.weekday + '|' + each.blockId);
    }
    return keys;
  }

  /** A linked choice's own periods, as "Monday|<block>". */
  public static Set<String> heldBy(LinkedChoice__c choice) {
    Set<String> keys = new Set<String>();
    if (choice != null) {
      for (LinkedChoiceTime__c row : choice.Times__r) {
        keys.add(row.Weekday__c + '|' + row.TimeBlock__c);
      }
    }
    return keys;
  }

  /**
   * The periods named ({day, time, program}), each one of those offered (a key of "Monday|<block>").
   * A name two programs' time blocks share at that place is asked about (program), never picked.
   */
  public List<LinkedChoiceSaves.Period> of(
    List<Object> asked,
    Set<String> offered
  ) {
    List<LinkedChoiceSaves.Period> result = new List<LinkedChoiceSaves.Period>();
    if (asked.isEmpty()) {
      return result;
    }
    Map<Id, TimeBlock__c> blocks = new Map<Id, TimeBlock__c>(
      [
        SELECT Id, Name, Program__r.Name
        FROM TimeBlock__c
        WHERE Program__r.Season__c = :refs.season.Id
        WITH USER_MODE
      ]
    );
    for (Object each : asked) {
      result.add(periodOf(each, offered, blocks));
    }
    return result;
  }

  private LinkedChoiceSaves.Period periodOf(
    Object asked,
    Set<String> offered,
    Map<Id, TimeBlock__c> blocks
  ) {
    if (!(asked instanceof Map<String, Object>)) {
      throw new SchedulingException(
        'Each time in times says its day and time, like {"day": "Monday", "time": "Period 2"}.'
      );
    }
    Map<String, Object> period = (Map<String, Object>) asked;
    String weekday = AgentSpecialDay.weekdayOf(AgentFields.text(period, 'day'));
    String blockName = AgentFields.text(period, 'time');
    String program = AgentFields.text(period, 'program');
    List<TimeBlock__c> there = new List<TimeBlock__c>();
    List<String> names = new List<String>();
    for (TimeBlock__c block : inProgram(blocks.values(), program)) {
      if (offered.contains(weekday + '|' + block.Id)) {
        there.add(block);
        names.add(block.Name);
      }
    }
    // As every name is found (FoundByName): spelled exactly so wins over a look-alike.
    List<Id> found = new List<Id>();
    List<String> programs = new List<String>();
    for (Integer i : FoundByName.called(names, blockName)) {
      found.add(there[i].Id);
      programs.add(there[i].Program__r.Name);
    }
    settle(found, programs, weekday);
    programs.sort();
    String words = DayWords.sayWeekday(weekday) + ' ' + blockName;
    refuseUnlessOne(found, programs, words);
    LinkedChoiceSaves.Period result = new LinkedChoiceSaves.Period();
    result.weekday = weekday;
    result.blockId = found[0];
    return result;
  }

  /**
   * The time blocks of the program asked (all, when none is), the program found as every name
   * is found (FoundByName).
   */
  private static List<TimeBlock__c> inProgram(
    List<TimeBlock__c> blocks,
    String program
  ) {
    List<String> programNames = new List<String>();
    for (TimeBlock__c block : blocks) {
      programNames.add(block.Program__r.Name);
    }
    Set<String> asked = FoldedNames.namesFound(programNames, program);
    List<TimeBlock__c> there = new List<TimeBlock__c>();
    for (TimeBlock__c block : blocks) {
      if (String.isBlank(program) || asked.contains(block.Program__r.Name)) {
        there.add(block);
      }
    }
    return there;
  }

  /** A name two programs share, where only one of them is held: that one. */
  private void settle(List<Id> found, List<String> programs, String weekday) {
    List<Integer> own = new List<Integer>();
    for (Integer i = 0; i < found.size(); i++) {
      if (held.contains(weekday + '|' + found[i])) {
        own.add(i);
      }
    }
    if (found.size() > 1 && own.size() == 1) {
      Id one = found[own[0]];
      found.clear();
      found.add(one);
      programs.clear();
    }
  }

  private void refuseUnlessOne(
    List<Id> found,
    List<String> programs,
    String words
  ) {
    if (found.isEmpty()) {
      throw new SchedulingException(
        refs.electiveSet.Name +
          ' isn\'t at ' +
          words +
          ' on any schedule.' +
          missing() +
          ' Nothing was changed.'
      );
    }
    if (found.size() > 1) {
      throw new SchedulingException(
        String.join(programs, ' and ') +
          ' both have ' +
          words +
          ', so Shoresh can\'t tell which you mean (program says whose).' +
          ' Nothing was changed.'
      );
    }
  }

  /** " Not every schedule could be read…", when that's so. */
  private String missing() {
    return refs.places().complete
      ? ''
      : ' Not every schedule could be read, so some places ' +
        refs.electiveSet.Name +
        ' sits may be missing.';
  }
}
