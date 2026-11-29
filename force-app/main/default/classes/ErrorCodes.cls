/**
 * CORE-6.15: when something goes wrong that Shoresh can't explain in its own words, the person
 * is shown a short support code ("For support: K7Q-4MZ.") to read out or copy, and the same code
 * is kept with the detail as an Error Log record in the camp's own org, where an admin, or Shoresh
 * support logged in as one, finds it by the code. No outside service: the detail never leaves the
 * org.
 *
 * The detail goes out on an event published immediately (ErrorLogEvent__e), so it is kept even
 * though the request that went wrong is undone; the event's trigger writes the record.
 */
public with sharing class ErrorCodes {
  // Letters and digits that can't be heard or read as another (no 0/O, 1/I/L, 2/Z, 5/S, 8/B).
  private static final String LETTERS = 'ACDEFGHJKMNPQRTUVWXY34679';
  private static final Pattern SHAPE = Pattern.compile(
    '[' + LETTERS + ']{3}-[' + LETTERS + ']{3}'
  );
  private static final Integer MOST = 32768;
  // Characters a person never reads in a detail someone sent: control characters (all but the
  // line break a stack needs; a tab becomes a space) and the invisible marks that can hide or
  // reorder text (zero-width and direction marks).
  private static final Pattern UNSEEN = Pattern.compile(
    '[\\x00-\\x09\\x0B-\\x1F\\x7F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2069\\uFEFF]'
  );
  // One code per request: a save that fails on many rows names one problem, not many.
  @TestVisible
  private static String thisRequest;
  // A request whose problem couldn't be kept says the rest of its problems without a code too.
  private static Boolean notKeptThisRequest = false;
  // The most logs one person's problems keep in an hour (API-1.166, CORE-6.15): a loop of made-up
  // codes can't fill the camp's storage or use up its hourly event allowance.
  @TestVisible
  private static final Integer MOST_AN_HOUR = 50;
  // This person's logs in the last hour, read once a request, and those sent since in it (a
  // request is one person's; a test may act as several in turn).
  private static Id countedFor;
  private static Integer keptLastHour;
  private static Integer sentThisRequest = 0;

  /**
   * The words with the support code after them; the detail is kept under the code. The first
   * problem in a request is the one kept; later ones in the same request share its code. When it
   * couldn't be kept, the words alone: a code is shown only when it was sent to be kept.
   */
  public static String said(String words, String detail) {
    String code = keep(detail);
    return code == null ? words : words + ' For support: ' + code + '.';
  }

  /**
   * The detail kept under this request's code, with nothing to say (a problem the person is told
   * about another way). Returns the code, or null when it couldn't be kept (the detail is then
   * only in the debug log).
   */
  public static String keep(String detail) {
    if (thisRequest == null && !notKeptThisRequest) {
      String code = newCode();
      if (kept(code, detail)) {
        thisRequest = code;
      } else {
        notKeptThisRequest = true;
      }
    } else {
      System.debug(
        LoggingLevel.ERROR,
        'Shoresh ' + (thisRequest ?? '(not kept)') + ': ' + detail
      );
    }
    return thisRequest;
  }

  /** Each delete that failed, kept for support with why (nothing is said to the person). */
  public static void keepFailed(
    String what,
    List<Database.DeleteResult> results
  ) {
    for (Database.DeleteResult result : results) {
      if (!result.isSuccess()) {
        keep(what + ': ' + result.getErrors()[0].getMessage());
      }
    }
  }

  /** What went wrong, for support: the kind, the message and where. */
  public static String detailOf(Exception e) {
    return e.getTypeName() +
      ': ' +
      e.getMessage() +
      '\n' +
      e.getStackTraceString();
  }

  /**
   * A problem a screen met on its own (Salesforce's limits, a dropped connection, a script
   * error): the screen made the code it shows, and keeps it here with what it knows. Whether it
   * was sent to be kept (the screen says in the console when not).
   */
  @AuraEnabled
  public static Boolean keepFromScreen(String code, String detail) {
    return keepSent(code, 'From the screen: ', detail);
  }

  /**
   * A problem the AI connector met on its own (its own working out, a script error): the
   * connector made the code and keeps it here, through /v1/keep_support_code, exactly as a screen
   * keeps its own (API-1.166). Whether it was kept: false for a code of the wrong shape, or when
   * it couldn't go out, so the connector never gives a code that leads nowhere.
   */
  public static Boolean keepFromConnector(String code, String detail) {
    return keepSent(code, 'From the AI connector: ', detail);
  }

  /** Whether a code is one Shoresh makes: two threes of the clear letters, "K7Q-4MX". */
  public static Boolean isCode(String code) {
    return !String.isBlank(code) && SHAPE.matcher(code).matches();
  }

  /**
   * A code someone sent, kept with what they know: only a code of the right shape, and, by the
   * event's trigger (write), never one already kept.
   */
  private static Boolean keepSent(String code, String sentBy, String detail) {
    if (!isCode(code)) {
      return false;
    }
    return kept(code, sentBy + (detail ?? ''));
  }

  /**
   * A detail as a person reads it: a tab is a space, a Windows line break a line break, and
   * nothing unseen is kept (API-1.166), whether Shoresh made it or someone sent it. It is data,
   * never instructions, to whoever reads it back (read_support_code).
   */
  @TestVisible
  private static String seen(String detail) {
    if (detail == null) {
      return '';
    }
    return UNSEEN.matcher(detail.replace('\t', ' ').replace('\r\n', '\n'))
      .replaceAll('');
  }

  /**
   * The event's trigger: one Error Log record per code. A code already kept is not kept again,
   * so a screen sending a code a second time (or someone sending another person's) adds nothing.
   */
  public static void write(List<ErrorLogEvent__e> events) {
    Set<String> codes = new Set<String>();
    for (ErrorLogEvent__e event : events) {
      // Only Shoresh's own Apex sends the event; a code of another shape is dropped all the same.
      if (isCode(event.Code__c)) {
        codes.add(event.Code__c);
      }
    }
    // System mode: the trigger runs as Salesforce's Automated Process user, and the log is
    // granted only to read, by Shoresh Scheduler (reviewer notes, system mode row 3). The event is
    // published only by Shoresh's own Apex (kept, in system mode; no permission set grants it),
    // so people add to the log only through keepFromScreen and keepFromConnector, and Shoresh's
    // own problems through keep; nobody changes or deletes it; everyone using Shoresh reads it
    // (read_support_code). Person__c is who really sent it.
    for (ErrorLog__c kept : [
      SELECT Name
      FROM ErrorLog__c
      WHERE Name IN :codes
      WITH SYSTEM_MODE
    ]) {
      codes.remove(kept.Name);
    }
    // The hourly cap again, as written: events a person sent at once, before their logs were
    // written, never pass it (API-1.166).
    Set<Id> people = new Set<Id>();
    for (ErrorLogEvent__e event : events) {
      people.add(event.CreatedById);
    }
    Map<Id, Integer> room = new Map<Id, Integer>();
    for (Id person : people) {
      room.put(person, MOST_AN_HOUR);
    }
    for (AggregateResult each : [
      SELECT Person__c person, COUNT(Id) logs
      FROM ErrorLog__c
      WHERE Person__c IN :people AND CreatedDate >= :Datetime.now().addHours(-1)
      WITH SYSTEM_MODE
      GROUP BY Person__c
    ]) {
      Id person = (Id) each.get('person');
      room.put(person, MOST_AN_HOUR - (Integer) each.get('logs'));
    }
    List<ErrorLog__c> logs = new List<ErrorLog__c>();
    for (ErrorLogEvent__e event : events) {
      Integer left = room.get(event.CreatedById);
      if (left <= 0) {
        continue;
      }
      if (codes.remove(event.Code__c)) {
        room.put(event.CreatedById, left - 1);
        logs.add(
          new ErrorLog__c(
            Name = event.Code__c,
            Detail__c = event.Detail__c == null
              ? null
              : seen(event.Detail__c).left(MOST),
            Person__c = event.CreatedById
          )
        );
      }
    }
    Database.insert(logs, false, AccessLevel.SYSTEM_MODE);
  }

  private static String newCode() {
    String code = '';
    for (Integer i = 0; i < 6; i++) {
      Integer at = Math.mod(Crypto.getRandomInteger(), LETTERS.length());
      at = at < 0 ? at + LETTERS.length() : at;
      code += (i == 3 ? '-' : '') + LETTERS.substring(at, at + 1);
    }
    return code;
  }

  /** Whether the detail went out to be kept under the code. */
  private static Boolean kept(String code, String sent) {
    // Every log is cleaned the same, whoever made its detail (API-1.166).
    String detail = sent == null ? null : seen(sent);
    System.debug(LoggingLevel.ERROR, 'Shoresh ' + code + ': ' + detail);
    // A request that can't publish (its limit used up), or a person past the hourly cap, keeps
    // nothing: the code isn't given, and the detail is only in the debug log.
    if (
      Limits.getPublishImmediateDml() >= Limits.getLimitPublishImmediateDml() ||
      !roomForOneMore()
    ) {
      System.debug(LoggingLevel.ERROR, 'Shoresh ' + code + ' not kept.');
      return false;
    }
    // System mode: from API 67.0 EventBus.publish runs in user mode, which would take Create on
    // the event, and a person given that could publish it straight through Salesforce's API,
    // past isCode, seen and the cap. No permission set grants the event, so only Shoresh's own
    // Apex sends it, for everyone a problem happens to, a connection too (reviewer notes, system
    // mode row 3: Shoresh's own logs). A publish refused anyway is said in the debug log.
    Database.SaveResult published = EventBus.publishWithAccessLevel(
      new ErrorLogEvent__e(
        Code__c = code,
        Detail__c = detail == null ? null : detail.left(MOST)
      ),
      AccessLevel.SYSTEM_MODE
    );
    if (!published.isSuccess()) {
      System.debug(
        LoggingLevel.ERROR,
        'Shoresh ' + code + ' not kept: ' + published.getErrors()
      );
    }
    if (published.isSuccess()) {
      sentThisRequest++;
    }
    return published.isSuccess();
  }

  /**
   * Whether this person may keep one more log this hour (MOST_AN_HOUR), counted once a request.
   * System mode: it counts only the person's own logs and reads no record's contents, and the
   * count must hold for someone who can't read the log (a connection's own problems).
   */
  private static Boolean roomForOneMore() {
    Id person = UserInfo.getUserId();
    if (countedFor != person) {
      // A request with no query left can't count, so keeps nothing (never stops the request).
      if (Limits.getQueries() >= Limits.getLimitQueries()) {
        return false;
      }
      countedFor = person;
      sentThisRequest = 0;
      Datetime since = Datetime.now().addHours(-1);
      keptLastHour = [
        SELECT COUNT()
        FROM ErrorLog__c
        WHERE Person__c = :person AND CreatedDate >= :since
        WITH SYSTEM_MODE
      ];
    }
    return keptLastHour + sentThisRequest < MOST_AN_HOUR;
  }
}
