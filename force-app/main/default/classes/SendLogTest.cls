/**
 * The send log's own job (SendLog, docs/protocol/api/outside-systems.md API-6.3, API-6.9,
 * API-6.10): what Settings shows when Salesforce stops a send job with an error nothing in it can
 * catch, and the old sends cleared as a new one is kept.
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
  // ones after it were never sent; both say so on Settings. A limit can't be made to stop a queued
  // job in a test without failing the test itself (System.LimitException isn't catchable even by
  // the test, seen in the org 2026-11-29), so the job's own steps are run as far as the first post
  // and its finalizer keeps the sends as the job left them.
  @IsTest
  static void aJobStoppedDuringAPostSaysWhatMayNotHaveArrivedAndWhatWasntSent() {
    IncomingTestData camp = new IncomingTestData();
    List<SendLog.Delivery> deliveries = new List<SendLog.Delivery>{
      delivery(sendOf(camp.season.Id, 'Week 1')),
      delivery(sendOf(camp.season.Id, 'Week 2'))
    };
    List<Send__c> kept = SendLog.job(new List<Send__c>(), deliveries).unsent();
    // The job stops while the first post is under way.
    SendLog.posting(deliveries[0]);
    Test.startTest();
    new SendLog.Unfinished(kept).keep();
    Test.stopTest();
    Assert.areEqual(
      new Set<String>{
        'Couldn\'t send the group schedule for Week 1 to formstack: Salesforce stopped the send before it was done, so it may not have arrived.',
        'Couldn\'t send the group schedule for Week 2 to formstack: Salesforce stopped before sending it, so it wasn\'t sent.'
      },
      new Set<String>(SendLog.failedLast(camp.season.Id))
    );
  }

  /** A send of a week's group schedule to a destination. */
  private static Send__c sentTo(Id seasonId, String destination, String week) {
    return new Send__c(
      Season__c = seasonId,
      System__c = destination,
      What__c = 'the group schedule for ' + week
    );
  }

  /** Keeps the sends, each made the given number of days ago. */
  private static void keepAgo(List<Send__c> sends, List<Integer> daysAgo) {
    Database.insert(sends, AccessLevel.SYSTEM_MODE);
    for (Integer i = 0; i < sends.size(); i++) {
      Test.setCreatedDate(sends[i].Id, Datetime.now().addDays(-daysAgo[i]));
    }
  }

  /** The Ids of the sends still kept, of every season. */
  private static Set<Id> stillKept() {
    return new Map<Id, Send__c>([SELECT Id FROM Send__c WITH SYSTEM_MODE])
      .keySet();
  }

  // API-6.10: as a send is kept, its season's sends older than 90 days are cleared, except each
  // destination's last of each thing, even when that last one is old; sends from the last 90 days,
  // another season's sends and the Error Log are untouched, and Settings shows the same.
  @IsTest
  static void oldSendsAreClearedButTheLastOfEachIsKept() {
    IncomingTestData camp = new IncomingTestData();
    Id seasonId = camp.season.Id;
    Id otherSeasonId = ShoreshTestData.season(
        camp.ids.get('Camp'),
        'Summer 2027'
      )
      .Id;
    Test.setMock(HttpCalloutMock.class, new Taking());
    String week2Failed = 'Couldn\'t send the group schedule for Week 2 to formstack: formstack answered 503 Service Unavailable.';
    List<Send__c> sends = new List<Send__c>{
      // Week 1 to formstack: sent again now, so both old ones go.
      sentTo(seasonId, 'formstack', 'Week 1'),
      sentTo(seasonId, 'formstack', 'Week 1'),
      // Week 2 to formstack: the old last one stays (Settings shows it), the one before goes.
      sentTo(seasonId, 'formstack', 'Week 2'),
      sentTo(seasonId, 'formstack', 'Week 2'),
      // Week 2 to the website: its own last, kept.
      sentTo(seasonId, 'website', 'Week 2'),
      // Week 3: within 90 days, both kept.
      sentTo(seasonId, 'formstack', 'Week 3'),
      sentTo(seasonId, 'formstack', 'Week 3'),
      // Another season's: not this send's season, kept.
      sentTo(otherSeasonId, 'formstack', 'Week 1'),
      sentTo(otherSeasonId, 'formstack', 'Week 1')
    };
    sends[3].Problem__c = week2Failed;
    keepAgo(
      sends,
      new List<Integer>{ 120, 100, 150, 100, 200, 89, 10, 200, 150 }
    );
    ErrorLog__c log = new ErrorLog__c(
      Name = 'CAMP1',
      Detail__c = 'Earlier: Archery',
      Person__c = UserInfo.getUserId()
    );
    Database.insert(log, AccessLevel.SYSTEM_MODE);
    Test.setCreatedDate(log.Id, Datetime.now().addDays(-400));
    List<String> shownBefore = SendLog.failedLast(seasonId);

    String jobError = run(
      new List<SendLog.Delivery>{ delivery(sendOf(seasonId, 'Week 1')) }
    );

    Set<Id> kept = stillKept();
    Set<Id> expected = new Set<Id>{
      sends[3].Id,
      sends[4].Id,
      sends[5].Id,
      sends[6].Id,
      sends[7].Id,
      sends[8].Id
    };
    Assert.isTrue(
      kept.containsAll(expected),
      'Lost one that stays; the job stopped with: ' + jobError
    );
    for (Integer i : new List<Integer>{ 0, 1, 2 }) {
      Assert.isFalse(kept.contains(sends[i].Id), 'Still kept: send ' + i);
    }
    // The 9 above less 3 cleared, and the new send.
    Assert.areEqual(7, kept.size(), 'The job stopped with: ' + jobError);
    Assert.areEqual(new List<String>{ week2Failed }, shownBefore);
    Assert.areEqual(shownBefore, SendLog.failedLast(seasonId));
    Assert.areEqual(
      1,
      [SELECT COUNT() FROM ErrorLog__c WHERE Id = :log.Id WITH SYSTEM_MODE]
    );
  }

  // API-6.10: at most so many old sends are cleared in one go, so a long backlog can't reach
  // Salesforce's limits; the rest go with the next send.
  @IsTest
  static void aLongBacklogIsClearedAFewAtATime() {
    IncomingTestData camp = new IncomingTestData();
    Id seasonId = camp.season.Id;
    Test.setMock(HttpCalloutMock.class, new Taking());
    List<Send__c> old = new List<Send__c>();
    for (Integer i = 0; i < 5; i++) {
      old.add(sentTo(seasonId, 'formstack', 'Week 1'));
    }
    keepAgo(old, new List<Integer>{ 100, 101, 102, 103, 104 });
    SendLog.mostCleared = 2;

    String jobError = run(
      new List<SendLog.Delivery>{ delivery(sendOf(seasonId, 'Week 1')) }
    );
    // The five less two, and the new send.
    Assert.areEqual(4, stillKept().size(), 'The job stopped with: ' + jobError);

    // The next send clears the next two (here kept as the finalizer keeps one).
    new SendLog.Unfinished(new List<Send__c>{ sendOf(seasonId, 'Week 1') })
      .keep();
    Assert.areEqual(3, stillKept().size());
  }

  // API-6.9, API-6.10: a send job Salesforce stops still clears its season's old sends as its
  // finalizer keeps the sends, and the failure still shows on Settings.
  @IsTest
  static void aSendJobThatDiesStillClearsOldSends() {
    IncomingTestData camp = new IncomingTestData();
    Id seasonId = camp.season.Id;
    Test.setMock(HttpCalloutMock.class, new Refusing());
    List<Send__c> old = new List<Send__c>{
      sentTo(seasonId, 'formstack', 'Week 1'),
      sentTo(seasonId, 'formstack', 'Week 1')
    };
    keepAgo(old, new List<Integer>{ 100, 120 });
    String jobError = run(
      new List<SendLog.Delivery>{
        delivery(sendOf(seasonId, 'Week 1')),
        // No season: it can't be kept, so the job's own save fails and the job dies.
        delivery(sendOf(null, 'Week 2'))
      }
    );
    Set<Id> kept = stillKept();
    Assert.isFalse(
      kept.contains(old[0].Id),
      'The job stopped with: ' + jobError
    );
    Assert.isFalse(kept.contains(old[1].Id));
    Assert.areEqual(1, kept.size());
    Assert.areEqual(
      new List<String>{
        'Couldn\'t send the group schedule for Week 1 to formstack: formstack answered 503 Service Unavailable.'
      },
      SendLog.failedLast(seasonId)
    );
  }
}
