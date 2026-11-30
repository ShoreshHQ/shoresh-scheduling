/**
 * ElectiveSeatsCamp at a large camp's size, for the tests that build it once (CORE-6.22;
 * ElectiveAssignAgainLargeTest) and for an AI's requests on it (ElectiveLargeCampTest): the camp
 * kept by a class's @TestSetup and had again, seats written directly as a save leaves them, and
 * Assign as the connector sends it. Names are made up.
 */
@IsTest
public class ElectiveSeatsCampKept {
  private static final Date MONDAY = Date.newInstance(2026, 6, 29);

  /** What a class's @TestSetup keeps (KeptCamp.keepIds) to have the camp again in its tests. */
  public static Map<String, Id> toKeep(ElectiveSeatsCamp camp) {
    Map<String, Id> kept = camp.ids.clone();
    kept.put('Camp', camp.campId);
    kept.put('Chugim', camp.setId);
    kept.put('Schedule', camp.scheduleId);
    kept.put('Run', camp.runId);
    return kept;
  }

  /** The camp a class's @TestSetup kept (toKeep), its campers read again in their order. */
  public static ElectiveSeatsCamp kept(Map<String, Id> kept) {
    ElectiveSeatsCamp camp = new ElectiveSeatsCamp();
    camp.ids = kept;
    camp.campId = kept.get('Camp');
    camp.setId = kept.get('Chugim');
    camp.scheduleId = kept.get('Schedule');
    camp.runId = kept.get('Run');
    for (Camper__c camper : [
      SELECT Id
      FROM Camper__c
      WHERE Season__c = :kept.get('Season')
      WITH USER_MODE
      ORDER BY CamperNumber__c
    ]) {
      camp.campers.add(camper.Id);
    }
    return camp;
  }

  /**
   * Seats already in the run, as a save leaves them, written directly: count of the whole week's
   * (wholeWeek) from the first, in everyoneInDramaAllWeek's order, every one in Pottery, so
   * everyone in Drama moves every one.
   */
  public static List<Assignment__c> weekSeatsInPottery(
    ElectiveSeatsCamp camp,
    Integer first,
    Integer count
  ) {
    List<Assignment__c> rows = new List<Assignment__c>();
    for (Integer k = first; k < first + count; k++) {
      Integer i = k / 20;
      rows.add(
        new Assignment__c(
          ElectiveRun__c = camp.runId,
          Camper__c = camp.campers[i],
          Group__c = Math.mod(i, 2) == 0
            ? camp.ids.get('Group A')
            : camp.ids.get('Group B'),
          Date__c = MONDAY.addDays(Math.mod(k, 20) / 4),
          TimeBlock__c = camp.ids.get('Period ' + (Math.mod(k, 4) + 1)),
          Offering__c = camp.ids.get('o:Pottery')
        )
      );
    }
    return rows;
  }

  /**
   * Every camper in Drama at every time of the week (wholeWeek), as the connector sends Assign
   * (connect/electives.js): the season, week and set, seen, every seat with all its fields
   * (linkedChoiceId null when none), dropped, then confirm when given.
   */
  public static Blob everyoneInDramaFromAnAi(
    ElectiveSeatsCamp camp,
    String confirm
  ) {
    return Blob.valueOf(
      '{"season":"Summer 2026","week":"Week 1","elective_set":"Chugim","seen":' +
        JSON.serialize(AgentElectives.seenText(camp.runId, 1)) +
        ',"seats":' +
        JSON.serialize(camp.everyoneInDramaAllWeek(1).seats) +
        ',"dropped":[]' +
        (confirm == null ? '' : ',"confirm":' + JSON.serialize(confirm)) +
        '}'
    );
  }

  /**
   * One AI request to /v1/assign_elective_seats with the body given (taken out of the list, so the
   * test doesn't hold it meanwhile, as nothing outside a real request does): its answer's parts and
   * status.
   */
  public static Map<String, Object> assignThroughAnAi(List<Blob> body) {
    RestContext.request = new RestRequest();
    RestContext.request.requestURI = '/services/apexrest/v1/assign_elective_seats';
    RestContext.request.httpMethod = 'POST';
    RestContext.request.requestBody = body.remove(0);
    RestContext.response = new RestResponse();
    AgentAssignElectiveSeats.post();
    Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(
      RestContext.response.responseBody.toString()
    );
    answer.put('status', RestContext.response.statusCode);
    return answer;
  }
}
