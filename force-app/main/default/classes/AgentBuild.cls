/**
 * build: build a program's Generated Schedule week, as the person, through an agent or the
 * command line (docs/protocol/api.md API-1.19 to API-1.21). Web address /v1/build_week. The build
 * engine runs where the screen runs it, outside Salesforce (the connector runs the same engine
 * module the screen does), so this address has two halves:
 *   GET  ?season=&week=&program=  what Generate reads: Generated Schedule's own getInputs, the
 *        season's setup and the camp's words, exactly as the screen reads them
 *   POST {season, week, program, revision, option, days, engine_notes, action}  the week the engine
 *        built, saved by Generated Schedule's own save (Generate for a first build, Rebuild after,
 *        or the Build menu's action asked for, API-1.127 to API-1.130: TryAnother, FillOpen,
 *        StartOver, on a week already built), so locks, hand edits and "changed by someone else"
 *        behave as on screen
 * As on the screen, only the save's own version is kept (Rebuild, Try another and Start over
 * keep "Before Rebuild", "Before Try another" or "Before Start over"; Generate and Fill the open
 * cells keep none), and only Rebuild and Start over have an Undo: the screen's own, with the
 * version the save kept (AgentUndo, API-1.14).
 */
@RestResource(urlMapping='/v1/build_week')
global with sharing class AgentBuild implements AgentRequest.Change {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'week',
    'program',
    'revision',
    'option',
    'days',
    'engine_notes',
    'action'
  };
  private static final Set<String> BUILD_MENU = new Set<String>{
    GeneratedSaves.TRY_ANOTHER,
    GeneratedSaves.FILL_OPEN,
    GeneratedSaves.START_OVER
  };

  @HttpGet
  global static void get() {
    AgentRequest.answer(new WhatGenerateReads());
  }

  /** The GET: what Generate reads for the week (readOf). */
  private with sharing class WhatGenerateReads implements AgentRequest.Read {
    public Set<String> fields() {
      return new Set<String>{ 'season', 'week', 'program' };
    }

    public String run(Map<String, Object> asked) {
      return JSON.serialize(AgentBuild.readOf(AgentWeeks.placeOf(asked)), true);
    }
  }

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentBuild());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  /**
   * What Generated Schedule reads for the week: its getInputs, the season's setup and the camp's
   * words, exactly as the screen reads them.
   */
  public static Map<String, Object> readOf(AgentWeeks.Week week) {
    Map<String, Object> read = setupOf(week);
    read.put(
      'inputs',
      GeneratedScheduleController.getInputs(week.program.Id, week.weekId)
    );
    return read;
  }

  /**
   * The season's setup and the camp's words, as both schedule screens read them (the week's
   * checks start from them too, AgentChecks).
   */
  public static Map<String, Object> setupOf(AgentWeeks.Week week) {
    SeasonSetupReader.SeasonSetup setup = SeasonSetupController.getSeasonSetup(
      week.season.Id
    );
    return new Map<String, Object>{
      'setup' => setup,
      'labels' => CampLabels.forCamp(setup.season.Camp__c).all()
    };
  }

  public String run(Map<String, Object> body) {
    AgentWeeks.Week week = AgentWeeks.placeOf(body);
    Boolean first = week.draft == null;
    String action = actionOf(body, first, week.name);
    String change = changeOf(action, week.name, optionOf(body));
    GeneratedWeekSave request = requestOf(body, week, action);
    GeneratedWeek.Result saved = save(week, request);
    holdUndo(action, change, saved);
    // Notes the server couldn't keep are said, never hidden, as on the screen.
    return String.isBlank(request.engineNotes) || saved.engineNotes != null
      ? change + '.'
      : change +
        '. ' +
        week.name +
        ' was saved without the reasons for how it was built.';
  }

  /**
   * What the build leaves for its Undo, as the screen offers one: Rebuild and Start over undo
   * with the version their save kept; Generate, Try another and Fill the open cells have none
   * (naming the version the save kept, if it kept one).
   */
  private static void holdUndo(
    String action,
    String change,
    GeneratedWeek.Result saved
  ) {
    String kept = saved.versionId == null
      ? null
      : GeneratedSaves.VERSION_FIRST.get(action);
    Boolean undoable =
      saved.versionId != null &&
      (action == GeneratedSaves.REBUILD ||
      action == GeneratedSaves.START_OVER);
    AgentUndoHeld.hold(
      undoable
        ? AgentUndoRecord.build(
            saved.scheduleId,
            change,
            saved.revision,
            saved.versionId,
            kept
          )
        : AgentUndoRecord.none(
            saved.scheduleId,
            change,
            saved.revision,
            saved.versionId,
            kept
          )
    );
  }

  /** The save's action: the Build menu's, asked for on a week built; else Generate or Rebuild. */
  private static String actionOf(
    Map<String, Object> body,
    Boolean first,
    String weekName
  ) {
    String asked = AgentFields.text(body, 'action');
    if (String.isEmpty(asked)) {
      return first ? GeneratedSaves.GENERATE : GeneratedSaves.REBUILD;
    }
    if (!BUILD_MENU.contains(asked)) {
      throw new SchedulingException('The Build menu has no ' + asked + '.');
    }
    if (first) {
      throw new SchedulingException(
        weekName + ' hasn\'t been built yet. Nothing was changed.'
      );
    }
    return asked;
  }

  /** The change, as its answer and its version's name say it. */
  private static String changeOf(
    String action,
    String weekName,
    Integer option
  ) {
    switch on action {
      when 'TryAnother' {
        return 'Option ' + option + ' of ' + weekName;
      }
      when 'FillOpen' {
        return 'Placed what fits in the open cells of ' + weekName;
      }
      when 'StartOver' {
        return 'Started ' + weekName + ' over';
      }
      when 'Generate' {
        return 'Built ' + weekName;
      }
      when else {
        return 'Rebuilt ' + weekName;
      }
    }
  }

  /** What the screen says first when a save fails: what didn't happen (then why). */
  private static String failedOf(
    String action,
    Integer option,
    String weekName
  ) {
    switch on action {
      when 'TryAnother' {
        return 'Option ' + option + ' wasn\'t saved. Nothing was changed. ';
      }
      when 'FillOpen' {
        return 'The open cells weren\'t filled. Nothing was changed. ';
      }
      when 'StartOver' {
        return weekName + ' wasn\'t started over. Nothing was changed. ';
      }
      when else {
        return weekName + ' was not built. ';
      }
    }
  }

  /** What the screen's save reads. */
  private static GeneratedWeekSave requestOf(
    Map<String, Object> body,
    AgentWeeks.Week week,
    String action
  ) {
    GeneratedWeekSave request = new GeneratedWeekSave();
    request.programId = week.program.Id;
    request.weekId = week.weekId;
    request.scheduleId = week.draft?.Id;
    request.revision = AgentFields.text(body, 'revision');
    request.action = action;
    request.option = optionOf(body);
    request.days = daysOf(body);
    request.engineNotes = notesOf(body);
    return request;
  }

  /**
   * The engine's notes, as the text the build gave; anything else is refused in plain words with
   * nothing changed, never a support code (API-1.172).
   */
  private static String notesOf(Map<String, Object> body) {
    Object notes = body.get('engine_notes');
    if (notes == null || notes instanceof String) {
      return (String) notes;
    }
    throw new SchedulingException(
      'The engine_notes must be the text the build gave. Nothing was changed.'
    );
  }

  /** The screen's own save; what it saved, or a conflict or refusal in its words. */
  private static GeneratedWeek.Result save(
    AgentWeeks.Week week,
    GeneratedWeekSave request
  ) {
    GeneratedWeek.Result result;
    try {
      result = GeneratedScheduleController.saveWeek(request);
    } catch (Exception e) {
      throw AgentRefusal.wrapped(
        failedOf(request.action, request.option, week.name),
        e
      );
    }
    if (result.conflict) {
      throw new AgentWeeks.ConflictException(result.message);
    }
    return result;
  }

  /**
   * The option asked for: Option 1 when none is sent, else a whole number from 1. Anything else
   * (text, a fraction, 0) is refused, never read as Option 1 (API-1.172).
   */
  private static Integer optionOf(Map<String, Object> body) {
    Object option = body.get('option');
    if (option == null) {
      return 1;
    }
    if (option instanceof Integer && (Integer) option >= 1) {
      return (Integer) option;
    }
    throw new SchedulingException(
      'The option must be a whole number from 1, like 2. Nothing was changed.'
    );
  }

  private static List<GeneratedWeek.Day> daysOf(Map<String, Object> body) {
    try {
      return (List<GeneratedWeek.Day>) JSON.deserialize(
        JSON.serialize(body.get('days')),
        List<GeneratedWeek.Day>.class
      );
    } catch (JSONException e) {
      throw new SchedulingException('The days built could not be read.');
    }
  }
}
