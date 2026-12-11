/**
 * A camp's Flow sending as a user shown the season Read Only, as docs/try-camp-setup.md ("Send
 * schedules out with your own Flow", step 2) sets it up: its sends are kept for Settings, and none is kept in a
 * season it can't see (docs/protocol/api/outside-systems.md API-6.3, API-6.9). Camp Willow's
 * Summer 2026 (synthetic).
 */
@IsTest
private class OutgoingReadOnlySenderTest {
  /** A destination that refuses every post. */
  private class Refusing implements HttpCalloutMock {
    public HttpResponse respond(HttpRequest request) {
      HttpResponse response = new HttpResponse();
      response.setStatusCode(503);
      response.setStatus('Service Unavailable');
      return response;
    }
  }

  /** Whether this user may edit this record (Salesforce's own answer). */
  private static Boolean mayEdit(Id userId, Id recordId) {
    return [
      SELECT RecordId, HasEditAccess
      FROM UserRecordAccess
      WHERE UserId = :userId AND RecordId = :recordId
      WITH SYSTEM_MODE
    ]
    .HasEditAccess;
  }

  /** A post of Week 1's group schedule to formstack, kept on a send in this season. */
  private static SendLog.Post delivery(Id seasonId) {
    SendLog.Post delivery = new SendLog.Post();
    delivery.log = new Delivery__c(
      Season__c = seasonId,
      System__c = 'formstack',
      What__c = 'the group schedule for Week 1'
    );
    delivery.destination = 'formstack';
    delivery.body = '[]';
    delivery.contentType = 'application/json';
    return delivery;
  }

  // API-6.3: a camp's Flow sending as a user shown the season read only still has its send kept
  // and shown on Settings, through the real Flow action and its job.
  @IsTest
  static void aFlowSendersSendIsKeptWithTheSeasonSharedReadOnly() {
    IncomingTestData camp = new IncomingTestData();
    User sender = camp.sender('Read_Group_Schedules');
    Assert.isFalse(mayEdit(sender.Id, camp.season.Id));
    OutgoingGroupSchedule.Request request = new OutgoingGroupSchedule.Request();
    request.to_system = 'formstack';
    request.season = 'Summer 2026';
    request.week = 'Week 1';
    List<OutgoingResult> sent;
    System.runAs(sender) {
      Test.startTest();
      sent = OutgoingGroupSchedule.send(
        new List<OutgoingGroupSchedule.Request>{ request }
      );
      Test.stopTest();
    }
    // Week 1 isn't published, so the send is refused now and kept as it is.
    Assert.isFalse(sent[0].sent, sent[0].message);
    Assert.areEqual(
      new List<String>{ sent[0].message },
      SendLog.failedLast(camp.season.Id),
      'Error Log: ' +
      [SELECT Detail__c FROM ErrorLog__c WITH SYSTEM_MODE LIMIT 1]
    );
  }

  // API-6.3, API-6.9: a send job that dies still keeps a read-only sender's sends (its finalizer,
  // each on its own), and never keeps one in a season the sender can't see.
  @IsTest
  static void aSendJobKeepsNoSendInASeasonTheSenderCantSee() {
    IncomingTestData camp = new IncomingTestData();
    User sender = camp.sender('Read_Group_Schedules');
    Id hiddenId = TestData.season(camp.ids.get('Camp'), 'Summer 2027').Id;
    Test.setMock(HttpCalloutMock.class, new Refusing());
    List<SendLog.Post> deliveries = new List<SendLog.Post>{
      delivery(camp.season.Id),
      delivery(hiddenId)
    };
    String jobError = 'none';
    System.runAs(sender) {
      Test.startTest();
      System.enqueueJob(SendLog.job(new List<Delivery__c>(), deliveries));
      try {
        Test.stopTest();
      } catch (Exception e) {
        jobError = e.getMessage();
      }
    }
    // The send in the hidden season can't be kept, so the job's own save fails and it dies.
    Assert.areNotEqual('none', jobError);
    Assert.areEqual(
      new List<String>{
        'Couldn\'t send the group schedule for Week 1 to formstack: formstack answered 503 Service Unavailable.'
      },
      SendLog.failedLast(camp.season.Id),
      'The job stopped with: ' + jobError
    );
    Assert.areEqual(
      0,
      [
        SELECT COUNT()
        FROM Delivery__c
        WHERE Season__c = :hiddenId
        WITH SYSTEM_MODE
      ]
    );
  }
}
