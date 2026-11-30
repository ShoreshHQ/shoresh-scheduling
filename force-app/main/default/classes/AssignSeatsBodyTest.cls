/**
 * Assign's body read in one typed pass (AssignSeatsBody; CORE-6.22, API-1.67): the body the
 * connector sends, copied here verbatim, is read typed (connect.test.js
 * assignBodyIsTheOneShoreshReadsTyped checks the connector still sends exactly it, so a field added
 * on either side fails a test); and a body the typed read leaves is read the usual way, asked
 * first and refused in the same words, never confirmed by a ticket for another request. On
 * AgentElectivesTestData's synthetic camp.
 */
@IsTest
private class AssignSeatsBodyTest {
  // What the connector sends for Assign (connect/electives.js with c/shoreshElectiveSeats seats.js),
  // copied verbatim: every seat field, linkedChoiceId null, and what did not run (t, a, h, m).
  private static final String CONNECTOR_BODY = '{"season":"Summer 2026","week":"Week 1","elective_set":"Chugim","seen":"a0B000000000001:1","seats":[{"camperId":"a05000000000001","day":"2027-07-05","blockId":"a0F000000000001","offeringId":"a0J000000000002","linkedChoiceId":null},{"camperId":"a05000000000002","day":"2027-07-05","blockId":"a0F000000000001","offeringId":"a0J000000000001","linkedChoiceId":null},{"camperId":"a05000000000003","day":"2027-07-05","blockId":"a0F000000000001","offeringId":"a0J000000000001","linkedChoiceId":null},{"camperId":"a05000000000004","day":"2027-07-05","blockId":"a0F000000000001","offeringId":"a0J000000000002","linkedChoiceId":null},{"camperId":"a05000000000001","day":"2027-07-06","blockId":"a0F000000000001","offeringId":"a0J000000000002","linkedChoiceId":null},{"camperId":"a05000000000002","day":"2027-07-06","blockId":"a0F000000000001","offeringId":"a0J000000000001","linkedChoiceId":null},{"camperId":"a05000000000003","day":"2027-07-06","blockId":"a0F000000000001","offeringId":"a0J000000000001","linkedChoiceId":null},{"camperId":"a05000000000004","day":"2027-07-06","blockId":"a0F000000000001","offeringId":"a0J000000000002","linkedChoiceId":null}],"dropped":[{"t":"2027-07-05|a0F000000000001|a0G000000000001","a":"a0K000000000003","h":0,"m":3},{"t":"2027-07-06|a0F000000000001|a0G000000000001","a":"a0K000000000003","h":0,"m":3}],"confirm":"t1"}';

  // CORE-6.22, API-1.67: the connector's own body is read typed, in one pass.
  @IsTest
  static void theConnectorsBodyIsReadTyped() {
    Test.startTest();
    AssignSeatsBody read = AssignSeatsBody.read(CONNECTOR_BODY);
    Test.stopTest();
    Assert.isNotNull(read, 'Read typed, not left to the usual read');
    Assert.areEqual(8, read.seats.size());
    Map<String, Object> asSent = (Map<String, Object>) ((List<Object>) ((Map<String, Object>) JSON.deserializeUntyped(
        CONNECTOR_BODY
      ))
      .get('seats'))[0];
    Assert.areEqual(
      Id.valueOf((String) asSent.get('camperId')),
      read.seats[0].camperId
    );
    Assert.areEqual(Date.newInstance(2027, 7, 5), read.seats[0].day);
    Assert.isNull(read.seats[0].linkedChoiceId);
    List<ElectiveSeatSaves.DroppedIn> dropped = (List<ElectiveSeatSaves.DroppedIn>) read.fields.get(
      'dropped'
    );
    Assert.areEqual(2, dropped.size());
    Assert.areEqual(0, dropped[0].h);
    Assert.areEqual(3, dropped[0].m);
    Assert.areEqual('Chugim', read.fields.get('elective_set'));
    Assert.areEqual('t1', read.fields.get(AgentAskFirst.FIELD));
    Assert.areEqual(
      64,
      ((String) read.fields.get('seats')).length(),
      'The seats are their digest in the fields'
    );
  }

