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

  /** Sends kept just now, enough to fill what Settings reads of the season. */
  private static void fill(Id seasonId, Integer count) {
    List<Send__c> recent = new List<Send__c>();
    for (Integer i = 0; i < count; i++) {
      recent.add(sentTo(seasonId, 'website', 'Week 9'));
    }
    Database.insert(recent, AccessLevel.SYSTEM_MODE);
  }

  /** Of these sends, the Ids still kept. */
  private static Set<Id> keptOf(List<Send__c> sends) {
    Set<Id> kept = stillKept();
    kept.retainAll(new Map<Id, Send__c>(sends).keySet());
    return kept;
  }

  /** Error Log records written. */
  private static Integer logs() {
    // A problem kept inside the queued job is an event its stopTest may not have delivered yet.
    Test.getEventBus().deliver();
    return [SELECT COUNT() FROM ErrorLog__c WITH SYSTEM_MODE];
  }

  // API-6.10: as a send is kept, every season's sends older than 90 days past the newest 200 are
  // cleared, except each destination's last of each thing, even when that last one is old; sends
  // from the last 90 days and the Error Log are untouched, and Settings shows the same.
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
    // With Week 3's two below, more than Settings reads: the old ones are past it.
    fill(seasonId, 198);
    fill(otherSeasonId, 200);
    List<Send__c> sends = new List<Send__c>{
      // Week 1 to formstack: sent again now, so both old ones go.
      sentTo(seasonId, 'formstack', 'Week 1'),
      sentTo(seasonId, 'formstack', 'Week 1'),
      // Week 2 to formstack: the old last one stays, the one before goes.
      sentTo(seasonId, 'formstack', 'Week 2'),
      sentTo(seasonId, 'formstack', 'Week 2'),
      // Week 2 to the website: its own last, kept.
      sentTo(seasonId, 'website', 'Week 2'),
      // Week 3: within 90 days, both kept; its last failed, shown on Settings.
      sentTo(seasonId, 'formstack', 'Week 3'),
      sentTo(seasonId, 'formstack', 'Week 3'),
      // Another season's, a finished one: cleared the same way.
      sentTo(otherSeasonId, 'formstack', 'Week 1'),
      sentTo(otherSeasonId, 'formstack', 'Week 1')
    };
    sends[3]
      .Problem__c = 'Couldn\'t send the group schedule for Week 2 to formstack: formstack answered 503 Service Unavailable.';
    String week3Failed = 'Couldn\'t send the group schedule for Week 3 to formstack: formstack answered 503 Service Unavailable.';
    sends[6].Problem__c = week3Failed;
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
    Assert.areEqual(new List<String>{ week3Failed }, shownBefore);

    String jobError = run(
      new List<SendLog.Delivery>{ delivery(sendOf(seasonId, 'Week 1')) }
    );

    Assert.areEqual(
      new Set<Id>{
        sends[3].Id,
        sends[4].Id,
        sends[5].Id,
        sends[6].Id,
        sends[8].Id
      },
      keptOf(sends),
      'The job stopped with: ' + jobError
    );
    // The 398 filling Settings, the 5 above and the new send.
    Assert.areEqual(404, stillKept().size());
    Assert.areEqual(shownBefore, SendLog.failedLast(seasonId));
    Assert.areEqual(
      1,
      [SELECT COUNT() FROM ErrorLog__c WHERE Id = :log.Id WITH SYSTEM_MODE]
    );
    Assert.areEqual(1, logs(), 'Clearing kept a problem');
  }

  // API-6.10: the newest 200 of a season, all Settings reads, are never cleared, so an old failure
  // past them stays hidden: Settings shows what it would with nothing cleared.
  @IsTest
  static void aHiddenOldFailureDoesNotComeBack() {
    IncomingTestData camp = new IncomingTestData();
    Id seasonId = camp.season.Id;
    Test.setMock(HttpCalloutMock.class, new Taking());
    // With the new send, 198 since the cutoff: the next two old ones are the last Settings reads.
    fill(seasonId, 197);
    String week2Failed = 'Couldn\'t send the group schedule for Week 2 to formstack: formstack answered 503 Service Unavailable.';
    String week3Failed = 'Couldn\'t send the group schedule for Week 3 to formstack: formstack answered 503 Service Unavailable.';
    List<Send__c> old = new List<Send__c>{
      // Read by Settings: the last of Week 2, failed, and the one before it, kept.
      sentTo(seasonId, 'formstack', 'Week 2'),
      sentTo(seasonId, 'formstack', 'Week 2'),
      // Past what Settings reads: Week 3's last, failed, hidden and kept.
      sentTo(seasonId, 'formstack', 'Week 3'),
      // Past what Settings reads and replaced: cleared.
      sentTo(seasonId, 'formstack', 'Week 2')
    };
    old[0].Problem__c = week2Failed;
    old[2].Problem__c = week3Failed;
    keepAgo(old, new List<Integer>{ 100, 110, 120, 130 });

    String jobError = run(
      new List<SendLog.Delivery>{ delivery(sendOf(seasonId, 'Week 1')) }
    );

    Assert.areEqual(
      new Set<Id>{ old[0].Id, old[1].Id, old[2].Id },
      keptOf(old),
      'The job stopped with: ' + jobError
    );
    Assert.areEqual(
      new List<String>{ week2Failed },
      SendLog.failedLast(seasonId)
    );
  }

  // API-6.10: at most so many old sends are cleared in one go, so a long backlog can't reach
  // Salesforce's limits; the rest go with the next send.
  @IsTest
  static void aLongBacklogIsClearedAFewAtATime() {
    IncomingTestData camp = new IncomingTestData();
    Id seasonId = camp.season.Id;
    Test.setMock(HttpCalloutMock.class, new Taking());
    fill(seasonId, 200);
    List<Send__c> old = new List<Send__c>();
    for (Integer i = 0; i < 5; i++) {
      old.add(sentTo(seasonId, 'formstack', 'Week 1'));
    }
    keepAgo(old, new List<Integer>{ 100, 101, 102, 103, 104 });
    OldSends.mostCleared = 2;

    String jobError = run(
      new List<SendLog.Delivery>{ delivery(sendOf(seasonId, 'Week 1')) }
    );
    Assert.areEqual(3, keptOf(old).size(), 'The job stopped with: ' + jobError);

    // The next send's clearing takes the next two.
    OldSends.clear();
    Assert.areEqual(1, keptOf(old).size());
  }

  // API-6.9, API-6.10: a send job Salesforce stops keeps its sends in its finalizer and clears
  // nothing there (a limit met clearing would lose them); the next send clears.
  @IsTest
  static void aSendJobThatDiesKeepsItsSendsAndClearsNothing() {
    IncomingTestData camp = new IncomingTestData();
    Id seasonId = camp.season.Id;
    Test.setMock(HttpCalloutMock.class, new Refusing());
    fill(seasonId, 200);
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
    Assert.areEqual(2, keptOf(old).size(), 'The job stopped with: ' + jobError);
    Assert.areEqual(
      new List<String>{
        'Couldn\'t send the group schedule for Week 1 to formstack: formstack answered 503 Service Unavailable.'
      },
      SendLog.failedLast(seasonId)
    );
  }

  /** The camp's Flow asks for Week 1's group schedule to formstack (not published: refused). */
  private static List<OutgoingResult> flowSends() {
    OutgoingGroupSchedule.Request request = new OutgoingGroupSchedule.Request();
    request.to_system = 'formstack';
    request.season = 'Summer 2026';
    request.week = 'Week 1';
    return OutgoingGroupSchedule.send(
      new List<OutgoingGroupSchedule.Request>{ request }
    );
  }

  /** The user a camp's Flow sends as (docs/try-camp-setup.md), shown the season at this level. */
  private static User flowSender(Id seasonId, String level) {
    User sender = ShoreshTestData.userWith('Read_Group_Schedules');
    System.runAs(new User(Id = UserInfo.getUserId())) {
      Database.insert(
        new Season__Share(
          ParentId = seasonId,
          UserOrGroupId = sender.Id,
          AccessLevel = level
        ),
        AccessLevel.SYSTEM_MODE
      );
    }
    return sender;
  }

  // API-6.10: a camp's Flow, through its real send job, clears old sends in the season it may
  // edit; a season shared with it read only isn't its to clear (left, no Error Log), and one it
  // can't see is untouched.
  @IsTest
  static void aFlowSenderClearsOnlyWhereItMayEdit() {
    IncomingTestData camp = new IncomingTestData();
    Id sentId = camp.season.Id;
    User sender = flowSender(sentId, 'Edit');
    List<Send__c> old = new List<Send__c>();
    System.runAs(new User(Id = UserInfo.getUserId())) {
      Id readId = ShoreshTestData.season(camp.ids.get('Camp'), 'Summer 2027')
        .Id;
      Id hiddenId = ShoreshTestData.season(camp.ids.get('Camp'), 'Summer 2028')
        .Id;
      Database.insert(
        new Season__Share(
          ParentId = readId,
          UserOrGroupId = sender.Id,
          AccessLevel = 'Read'
        ),
        AccessLevel.SYSTEM_MODE
      );
      for (Id seasonId : new List<Id>{ sentId, readId, hiddenId }) {
        fill(seasonId, 200);
        old.add(sentTo(seasonId, 'formstack', 'Week 1'));
        old.add(sentTo(seasonId, 'formstack', 'Week 1'));
      }
      // In the other two seasons the newer is Week 1's last there, kept.
      keepAgo(old, new List<Integer>{ 100, 120, 100, 120, 100, 120 });
      Database.insert(
        new List<Send__c>{
          sentTo(readId, 'formstack', 'Week 1'),
          sentTo(hiddenId, 'formstack', 'Week 1')
        },
        AccessLevel.SYSTEM_MODE
      );
    }
    List<OutgoingResult> sent;
    System.runAs(sender) {
      Test.startTest();
      sent = flowSends();
      Test.stopTest();
    }
    // The season sent for: the Flow's new send replaces both. The others: all left.
    Assert.areEqual(
      new Set<Id>{ old[2].Id, old[3].Id, old[4].Id, old[5].Id },
      keptOf(old),
      sent[0].message
    );
    Assert.areEqual(0, logs());
  }

  // API-6.10: a season shared read only, with more old sends than one go clears and sorting first,
  // doesn't take up the go: the season the sender may edit is cleared.
  @IsTest
  static void aReadOnlySeasonDoesNotHoldUpTheRest() {
    IncomingTestData camp = new IncomingTestData();
    // Shared read only, made first so its sends come first.
    Id readId = camp.season.Id;
    User sender = flowSender(readId, 'Read');
    List<Send__c> old = new List<Send__c>();
    System.runAs(new User(Id = UserInfo.getUserId())) {
      Id editId = ShoreshTestData.season(camp.ids.get('Camp'), 'Summer 2027')
        .Id;
      Database.insert(
        new Season__Share(
          ParentId = editId,
          UserOrGroupId = sender.Id,
          AccessLevel = 'Edit'
        ),
        AccessLevel.SYSTEM_MODE
      );
      List<Send__c> latest = new List<Send__c>();
      for (Id seasonId : new List<Id>{ readId, editId }) {
        fill(seasonId, 200);
        latest.add(sentTo(seasonId, 'formstack', 'Week 1'));
      }
      Database.insert(latest, AccessLevel.SYSTEM_MODE);
      // Three replaced in the read-only season (more than one go of two), two in the other.
      for (Integer i = 0; i < 3; i++) {
        old.add(sentTo(readId, 'formstack', 'Week 1'));
      }
      old.add(sentTo(editId, 'formstack', 'Week 1'));
      old.add(sentTo(editId, 'formstack', 'Week 1'));
      keepAgo(old, new List<Integer>{ 100, 110, 120, 100, 110 });
    }
    OldSends.mostCleared = 2;
    System.runAs(sender) {
      Test.startTest();
      OldSends.clear();
      Test.stopTest();
    }
    Assert.areEqual(
      new Set<Id>{ old[0].Id, old[1].Id, old[2].Id },
      keptOf(old)
    );
    Assert.areEqual(0, logs());
  }

  // API-6.10: two sends from one Flow clear the same old sends; the one cleared first by the
  // other job is no problem, so nothing is kept in the Error Log.
  @IsTest
  static void anOldSendAnotherJobClearedFirstIsNoProblem() {
    IncomingTestData camp = new IncomingTestData();
    List<Send__c> old = new List<Send__c>{
      sentTo(camp.season.Id, 'formstack', 'Week 1'),
      sentTo(camp.season.Id, 'formstack', 'Week 1')
    };
    keepAgo(old, new List<Integer>{ 100, 120 });
    // The other job's clearing.
    Database.delete(old, AccessLevel.SYSTEM_MODE);
    Test.startTest();
    List<Database.DeleteResult> again = Database.delete(
      old,
      false,
      AccessLevel.SYSTEM_MODE
    );
    OldSends.keepProblems(again);
    Test.stopTest();
    Assert.areEqual(
      StatusCode.ENTITY_IS_DELETED,
      again[0].getErrors()[0].getStatusCode()
    );
    Assert.areEqual(0, logs());
  }

  // API-6.10: an old send Salesforce refuses to clear is kept for support in one Error Log record
  // a go, however many are refused; one already cleared, or in a season shared read only, is no
  // problem. (A lock can't be staged in a test: Salesforce's own answers, made by hand.)
  @IsTest
  static void refusedClearsAreLoggedOnce() {
    List<Database.DeleteResult> results = new List<Database.DeleteResult>();
    for (
      String status : new List<String>{
        'UNABLE_TO_LOCK_ROW',
        'UNABLE_TO_LOCK_ROW',
        'ENTITY_IS_DELETED',
        'INSUFFICIENT_ACCESS_OR_READONLY'
      }
    ) {
      results.add(
        (Database.DeleteResult) JSON.deserialize(
          '{"success":false,"errors":[{"message":"No.","statusCode":"' +
            status +
            '"}]}',
          Database.DeleteResult.class
        )
      );
    }
    Test.startTest();
    OldSends.keepProblems(results);
    Test.stopTest();
    Assert.areEqual(1, logs());
  }
}
