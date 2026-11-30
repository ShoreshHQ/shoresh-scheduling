/**
 * The send log's own job (SendLog, docs/protocol/api/outside-systems.md API-6.3, API-6.9): what
 * Settings shows when Salesforce stops a send job with an error nothing in it can catch.
 */
@IsTest
private class SendLogTest {
  /** A destination that refuses every post. */
  private class Refusing implements HttpCalloutMock {
    public HttpResponse respond(HttpRequest request) {
      HttpResponse response = new HttpResponse();
      response.setStatusCode(503);
      response.setStatus('Service Unavailable');
      return response;
    }
  }

  private static SendLog.Delivery delivery(Send__c log) {
    SendLog.Delivery delivery = new SendLog.Delivery();
    delivery.log = log;
    delivery.destination = 'formstack';
    delivery.body = '[]';
    delivery.contentType = 'application/json';
    return delivery;
  }

  // API-6.3, API-6.9: a send job Salesforce stops with an error nothing in it can catch (here,
  // keeping the sends itself fails) still shows the failed send on Settings: its finalizer keeps
  // each send it can, on its own.
  @IsTest
  static void aSendJobThatDiesStillShowsItsFailureOnSettings() {
    IncomingTestData camp = new IncomingTestData();
    Test.setMock(HttpCalloutMock.class, new Refusing());
    SendLog.Delivery failing = delivery(
      new Send__c(
        Season__c = camp.season.Id,
        System__c = 'formstack',
        What__c = 'the group schedule for Week 1'
      )
    );
    // A send with no season can't be kept, so the job's own save fails and the job dies.
    SendLog.Delivery unkeepable = delivery(
      new Send__c(
        System__c = 'formstack',
        What__c = 'the group schedule for Week 2'
      )
    );
    String jobError = 'none';
    Test.startTest();
    System.enqueueJob(
      SendLog.job(
        new List<Send__c>(),
        new List<SendLog.Delivery>{ failing, unkeepable }
      )
    );
    try {
      Test.stopTest();
    } catch (Exception e) {
      jobError = e.getMessage();
    }
    Assert.areEqual(
      new List<String>{
        'Couldn\'t send the group schedule for Week 1 to formstack: formstack answered 503 Service Unavailable.'
      },
      SendLog.failedLast(camp.season.Id),
      'The job stopped with: ' + jobError
    );
  }
}