  /** Assign of everyone in Drama, with the run as it is now; each seat with a note when asked. */
  private static Map<String, Object> everyoneInDrama(Boolean noted) {
    List<Object> seats = AgentElectivesTestData.everyoneInDrama();
    if (noted) {
      for (Object each : seats) {
        ((Map<String, Object>) each).put('note', 'from a newer connector');
      }
    }
    return AgentElectivesTestData.asked(
      new Map<String, Object>{
        'seen' => AgentElectivesTestData.seen(
          AgentElectivesTestData.revision()
        ),
        'seats' => seats
      }
    );
  }

  /** The words Assign's preview gave last. */
  private static String said() {
    return (String) ((Map<String, Object>) JSON.deserializeUntyped(
        RestContext.response.responseBody.toString()
      ))
      .get('message');
  }

  // API-1.106, API-1.67: a body the typed read leaves (a seat with a field it doesn't read) is read
  // the usual way: asked first in the same words, and done with its own confirm.
  @IsTest
  static void aBodyTheTypedReadLeavesIsReadTheUsualWay() {
    System.runAs(ShoreshTestData.scheduler()) {
      AgentElectivesTestData.camp();
      Map<String, Object> plain = everyoneInDrama(false);
      Map<String, Object> noted = everyoneInDrama(true);
      Assert.isNull(
        AssignSeatsBody.read(JSON.serialize(noted)),
        'The typed read leaves it'
      );
      Test.startTest();
      AgentAskFirstTestCalls.confirmFor(new AgentAssignElectiveSeats(), plain);
      String plainSaid = said();
      String confirm = AgentAskFirstTestCalls.confirmFor(
        new AgentAssignElectiveSeats(),
        noted
      );
      String notedSaid = said();
      Map<String, Object> yes = noted.clone();
      yes.put(AgentAskFirst.FIELD, confirm);
      List<Object> done = AgentElectivesTestData.send(
        'assign_elective_seats',
        'POST',
        yes
      );
      Test.stopTest();
      Assert.areEqual(plainSaid, notedSaid);
      Assert.areEqual(200, done[0], String.valueOf(done[1]));
      Assert.areEqual(2, AgentElectivesTestData.seats().size());
    }
  }

  // API-1.106: a confirm its preview gave on the body read typed, sent with a body the typed read
  // leaves, is another request's: refused (409), nothing done.
  @IsTest
  static void aConfirmForTheTypedBodyIsRefusedOnAnother() {
    System.runAs(ShoreshTestData.scheduler()) {
      AgentElectivesTestData.camp();
      String confirm = AgentAskFirstTestCalls.confirmFor(
        new AgentAssignElectiveSeats(),
        everyoneInDrama(false)
      );
      Map<String, Object> noted = everyoneInDrama(true);
      noted.put(AgentAskFirst.FIELD, confirm);
      Test.startTest();
      List<Object> refused = AgentElectivesTestData.send(
        'assign_elective_seats',
        'POST',
        noted
      );
      Test.stopTest();
      Assert.areEqual(409, refused[0], String.valueOf(refused[1]));
      Assert.areEqual(0, AgentElectivesTestData.seats().size(), 'Nothing done');
    }
  }

  // API-1.152: a field Shoresh doesn't know is refused in the usual words, the typed read leaving it.
  @IsTest
  static void aFieldShoreshDoesntKnowIsRefusedInTheUsualWords() {
    System.runAs(ShoreshTestData.scheduler()) {
      AgentElectivesTestData.camp();
      Map<String, Object> colour = everyoneInDrama(false);
      colour.put('colour', 'blue');
      Test.startTest();
      List<Object> refused = AgentElectivesTestData.send(
        'assign_elective_seats',
        'POST',
        colour
      );
      Test.stopTest();
      Assert.areEqual(400, refused[0]);
      Assert.isTrue(
        String.valueOf(refused[1])
          .startsWith(
            'Shoresh doesn\'t know the field "colour". The fields are: '
          ),
        String.valueOf(refused[1])
      );
    }
  }
}
