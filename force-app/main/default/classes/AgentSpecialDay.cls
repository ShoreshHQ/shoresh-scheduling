/**
 * put_special_day_on_day and take_special_day_off_day: a special day's "Put on a day" and "Take
 * off" (Special events screen; Take off also on Manual Build and Generated Schedule) through an
 * agent or the command line (docs/protocol/api.md API-1.74). Web addresses
 * /v1/put_special_day_on_day (here) and /v1/take_special_day_off_day (AgentTakeOffSpecialDay),
 * POST {season, special_day, week, day, seen}. It is the screen's own action
 * (SpecialPlacingController.putOnDay / takeOffDay), made only while the week day still has what
 * the agent read (seen: the special day's exact name, or "none"), compared with the week locked;
 * otherwise refused (409), nothing changed. Another special day there is replaced only on the
 * person's own yes to the screen's question ("Use this one instead?"): it asks first
 * (AgentAskFirst, API-1.106), so over MCP the person answers on their own screen and the AI can't
 * give the yes (API-1.153). A take off asks nothing.
 */
@RestResource(urlMapping='/v1/put_special_day_on_day')
global with sharing class AgentSpecialDay implements AgentRequest.Change, AgentAskFirst.Preview {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'special_day',
    'week',
    'day',
    'seen'
  };
  // What a day with no special day reads as (read_special_days).
  private static final String NONE = 'none';
  private static final List<String> WEEKDAYS = new List<String>{
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday'
  };

  public static final String PUT = 'put';
  public static final String TAKE_OFF = 'take off';

  // PUT or TAKE_OFF.
  private String action;

  public AgentSpecialDay() {
    this(PUT);
  }

  public AgentSpecialDay(String action) {
    this.action = action;
  }

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentSpecialDay());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  /**
   * The screen's question when putting it on would replace another special day there now; null
   * otherwise (a take off, an empty day, or the same one), so it is done at once.
   */
  public String preview(Map<String, Object> body) {
    if (action != PUT) {
      return null;
    }
    String seen = seenOf(body);
    Season__c season = AgentChangeCampWords.seasonOf(
      AgentFields.text(body, 'season')
    );
    CampLabels labels = CampLabels.forCamp(season.Camp__c);
    DayWords.use(season.Id);
    SpecialDay__c specialDay = specialDayIn(
      season,
      AgentFields.text(body, 'special_day'),
      labels
    );
    Week__c week = AgentWeeks.weekIn(season, AgentFields.text(body, 'week'));
    String day = weekdayOf(AgentFields.text(body, 'day'));
    // Locked for the whole request: the day the question names is the day the change finds.
    lock(week.Id);
    String now = onDayNow(week.Id, day);
    // Changed since it was read: nothing to ask; the change itself refuses it (409).
    if (!seen.equals(now) || NONE.equals(now) || now.equals(specialDay.Name)) {
      return null;
    }
    // A yes to replacing this one is no yes to replacing another put there since.
    AgentAskFirst.stateIs(now);
    return SpecialDayPlacing.replacing(
      SpecialDates.onDay(day, week.Name),
      now,
      labels
    );
  }

  public String run(Map<String, Object> body) {
    AgentAskFirst.requireAsked(this);
    String seen = seenOf(body);
    Season__c season = AgentChangeCampWords.seasonOf(
      AgentFields.text(body, 'season')
    );
    CampLabels labels = CampLabels.forCamp(season.Camp__c);
    DayWords.use(season.Id);
    SpecialDay__c specialDay = specialDayIn(
      season,
      AgentFields.text(body, 'special_day'),
      labels
    );
    Week__c week = AgentWeeks.weekIn(season, AgentFields.text(body, 'week'));
    String day = weekdayOf(AgentFields.text(body, 'day'));
    // Locked: no one's put or take off can come between the compare and the change.
    lock(week.Id);
    String now = onDayNow(week.Id, day);
    if (!seen.equals(now)) {
      throw changedSince(SpecialDates.onDay(day, week.Name), now, labels);
    }
    SpecialDayRequest request = new SpecialDayRequest();
    request.specialDayId = specialDay.Id;
    request.weekId = week.Id;
    request.day = day;
    // Reached with another special day there only after the person's yes to the preview's
    // question (AgentAskFirst), and only while it is still the one they were asked about (seen).
    request.answer = SpecialDayPlacing.REPLACE;
    SpecialDayPlacing.Placed placed = placedBy(request);
    // Already on, or not there: nothing changed, so nothing to undo.
    Boolean unchanged = action == PUT
      ? now.equals(specialDay.Name)
      : !now.equals(specialDay.Name);
    return unchanged
      ? placed.said
      : placed.said + ' ' + undoneBy(now, specialDay.Name);
  }

  /** What the day had as read; refused when left out. */
  private String seenOf(Map<String, Object> body) {
    Object sent = body.get('seen');
    if (!(sent instanceof String) || String.isBlank((String) sent)) {
      throw new SchedulingException(
        'Nothing was changed. Say what the day has as read_special_days said it (seen: the special day\'s exact name, or "none").'
      );
    }
    return ((String) sent).trim();
  }

  /** The screen's own action, refused in its words. */
  private SpecialDayPlacing.Placed placedBy(SpecialDayRequest request) {
    try {
      return action == PUT
        ? SpecialPlacingController.putOnDay(request)
        : SpecialPlacingController.takeOffDay(request);
    } catch (Exception e) {
      throw AgentRefusal.wrapped('Nothing was changed. ', e);
    }
  }

  private static AgentWeeks.ConflictException changedSince(
    String dayText,
    String now,
    CampLabels labels
  ) {
    return new AgentWeeks.ConflictException(
      'Someone else changed ' +
        dayText +
        ' since you read it: it has ' +
        (NONE.equals(now)
          ? 'no ' + labels.singularInSentence('SpecialDay')
          : '"' + now + '"') +
        ' now. Nothing was changed. Read it again with read_special_days.'
    );
  }

  /** How to undo it, in a sentence: the other action, and what a replace took off. */
  private String undoneBy(String was, String name) {
    if (action == TAKE_OFF) {
      return 'put_special_day_on_day puts it back.';
    }
    if (NONE.equals(was)) {
      return 'take_special_day_off_day takes it off again; the day\'s own schedule was kept.';
    }
    return '"' +
      was +
      '" stays saved: put_special_day_on_day with it puts it back on that day.';
  }

  /** The season's special day of that name, or refused naming the ones there are. */
  private static SpecialDay__c specialDayIn(
    Season__c season,
    String name,
    CampLabels labels
  ) {
    if (String.isBlank(name)) {
      throw new SchedulingException(
        'Say which ' +
          labels.singularInSentence('SpecialDay') +
          ' (special_day), as read_special_days names it.'
      );
    }
    return (SpecialDay__c) AgentWeeks.named(
      [
        SELECT Id, Name
        FROM SpecialDay__c
        WHERE Season__c = :season.Id
        WITH USER_MODE
        ORDER BY SortOrder__c NULLS LAST, Name, Id
      ],
      name,
      'SpecialDay'
    );
  }

  /** "Friday" from "friday" (or "Day 5" in a numbered season: WEEK-1.7); anything else is refused. */
  public static String weekdayOf(String asked) {
    for (String weekday : WEEKDAYS) {
      if (
        IncomingBatch.fold(weekday) == IncomingBatch.fold(asked) ||
        IncomingBatch.fold(DayWords.sayWeekday(weekday)) ==
        IncomingBatch.fold(asked)
      ) {
        return weekday;
      }
    }
    throw new SchedulingException(
      'Say which day of the week (day), like Friday.'
    );
  }

  private static void lock(Id weekId) {
    List<Week__c> locked = [
      SELECT Id
      FROM Week__c
      WHERE Id = :weekId
      WITH USER_MODE
      FOR UPDATE
    ];
    locked.clear();
  }

  /** The exact name of the special day on that week day now, or "none". */
  private static String onDayNow(Id weekId, String day) {
    List<SpecialDate__c> there = [
      SELECT SpecialDay__r.Name
      FROM SpecialDate__c
      WHERE Week__c = :weekId AND Day__c = :day AND SpecialDay__c != NULL
      WITH USER_MODE
      LIMIT 1
    ];
    return there.isEmpty() ? NONE : there[0].SpecialDay__r.Name;
  }
}
