/**
 * import_special_schedule: a special day's or event's own schedule from a file, as Import on its
 * page does, through an agent or the command line (docs/protocol/api.md API-1.85). Web address
 * /v1/import_special_schedule, POST {season, special, kind, seen, file_name, blocks, columns,
 * no_times, places, page_count, replace_edited}. The connector reads the file with the page's own
 * module (c/specialSchedule fromFile.js: pagesOf, planFromPage) into blocks and columns;
 * this is the page's own save (SpecialScheduleController.importPlan) at the revision read (seen),
 * compared with the item locked: saved since is refused (409), and a schedule with entries is
 * refused as on the page. Time blocks or stations the person changed are not replaced unless
 * replace_edited is true; without it the answer is the page's question, with nothing saved. With
 * it, Shoresh asks first (API-1.106): the preview names what the file replaces, for good.
 */
@RestResource(urlMapping='/v1/import_special_schedule')
global with sharing class AgentImportSpecialSchedule implements AgentRequest.Change, AgentAskFirst.Preview {
  // Why the plan can't be read, when this request's preview asked about replacing it
  // (SPECIAL-6.4); only then does the change replace it, after the person's yes.
  private String askedUnreadable;
  // The special day or event the preview found: the change finds it once per request.
  private AgentSpecials.Found found;
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'special',
    'kind',
    'seen',
    'file_name',
    'blocks',
    'columns',
    'no_times',
    'places',
    'page_count',
    'replace_edited'
  };

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentImportSpecialSchedule());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  /**
   * Asked when the plan there can't be read (SPECIAL-6.4: the import would replace it), or when
   * replace_edited is sent and the file would rename or remove time blocks or stations the person
   * changed: the page's question. Otherwise nothing of theirs is replaced.
   */
  public String preview(Map<String, Object> body) {
    found = AgentSpecials.find(body);
    if (found.plan.problem != null) {
      askedUnreadable = found.plan.problem;
      AgentAskFirst.stateIs(AgentSpecials.revisionOf(found.plan));
      return SpecialPlanState.importingSaid(
        found.owner.name,
        found.plan.problem
      );
    }
    if (body.get('replace_edited') != true) {
      return null;
    }
    Integer seen = AgentSpecials.seenOf(body, 'imported');
    SpecialImportFrame.FrameChanges frame;
    try {
      frame = SpecialScheduleImport.editedReplaced(
        found.owner.itemId,
        seen,
        importedOf(body)
      );
    } catch (Exception e) {
      throw refused(e);
    }
    return frame == null ? null : new Words(found, body).replacing(frame);
  }

  public String run(Map<String, Object> body) {
    // Unasked, an unreadable plan is answered below; only this flag would replace what is theirs.
    if (body.get('replace_edited') == true) {
      AgentAskFirst.requireAsked(this);
    }
    AgentSpecials.Found found = this.found ?? AgentSpecials.find(body);
    Integer seen = AgentSpecials.seenOf(body, 'imported');
    SpecialPlanImported imported = importedOf(body);
    imported.unreadableSeen = askedUnreadable;
    SpecialScheduleImport.Outcome outcome;
    try {
      outcome = SpecialScheduleController.importPlan(
        found.owner.itemId,
        seen,
        imported
      );
    } catch (Exception e) {
      throw refused(e);
    }
    String said = new Words(found, body).of(outcome);
    if (!said.startsWith('Nothing was imported')) {
      // The page reads the plan again and its Undo starts over; it has no Undo for this.
      AgentSpecials.undoNone(found, 'Imported a file');
    }
    return said;
  }

  /** The page's refusal, in its words; saved since is a conflict (409), told by its kind. */
  private static Exception refused(Exception e) {
    if (e instanceof ChangedSinceException) {
      return new AgentWeeks.ConflictException(
        'Changed by someone else since you read it. Nothing was imported. Read it again with read_special_schedule.'
      );
    }
    return AgentRefusal.wrapped('Nothing was imported. ', e);
  }

  /** The blocks and columns the page's module read from the file. */
  private static SpecialPlanImported importedOf(Map<String, Object> body) {
    SpecialPlanImported imported;
    try {
      imported = (SpecialPlanImported) JSON.deserialize(
        JSON.serialize(
          new Map<String, Object>{
            'blocks' => body.get('blocks'),
            'columns' => body.get('columns')
          }
        ),
        SpecialPlanImported.class
      );
    } catch (Exception e) {
      imported = null;
    }
    if (
      imported == null ||
      imported.blocks == null ||
      imported.columns == null
    ) {
      throw new SchedulingException(
        'Nothing was imported: the file could not be read. Read it again.'
      );
    }
    imported.replaceEdited = body.get('replace_edited') == true;
    return imported;
  }

  /** What the page says about an import, and the question it asks first. */
  private class Words {
    final AgentSpecials.Found found;
    final Map<String, Object> body;
    final String fileName;

    Words(AgentSpecials.Found found, Map<String, Object> body) {
      this.found = found;
      this.body = body;
      this.fileName = AgentFields.text(body, 'file_name');
    }

    String of(SpecialScheduleImport.Outcome outcome) {
      if (outcome.unreadable != null) {
        return 'Nothing was imported. ' +
          SpecialPlanState.importingSaid(found.owner.name, outcome.unreadable) +
          ' Send the same file again; Shoresh then asks the person.';
      }
      if (outcome.asks == true) {
        return 'Nothing was imported yet. The page asks: ' +
          replacing(outcome.frame) +
          ' To go ahead, send the same file with replace_edited: true; Shoresh then asks the person.';
      }
      List<String> lines = new List<String>{
        'Imported ' +
        fileName +
        ': ' +
        outcome.placed +
        (outcome.placed == 1 ? ' cell' : ' cells') +
        ' placed.'
      };
      if (!outcome.replaced.isEmpty()) {
        lines.add(
          'Replaced by the file: ' + String.join(outcome.replaced, ', ') + '.'
        );
      }
      lines.addAll(frameSaid(outcome.frame, ' by the file'));
      if (!outcome.added.isEmpty()) {
        lines.add(
          'Added to ' +
            found.labels.pluralInSentence('Activity') +
            ': ' +
            String.join(outcome.added, ', ') +
            '.'
        );
      }
      if (!outcome.notGroups.isEmpty()) {
        lines.add(
          'Left out, not a ' +
            found.labels.singularInSentence('Group') +
            ' here: ' +
            String.join(outcome.notGroups, ', ') +
            '.'
        );
      }
      lines.addAll(extras());
      lines.add(
        'seen is now ' +
          (outcome.plan == null ||
            outcome.plan.revision == null
            ? AgentSpecials.NEVER_SAVED
            : String.valueOf(outcome.plan.revision)) +
          '. There is no undo here: to take it back, clear it with change_special_schedule_frame.'
      );
      return String.join(lines, ' ');
    }

    /** The page's question: what of the person's own the file replaces, for good. */
    String replacing(SpecialImportFrame.FrameChanges frame) {
      return 'Replace ' +
        frameWords() +
        ' in ' +
        found.owner.name +
        '? ' +
        String.join(frameSaid(frame, ''), ' ') +
        ' This can\'t be undone.';
    }

    /** What the file had that was not kept, as the page counts it. */
    List<String> extras() {
      List<String> lines = new List<String>();
      List<String> noTimes = new List<String>();
      if (body.get('no_times') instanceof List<Object>) {
        for (Object label : (List<Object>) body.get('no_times')) {
          noTimes.add(String.valueOf(label));
        }
      }
      if (!noTimes.isEmpty()) {
        lines.add('Left out, no times: ' + String.join(noTimes, ', ') + '.');
      }
      Integer places = numberOf(body.get('places'));
      if (places > 0) {
        lines.add(
          'Places written in ' +
            places +
            (places == 1 ? ' cell were' : ' cells were') +
            ' not kept.'
        );
      }
      // Word walk W4: said as what was left out, as the screen says it.
      Integer otherPages = numberOf(body.get('page_count')) - 1;
      if (otherPages > 0) {
        lines.add(
          'Left out: the file\'s other ' +
            (otherPages == 1 ? 'page' : otherPages + ' pages') +
            '.'
        );
      }
      return lines;
    }

    String frameWords() {
      String blocks = 'the ' + found.labels.pluralInSentence('TimeBlock');
      return found.owner.isEvent()
        ? blocks + ' and ' + found.labels.pluralInSentence('Station')
        : blocks;
    }

    List<String> frameSaid(
      SpecialImportFrame.FrameChanges frame,
      String after
    ) {
      List<String> lines = new List<String>();
      if (frame == null) {
        return lines;
      }
      String blocks = found.labels.plural('TimeBlock');
      List<String> renamed = new List<String>();
      for (SpecialImportFrame.BlockRename r : frame.renamed) {
        renamed.add(r.was + ' to ' + r.now);
      }
      add(lines, blocks + ' renamed' + after, renamed);
      add(lines, blocks + ' removed' + after, frame.removed);
      add(lines, blocks + ' added' + after, frame.added);
      add(lines, 'Stations removed' + after, frame.stationsRemoved);
      add(lines, 'Stations added' + after, frame.stationsAdded);
      return lines;
    }

    void add(List<String> lines, String what, List<String> names) {
      if (names != null && !names.isEmpty()) {
        lines.add(what + ': ' + String.join(names, ', ') + '.');
      }
    }
  }

  private static Integer numberOf(Object value) {
    return value instanceof Integer ? (Integer) value : 0;
  }
}
