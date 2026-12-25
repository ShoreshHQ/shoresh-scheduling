/**
 * A seat rules case's ask for what Clear says of seats on an earlier published schedule
 * (rulebook/cases/seatRules/cases.json: clearEarlier) answered by today's Apex, for
 * ElectiveSeatReadCasesTest: ElectiveClearEarlier.earlierOf given the runs, schedules and programs
 * its reads would give, in memory, with made-up Ids (RulebookIds). Test code only.
 */
@IsTest
public class ElectiveClearEarlierCases {
  private final Map<String, Object> ask;
  private final RulebookIds weekIds = new RulebookIds(Week__c.SObjectType);
  private final RulebookIds programIds = new RulebookIds(
    Program__c.SObjectType
  );

  public ElectiveClearEarlierCases(Map<String, Object> given) {
    ask = given;
  }

  /** The answer today's Apex gives the ask. */
  public Object reply() {
    List<Map<String, Object>> weekly = new List<Map<String, Object>>();
    weekly.addAll(rowsOf('runs'));
    weekly.addAll(rowsOf('schedules'));
    for (Map<String, Object> r : weekly) {
      weekIds.name(r.get('week'));
      programIds.name(r.get('program'));
    }
    for (Map<String, Object> p : rowsOf('programs')) {
      programIds.name(p.get('id'));
    }
    weekIds.fix();
    programIds.fix();
    return clearEarlier();
  }

  private List<Map<String, Object>> rowsOf(String field) {
    return ElectiveSeatReadCases.rows(ask.get(field));
  }

  // ELECT-2.12: ElectiveClearEarlier.earlierOf, statusesOf and namedOf.
  private Object clearEarlier() {
    List<Map<String, Object>> runs = new List<Map<String, Object>>();
    for (Map<String, Object> r : rowsOf('runs')) {
      runs.add(runOf(r));
    }
    List<Schedule__c> schedules = new List<Schedule__c>();
    for (Map<String, Object> s : rowsOf('schedules')) {
      if (s.get('hasDraft') == true) {
        schedules.add(scheduleOf(s, ManualDrafts.DRAFT));
      }
      if (s.get('hasPublished') == true) {
        schedules.add(scheduleOf(s, SchedulePublish.PUBLISHED));
      }
    }
    List<Program__c> programs = new List<Program__c>();
    for (Map<String, Object> p : rowsOf('programs')) {
      programs.add(
        new Program__c(
          Id = programIds.of(p.get('id')),
          Name = (String) p.get('name')
        )
      );
    }
    List<Object> result = new List<Object>();
    for (
      ElectiveClearEarlier.Earlier each : ElectiveClearEarlier.earlierOf(
        (List<ElectiveRun__c>) JSON.deserialize(
          JSON.serialize(runs),
          List<ElectiveRun__c>.class
        ),
        ElectiveClearEarlier.statusesOf(schedules),
        ElectiveClearEarlier.namedOf(programs)
      )
    ) {
      List<Object> names = new List<Object>();
      for (ElectiveRun__c run : each.runs) {
        names.add(run.Name);
      }
      result.add(
        new Map<String, Object>{
          'week' => weekIds.caseOf(each.runs[0].Week__c),
          'program' => each.program,
          'runs' => names,
          'build' => each.build,
          'unpublish' => each.unpublish
        }
      );
    }
    return new Map<String, Object>{ 'earlier' => result };
  }

  /** A run as ElectiveClearEarlier reads it: its status, week and schedule. */
  private Map<String, Object> runOf(Map<String, Object> r) {
    Map<String, Object> run = new Map<String, Object>{
      'Name' => r.get('name'),
      // Still worked on, as the run's status says it.
      PackageSchema.queryName(ElectiveRun__c.Status__c) => r.get(
          'stillWorkedOn'
        ) == true
        ? ElectiveClear.COMMITTED
        : ManualDrafts.DRAFT,
      PackageSchema.queryName(ElectiveRun__c.Week__c) => weekIds.of(
        r.get('week')
      )
    };
    // On an earlier published schedule: a published version (PublishedRuns.onEarlier).
    Boolean earlier = r.get('earlier') == true;
    run.put(
      RulebookRecords.parentOf(ElectiveRun__c.Schedule__c),
      new Map<String, Object>{
        'attributes' => RulebookRecords.typed(Schedule__c.SObjectType),
        PackageSchema.queryName(Schedule__c.Status__c) => earlier
          ? ManualVersions.VERSION
          : ManualDrafts.DRAFT,
        PackageSchema.queryName(Schedule__c.PublishedAt__c) => earlier
          ? (Object) Datetime.newInstanceGmt(2027, 6, 1)
          : null,
        PackageSchema.queryName(Schedule__c.Program__c) => programIds.of(
          r.get('program')
        )
      }
    );
    return run;
  }

  private Schedule__c scheduleOf(Map<String, Object> s, String status) {
    return new Schedule__c(
      Week__c = weekIds.of(s.get('week')),
      Program__c = programIds.of(s.get('program')),
      Status__c = status
    );
  }
}
