/**
 * The shared set-time clash examples (staticresources/ShoreshRuleExamples.json, setTimeClashes) as
 * SetTimePlan holds them, for SetTimeClashExamplesTest: a made-up camp held in memory, read as
 * SetTimePlanReader would read it (shoreshImportEngine ruleExamples.test.js builds the same for
 * setTimeClashes.js).
 */
@IsTest
public class SetTimeClashExamples {
  private static Integer fakes = 0;

  /** One example as SetTimePlan holds it, with the Ids its names were given. */
  private class Built {
    SetTimePlan plan = new SetTimePlan();
    Map<String, SetTimePlan.ProgramPlan> programs = new Map<String, SetTimePlan.ProgramPlan>();
    Map<String, Id> ids = new Map<String, Id>();
  }

  private static List<String> texts(Object values) {
    List<String> out = new List<String>();
    for (Object each : (List<Object>) values) {
      out.add((String) each);
    }
    return out;
  }

  /** An Id of a kind no record has, for a plan held only in memory. */
  private static Id fakeId(Schema.SObjectType kind) {
    fakes++;
    return Id.valueOf(
      kind.getDescribe().getKeyPrefix() + String.valueOf(fakes).leftPad(12, '0')
    );
  }

  private static Time clockOf(String text) {
    List<String> parts = text.split(':');
    return Time.newInstance(
      Integer.valueOf(parts[0]),
      Integer.valueOf(parts[1]),
      0,
      0
    );
  }

  public static SetTimePlan planOf(Map<String, Object> example) {
    Built built = new Built();
    addWeeks(built, texts(example.get('weeks')));
    addLocations(built, (Map<String, Object>) example.get('locations'));
    // Main, beside any others the example names (an item is in Main unless it names another).
    Map<String, Object> programs = new Map<String, Object>{
      'Main' => example.get('program')
    };
    if (example.containsKey('programs')) {
      programs.putAll((Map<String, Object>) example.get('programs'));
    }
    for (String name : programs.keySet()) {
      addProgram(built, name, (Map<String, Object>) programs.get(name));
    }
    addWeeksOff(built, (Map<String, Object>) example.get('off'));
    for (Object each : (List<Object>) example.get('items')) {
      built.plan.items.add(itemOf((Map<String, Object>) each, built));
    }
    return built.plan;
  }

  /** The season's weeks; none: one stand-in week, as SetTimePlanReader gives a season. */
  private static void addWeeks(Built built, List<String> weeks) {
    for (String week : weeks) {
      Id weekId = fakeId(Week__c.SObjectType);
      built.ids.put(week, weekId);
      built.plan.weekIds.add(weekId);
      built.plan.weekNames.put(weekId, week);
    }
    if (built.plan.weekIds.isEmpty()) {
      built.plan.weekIds.add(fakeId(Season__c.SObjectType));
    }
  }

  private static void addLocations(Built built, Map<String, Object> places) {
    for (String name : places.keySet()) {
      Location__c location = new Location__c(
        Id = fakeId(Location__c.SObjectType),
        Name = name,
        GroupsThatFit__c = (Integer) places.get(name)
      );
      built.ids.put(name, location.Id);
      built.plan.locations.put(location.Id, location);
    }
  }

  private static void addProgram(
    Built built,
    String name,
    Map<String, Object> given
  ) {
    Program__c record = new Program__c(Name = name);
    for (String day : texts(given.get('days'))) {
      record.put(SetTimePlan.dayField(Program__c.SObjectType, day), true);
    }
    SetTimePlan.ProgramPlan program = new SetTimePlan.ProgramPlan(record);
    built.programs.put(name, program);
    for (Object each : (List<Object>) given.get('blocks')) {
      List<String> b = texts(each);
      program.addBlock(
        new TimeBlock__c(
          Id = fakeId(TimeBlock__c.SObjectType),
          Name = b[0],
          StartTime__c = clockOf(b[1]),
          EndTime__c = clockOf(b[2]),
          PartOfDay__c = b[3]
        )
      );
    }
    for (Object each : (List<Object>) given.get('groups')) {
      List<String> g = texts(each);
      Group__c grp = new Group__c(
        Id = fakeId(Group__c.SObjectType),
        Name = g[0],
        Availability__c = g[1]
      );
      built.ids.put(g[0], grp.Id);
      program.groups.add(grp);
    }
  }

  /** A group away, or a place closed, in the weeks named. */
  private static void addWeeksOff(Built built, Map<String, Object> off) {
    for (String target : off.keySet()) {
      Set<Id> weeks = new Set<Id>();
      for (String week : texts(off.get(target))) {
        weeks.add(built.ids.get(week));
      }
      built.plan.weeksOff.put(built.ids.get(target), weeks);
    }
  }

  private static SetTimePlan.Item itemOf(
    Map<String, Object> given,
    Built built
  ) {
    Boolean fixed = (String) given.get('kind') == 'fixed';
    SetTimePlan.Item item = new SetTimePlan.Item();
    item.term = fixed ? 'FixedActivity' : 'RecurringActivity';
    item.name = (String) given.get('name');
    SetTimePlan.ProgramPlan program = built.programs.get(
      (String) given.get('program') ?? 'Main'
    );
    item.program = program;
    item.start = blockIndex(program, (String) given.get('block'));
    item.length = (Integer) given.get('length');
    item.locationId = built.ids.get((String) given.get('location'));
    item.earlyDay = (String) given.get('earlyDay');
    item.early = (Integer) given.get('early') ?? 0;
    item.days.addAll(
      fixed ? weekdaysOf(program.days) : texts(given.get('days'))
    );
    item.groupIds.addAll(groupsOf(given, program, fixed));
    item.weekIds.addAll(weeksOf(given, built.plan));
    return item;
  }

  private static Integer blockIndex(
    SetTimePlan.ProgramPlan program,
    String name
  ) {
    for (Integer i = 0; i < program.blocks.size(); i++) {
      if (program.blocks[i].Name == name) {
        return i;
      }
    }
    return null;
  }

  /** The days in the order of the week. */
  private static List<String> weekdaysOf(Set<String> days) {
    List<String> result = new List<String>();
    for (String day : SetTimePlan.WEEKDAYS) {
      if (days.contains(day)) {
        result.add(day);
      }
    }
    return result;
  }

  /** The groups it takes: every group in its program, or those it names. */
  private static Set<Id> groupsOf(
    Map<String, Object> given,
    SetTimePlan.ProgramPlan program,
    Boolean fixed
  ) {
    Set<String> named = fixed
      ? new Set<String>()
      : new Set<String>(texts(given.get('groups')));
    Set<Id> result = new Set<Id>();
    for (Group__c grp : program.groups) {
      if (named.isEmpty() || named.contains(grp.Name)) {
        result.add(grp.Id);
      }
    }
    return result;
  }

  /** The weeks it runs in: every week but those it is off. */
  private static Set<Id> weeksOf(Map<String, Object> given, SetTimePlan plan) {
    Set<String> off = given.containsKey('weeksOff')
      ? new Set<String>(texts(given.get('weeksOff')))
      : new Set<String>();
    Set<Id> result = new Set<Id>();
    for (Id weekId : plan.weekIds) {
      if (!off.contains(plan.weekNames.get(weekId))) {
        result.add(weekId);
      }
    }
    return result;
  }
}
