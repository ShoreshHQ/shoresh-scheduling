/**
 * Each send to a camp's saved destination: posted, then kept, so a failed one shows on Settings
 * (API-6.3): the last send of each thing to each destination, when it failed, in its own sentence.
 *
 * Posting happens just after the Flow action, not in the same go: Salesforce allows no post to
 * another system after a save, or a job started, in the same go, so a camp's Flow that sends two
 * things in a row would fail on the second. The records were already read, as the user, by the
 * Flow action (OutgoingDoors); this only posts them and keeps what happened.
 */
public with sharing class SendLog implements Queueable, Database.AllowsCallouts {
  // Each season's newest sends, which Settings reads (failedLast); OldSends never clears them.
  public static final Integer MOST_SHOWN = 200;
  // Sends refused before any post (kept as they are), and the posts to make.
  private List<Delivery__c> sends;
  private List<Post> deliveries;

  /** One post to make: where, what (and as which kind of file), and the send it is kept on. */
  public class Post {
    public Delivery__c log;
    public String destination;
    public String body;
    public String contentType;
  }

  /** Posts the deliveries and keeps the sends, just after this go. */
  public static void deliver(List<Delivery__c> sends, List<Post> deliveries) {
    // A change tried before asking is taken back (API-1.181): nothing it would send goes out.
    if (AgentAskFirst.trying) {
      return;
    }
    if (!sends.isEmpty() || !deliveries.isEmpty()) {
      System.enqueueJob(new SendLog(sends, deliveries));
    }
  }

  /** The job that posts the deliveries and keeps the sends, for a test to start itself. */
  @TestVisible
  private static SendLog job(List<Delivery__c> sends, List<Post> deliveries) {
    return new SendLog(sends, deliveries);
  }

  private SendLog(List<Delivery__c> sends, List<Post> deliveries) {
    this.sends = sends;
    this.deliveries = deliveries;
  }

  /**
   * Every post first, then the sends kept (no post may follow a save). Shoresh's own record of
   * what it did, like an import's, so kept in system mode: whoever made the send need only see
   * the season (the Flow action found it in user mode). This class's sharing still holds, and a
   * send's season link is Read Only (Delivery__c.Season__c), so a connection shown the season Read
   * Only keeps its sends, and none is kept where the sender can't see the season (API-6.3).
   */
  public void execute(QueueableContext context) {
    List<Delivery__c> kept = unsent();
    System.attachFinalizer(new Unfinished(kept));
    for (Post each : deliveries) {
      posting(each);
      try {
        OutgoingDoors.post(each.destination, each.body, each.contentType);
        each.log.Problem__c = null;
      } catch (Exception e) {
        each.log.Problem__c =
          'Couldn\'t send ' +
          each.log.What__c +
          ' to ' +
          each.destination +
          ': ' +
          (e instanceof SchedulingException
            ? e.getMessage()
            : ScreenErrors.of(e).getMessage());
      }
    }
    Database.insert(kept, AccessLevel.SYSTEM_MODE);
    OldSends.clear();
  }

  /**
   * Every send this job keeps, each post a failure until it is answered, so a job Salesforce stops
   * partway (a limit can't be caught) still shows every send on Settings, the finalizer keeping
   * them (API-6.9): one not yet posted says it wasn't sent.
   */
  @TestVisible
  private List<Delivery__c> unsent() {
    List<Delivery__c> kept = new List<Delivery__c>(sends);
    for (Post each : deliveries) {
      each.log.Problem__c = stopped(
        each,
        'Salesforce stopped before sending it, so it wasn\'t sent.'
      );
      kept.add(each.log);
    }
    return kept;
  }

  /** The post under way: until it is answered, it may not have arrived (API-6.9). */
  @TestVisible
  private static void posting(Post each) {
    each.log.Problem__c = stopped(
      each,
      'Salesforce stopped the send before it was done, so it may not have arrived.'
    );
  }

  /** "Couldn't send <what> to <where>: <why>." for a send the job didn't finish. */
  private static String stopped(Post each, String why) {
    return 'Couldn\'t send ' +
      each.log.What__c +
      ' to ' +
      each.destination +
      ': ' +
      why;
  }

  /**
   * After a send job Salesforce stopped with an error nothing could catch (a limit, or keeping the
   * sends itself failing): the sends kept as far as the job got, each still unanswered post saying
   * it may not have arrived, so the failure shows on Settings, never hidden (API-6.3, API-6.9).
   * Each is kept on its own, so one that can't be kept doesn't lose the rest. Old sends are not
   * cleared here (API-6.10): a limit met clearing would lose these too; the next send clears them.
   * Its state is the job's as it ended (Salesforce keeps a finalizer's state to the end of its
   * job).
   */
  public with sharing class Unfinished implements Finalizer {
    private List<Delivery__c> sends;

    public Unfinished(List<Delivery__c> sends) {
      this.sends = sends;
    }

    public void execute(FinalizerContext context) {
      if (context.getResult() == ParentJobResult.UNHANDLED_EXCEPTION) {
        keep();
      }
    }

    /** The sends as the job left them, each kept on its own. */
    @TestVisible
    private void keep() {
      List<Delivery__c> again = new List<Delivery__c>();
      for (Delivery__c send : sends) {
        // The job's save was undone with it: each is kept afresh.
        again.add(send.clone(false));
      }
      Database.insert(again, false, AccessLevel.SYSTEM_MODE);
    }
  }

  /** The sentence of each destination's last send of each thing, where that send failed. */
  public static List<String> failedLast(Id seasonId) {
    List<String> failed = new List<String>();
    Set<String> seen = new Set<String>();
    for (Delivery__c send : [
      SELECT System__c, What__c, Problem__c
      FROM Delivery__c
      WHERE Season__c = :seasonId
      WITH USER_MODE
      ORDER BY CreatedDate DESC, Name DESC
      LIMIT :MOST_SHOWN
    ]) {
      String key = (send.System__c + '|' + send.What__c).toLowerCase();
      if (seen.add(key) && String.isNotBlank(send.Problem__c)) {
        failed.add(send.Problem__c);
      }
    }
    return failed;
  }
}
