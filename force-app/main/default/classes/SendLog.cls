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
  private static final Integer MOST_SHOWN = 200;
  // A send older than this is cleared when a new one is kept, unless it is its destination's last
  // of that thing (API-6.10).
  private static final Integer DAYS_KEPT = 90;
  // Old sends cleared in one go at most, so a long backlog can't reach Salesforce's limits; the
  // rest go with the next send (API-6.10).
  @TestVisible
  private static Integer mostCleared = 200;
  // Old sends read in one go to find them, newest first so each one's last comes before the rest.
  private static final Integer MOST_READ = 2000;
  // Sends refused before any post (kept as they are), and the posts to make.
  private List<Send__c> sends;
  private List<Delivery> deliveries;

  /** One post to make: where, what (and as which kind of file), and the send it is kept on. */
  public class Delivery {
    public Send__c log;
    public String destination;
    public String body;
    public String contentType;
  }

  /** Posts the deliveries and keeps the sends, just after this go. */
  public static void deliver(List<Send__c> sends, List<Delivery> deliveries) {
    if (!sends.isEmpty() || !deliveries.isEmpty()) {
      System.enqueueJob(new SendLog(sends, deliveries));
    }
  }

  /** The job that posts the deliveries and keeps the sends, for a test to start itself. */
  @TestVisible
  private static SendLog job(List<Send__c> sends, List<Delivery> deliveries) {
    return new SendLog(sends, deliveries);
  }

  private SendLog(List<Send__c> sends, List<Delivery> deliveries) {
    this.sends = sends;
    this.deliveries = deliveries;
  }

  /**
   * Every post first, then the sends kept (no post may follow a save). Shoresh's own record of
   * what it did, like an import's, so kept in system mode: whoever made the send need only see
   * the season (the Flow action found it in user mode).
   */
  public void execute(QueueableContext context) {
    List<Send__c> kept = unsent();
    System.attachFinalizer(new Unfinished(kept));
    for (Delivery each : deliveries) {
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
          (e instanceof ShoreshException
            ? e.getMessage()
            : ScreenErrors.of(e).getMessage());
      }
    }
    Database.insert(kept, AccessLevel.SYSTEM_MODE);
    clearOld(kept);
  }

  /**
   * As new sends are kept: their seasons' sends older than 90 days cleared, except each
   * destination's last of each thing (the one Settings reads, API-6.3), so a nightly Flow's sends
   * don't pile up (API-6.10). At most mostCleared in one go; the rest go with the next send. In
   * system mode, as the sends are kept (Shoresh's own log: nobody is granted delete on it, so
   * no person can remove one). Keeping comes first: a problem clearing is kept for support and
   * never undoes or hides the sends just kept.
   */
  private static void clearOld(List<Send__c> kept) {
    try {
      Set<Id> seasons = new Set<Id>();
      for (Send__c send : kept) {
        seasons.add(send.Season__c);
      }
      seasons.remove(null);
      List<Send__c> cleared = seasons.isEmpty()
        ? new List<Send__c>()
        : oldOf(seasons);
      if (!cleared.isEmpty()) {
        ErrorCodes.keepFailed(
          'Clearing an old send',
          Database.delete(cleared, false, AccessLevel.SYSTEM_MODE)
        );
      }
    } catch (Exception e) {
      ErrorCodes.keep(ErrorCodes.detailOf(e));
    }
  }

  /**
   * The seasons' sends older than 90 days that a later send of the same thing to the same place
   * replaces, at most mostCleared: read newest first, in Settings' own order (failedLast), so the
   * first of each is its last, kept.
   */
  private static List<Send__c> oldOf(Set<Id> seasons) {
    Datetime cutoff = Datetime.now().addDays(-DAYS_KEPT);
    Set<String> later = laterOf(seasons, cutoff);
    List<Send__c> cleared = new List<Send__c>();
    for (Send__c send : [
      SELECT Id, Season__c, System__c, What__c
      FROM Send__c
      WHERE Season__c IN :seasons AND CreatedDate < :cutoff
      WITH SYSTEM_MODE
      ORDER BY CreatedDate DESC, Name DESC
      LIMIT :MOST_READ
    ]) {
      if (!later.add(keyOf(send.Season__c, send.System__c, send.What__c))) {
        cleared.add(send);
        if (cleared.size() == mostCleared) {
          break;
        }
      }
    }
    return cleared;
  }

  /** Each destination and thing with a send since the cutoff: every older one of it can go. */
  private static Set<String> laterOf(Set<Id> seasons, Datetime cutoff) {
    Set<String> later = new Set<String>();
    for (AggregateResult each : [
      SELECT Season__c season, System__c destination, What__c thing
      FROM Send__c
      WHERE Season__c IN :seasons AND CreatedDate >= :cutoff
      WITH SYSTEM_MODE
      GROUP BY Season__c, System__c, What__c
    ]) {
      later.add(
        keyOf(
          (Id) each.get('season'),
          (String) each.get('destination'),
          (String) each.get('thing')
        )
      );
    }
    return later;
  }

  /** A destination's thing sent in a season, as failedLast tells them apart. */
  private static String keyOf(Id seasonId, String destination, String what) {
    return (seasonId + '|' + destination + '|' + what).toLowerCase();
  }

  /**
   * Every send this job keeps, each post a failure until it is answered, so a job Salesforce stops
   * partway (a limit can't be caught) still shows every send on Settings, the finalizer keeping
   * them (API-6.9): one not yet posted says it wasn't sent.
   */
  @TestVisible
  private List<Send__c> unsent() {
    List<Send__c> kept = new List<Send__c>(sends);
    for (Delivery each : deliveries) {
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
  private static void posting(Delivery each) {
    each.log.Problem__c = stopped(
      each,
      'Salesforce stopped the send before it was done, so it may not have arrived.'
    );
  }

  /** "Couldn't send <what> to <where>: <why>." for a send the job didn't finish. */
  private static String stopped(Delivery each, String why) {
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
   * Each is kept on its own, so one that can't be kept doesn't lose the rest, and the season's old
   * sends are cleared as by the job (API-6.10). Its state is the job's as it ended (Salesforce
   * keeps a finalizer's state to the end of its job).
   */
  public with sharing class Unfinished implements Finalizer {
    private List<Send__c> sends;

    public Unfinished(List<Send__c> sends) {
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
      List<Send__c> again = new List<Send__c>();
      for (Send__c send : sends) {
        // The job's save was undone with it: each is kept afresh.
        again.add(send.clone(false));
      }
      Database.insert(again, false, AccessLevel.SYSTEM_MODE);
      clearOld(again);
    }
  }

  /** The sentence of each destination's last send of each thing, where that send failed. */
  public static List<String> failedLast(Id seasonId) {
    List<String> failed = new List<String>();
    Set<String> seen = new Set<String>();
    for (Send__c send : [
      SELECT System__c, What__c, Problem__c
      FROM Send__c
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
