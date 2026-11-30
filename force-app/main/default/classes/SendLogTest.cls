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

  /** A destination that takes every post. */
  private class Taking implements HttpCalloutMock {
    public HttpResponse respond(HttpRequest request) {
      HttpResponse response = new HttpResponse();
      response.setStatusCode(200);
      response.setStatus('OK');
      return response;
    }
  }

  /**
   * A post during which Salesforce stops the job with a limit nothing can catch (the heap here,
   * as a big camp's send might), before any answer comes back.
   */
  private class OverTheLimit implements HttpCalloutMock {
    public HttpResponse respond(HttpRequest request) {
      String chunk = 'x'.repeat(5000000);
      List<String> held = new List<String>();
      for (Integer i = 0; i < 6; i++) {
        held.add(chunk + i);
      }
      HttpResponse response = new HttpResponse();
      response.setStatusCode(200);
      response.setBody(String.valueOf(held.size()));
      return response;
    }
  }

  private static Send__c sendOf(Id seasonId, String week) {
    return new Send__c(
      Season__c = seasonId,
      System__c = 'formstack',
      What__c = 'the group schedule for ' + week
    );
  }

  /** Starts the send job and lets it run; what it stopped with, if it stopped. */
  private static String run(List<SendLog.Delivery> deliveries) {
    String jobError = 'none';
    Test.startTest();
    System.enqueueJob(SendLog.job(new List<Send__c>(), deliveries));
    try {
      Test.stopTest();
    } catch (Exception e) {
      jobError = e.getMessage();
    }
    return jobError;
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
    String jobError = run(new List<SendLog.Delivery>{ failing, unkeepable });
    Assert.areEqual(
      new List<String>{
        'Couldn\'t send the group schedule for Week 1 to formstack: formstack answered 503 Service Unavailable.'
      },
      SendLog.failedLast(camp.season.Id),
      'The job stopped with: ' + jobError
    );
  }

  // API-6.9: a post that was answered keeps its answer when the job dies after it: one that went
  // through has no problem, so nothing shows on Settings.
  @IsTest
  static void aPostThatWentThroughKeepsNoProblemWhenTheJobDiesAfterIt() {
    IncomingTestData camp = new IncomingTestData();
    Test.setMock(HttpCalloutMock.class, new Taking());
    String jobError = run(
      new List<SendLog.Delivery>{
        delivery(sendOf(camp.season.Id, 'Week 1')),
        // No season: it can't be kept, so the job's own save fails.
        delivery(sendOf(null, 'Week 2'))
      }
    );
    List<Send__c> kept = [
      SELECT What__c, Problem__c
      FROM Send__c
      WHERE Season__c = :camp.season.Id
      WITH SYSTEM_MODE
    ];
    Assert.areEqual(1, kept.size(), 'The job stopped with: ' + jobError);
    Assert.isNull(kept[0].Problem__c, kept[0].What__c);
    Assert.areEqual(new List<String>(), SendLog.failedLast(camp.season.Id));
  }

  // API-6.9: a job stopped by a limit during a post: that post may not have arrived, and the
  // ones after it were never sent; both say so on Settings.
  @IsTest
  static void aJobStoppedDuringAPostSaysWhatMayNotHaveArrivedAndWhatWasntSent() {
    IncomingTestData camp = new IncomingTestData();
    Test.setMock(HttpCalloutMock.class, new OverTheLimit());
    String jobError = run(
      new List<SendLog.Delivery>{
        delivery(sendOf(camp.season.Id, 'Week 1')),
        delivery(sendOf(camp.season.Id, 'Week 2'))
      }
    );
    Assert.areEqual(
      new Set<String>{
        'Couldn\'t send the group schedule for Week 1 to formstack: Salesforce stopped the send before it was done, so it may not have arrived.',
        'Couldn\'t send the group schedule for Week 2 to formstack: Salesforce stopped before sending it, so it wasn\'t sent.'
      },
      new Set<String>(SendLog.failedLast(camp.season.Id)),
      'The job stopped with: ' + jobError
    );
  }
}
