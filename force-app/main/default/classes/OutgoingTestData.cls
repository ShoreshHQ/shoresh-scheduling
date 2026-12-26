/**
 * What the outgoing tests share: Week 1's first day, a grid of Camp Willow's Main program, a schedule
 * of Week 1 written as Publish would, and the web address's answer (synthetic camp from IncomingTestData).
 */
@IsTest
public class OutgoingTestData {
  /** Week 1's first day, with Group A at Swim (two blocks) and Group B at Flagpole then Chugim. */
  public static Date firstDay(IncomingTestData camp) {
    Week__c week = [
      SELECT StartDate__c
      FROM Week__c
      WHERE Id = :camp.ids.get('Week 1')
      WITH SYSTEM_MODE
    ];
    return week.StartDate__c;
  }

  public static ScheduleGrid grid(IncomingTestData camp) {
    return TestData.grid(
      [
        SELECT Id, Name
        FROM TimeBlock__c
        WHERE Program__c = :camp.ids.get('Main')
        WITH SYSTEM_MODE
        ORDER BY SortOrder__c
      ],
      [
        SELECT Id, Name
        FROM Group__c
        WHERE Division__c = :camp.ids.get('Juniors')
        WITH SYSTEM_MODE
        ORDER BY Name
      ],
      // Made-up records for the items: what goes out is the names Publish kept.
      new Map<String, Id>{
        'Swim' => camp.ids.get('Main'),
        'Flagpole' => camp.ids.get('Juniors')
      }
    );
  }

  /** A schedule of Week 1 with this one day, Published or a draft, written as Publish would. */
  public static Schedule__c schedule(
    IncomingTestData camp,
    String status,
    ScheduleGrid day
  ) {
    Schedule__c schedule = new Schedule__c(
      Program__c = camp.ids.get('Main'),
      Week__c = camp.ids.get('Week 1'),
      Name = status,
      Status__c = status,
      Origin__c = 'Manual'
    );
    PublishedGuard.allow();
    Database.insert(schedule, AccessLevel.SYSTEM_MODE);
    Database.insert(
      new ScheduleDay__c(
        Schedule__c = schedule.Id,
        Date__c = firstDay(camp),
        Part__c = 1,
        Revision__c = 1,
        GridFormatVersion__c = ScheduleGrid.FORMAT_VERSION,
        Grid__c = day.toText()
      ),
      AccessLevel.SYSTEM_MODE
    );
    PublishedGuard.done();
    return schedule;
  }

  /** The web address's answer: status, then the body (JSON parsed, CSV as text). */
  public static Map<String, Object> get(
    OutgoingDoors.Capability capability,
    Map<String, String> params
  ) {
    RestRequest request = new RestRequest();
    request.requestURI = '/services/apexrest/v1/' + capability.name();
    request.httpMethod = 'GET';
    request.params.putAll(params);
    RestContext.request = request;
    RestContext.response = new RestResponse();
    OutgoingDoors.byWeb(capability);
    String body = RestContext.response.responseBody.toString();
    Map<String, Object> answer = body.startsWith('{')
      ? (Map<String, Object>) JSON.deserializeUntyped(body)
      : new Map<String, Object>{ 'csv' => body };
    answer.put('status', RestContext.response.statusCode);
    return answer;
  }
}
