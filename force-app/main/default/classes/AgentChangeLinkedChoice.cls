/**
 * change_linked_choice: rename a linked choice, say who it applies to and tick or untick its
 * time blocks and divisions, as the linked choices editor's gestures do, through an agent or the
 * command line (docs/protocol/api.md API-1.133). Web address /v1/change_linked_choice, POST
 * {season, elective_set, activity, name, new_name, applies_to, times_on, times_off,
 * divisions_on, divisions_off}. Saved by the editor's own save (LinkedChoiceSaves), all or none: a
 * change says only what it changes, so ticking twice is the same as once.
 */
@RestResource(urlMapping='/v1/change_linked_choice')
global with sharing class AgentChangeLinkedChoice implements AgentRequest.Change {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'elective_set',
    'activity',
    'name',
    'new_name',
    'applies_to',
    'times_on',
    'times_off',
    'divisions_on',
    'divisions_off',
    'seen'
  };

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentChangeLinkedChoice());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  public String run(Map<String, Object> body) {
    AgentLinkedChoiceRefs refs = new AgentLinkedChoiceRefs(body);
    LinkedChoice__c choice = refs.choiceOf(body);
    LinkedChoiceSaves.Edit edit = editOf(body, refs, choice);
    try {
      LinkedChoiceSaves.save(edit);
    } catch (LinkedChoiceSeen.ChangedException e) {
      // Someone else changed it since the AI read it: a conflict (409), nothing saved.
      throw new AgentWeeks.ConflictException(
        e.getMessage() + ' Read it again.'
      );
    }
    return 'Changed the ' +
      refs.word() +
      ' "' +
      (edit.name ?? choice.Name) +
      '".';
  }

  private static LinkedChoiceSaves.Edit editOf(
    Map<String, Object> body,
    AgentLinkedChoiceRefs refs,
    LinkedChoice__c choice
  ) {
    LinkedChoiceSaves.Edit edit = new LinkedChoiceSaves.Edit();
    edit.id = choice.Id;
    // A name sent blank is refused by the save, in the editor's words.
    edit.name = body.containsKey('new_name')
      ? AgentFields.text(body, 'new_name')
      : null;
    AgentLinkedChoiceRefs.refuseLongName(edit.name);
    edit.appliesTo = AgentLinkedChoiceRefs.appliesToOf(body);
    // The name the AI found it by (CORE-6.26); who it applied to as the AI read it (seen).
    edit.seenName = choice.Name;
    Set<String> offered = new AgentLinkedPeriods(refs).placed();
    Set<String> held = AgentLinkedPeriods.heldBy(choice);
    offered.addAll(held);
    edit.periodsOn = new AgentLinkedPeriods(refs)
      .of(AgentFields.listOf(body, 'times_on'), offered);
    // Unticking what is already off is the same as once: the save leaves it.
    AgentLinkedPeriods unticking = new AgentLinkedPeriods(refs);
    unticking.held = held;
    edit.periodsOff = unticking.of(
      AgentFields.listOf(body, 'times_off'),
      offered
    );
    edit.divisionsOn = new AgentLinkedDivisions(refs)
      .idsOf(ticked(body, refs, choice), offeredTo(refs, choice));
    AgentLinkedDivisions untickingDivisions = new AgentLinkedDivisions(refs);
    untickingDivisions.held = new Map<Id, Division__c>(
        untickingDivisions.namedBy(choice)
      )
      .keySet();
    edit.divisionsOff = untickingDivisions.idsOf(
      AgentFields.listOf(body, 'divisions_off'),
      offeredTo(refs, choice)
    );
    if (
      edit.name == null &&
      edit.appliesTo == null &&
      edit.periodsOn.isEmpty() &&
      edit.periodsOff.isEmpty() &&
      edit.divisionsOn.isEmpty() &&
      edit.divisionsOff.isEmpty()
    ) {
      throw new ShoreshException(
        'Say what changes: new_name, applies_to, times_on, times_off, divisions_on or divisions_off.'
      );
    }
    edit.seenAppliesTo = seenAppliesTo(body, edit);
    return edit;
  }

  /**
   * Who it applied to as the AI read it (read_linked_choices), compared by the save with the
   * linked choice held: a change someone made since is refused, never overwritten (CORE-6.26).
   */
  private static String seenAppliesTo(
    Map<String, Object> body,
    LinkedChoiceSaves.Edit edit
  ) {
    if (edit.appliesTo == null) {
      return null;
    }
    Map<String, Object> seen = AgentSetupFields.given(body.get('seen'));
    if (String.isBlank(AgentFields.text(seen, 'applies_to'))) {
      throw new ShoreshException(
        'Say who it applied to when you read it (seen: {"applies_to": "All"}), so a change someone made since isn\'t lost.'
      );
    }
    return AgentLinkedChoiceRefs.appliesToOf(
      new Map<String, Object>{ 'applies_to' => seen.get('applies_to') }
    );
  }

  /** The divisions to tick, after refusing either list while it applies to All. */
  private static List<Object> ticked(
    Map<String, Object> body,
    AgentLinkedChoiceRefs refs,
    LinkedChoice__c choice
  ) {
    List<Object> ticks = AgentFields.listOf(body, 'divisions_on');
    // The editor has no divisions to tick while it applies to All.
    if (
      (AgentLinkedChoiceRefs.appliesToOf(body) ?? choice.AppliesTo__c) ==
      'All' &&
      !(ticks.isEmpty() && AgentFields.listOf(body, 'divisions_off').isEmpty())
    ) {
      throw new ShoreshException(
        '"' +
          choice.Name +
          '" applies to All, so it names no ' +
          refs.labels.pluralInSentence('Division') +
          '. Nothing was changed.'
      );
    }
    return ticks;
  }

  /** The divisions offered, once each: one it names is usually one the set sits in. */
  private static List<Division__c> offeredTo(
    AgentLinkedChoiceRefs refs,
    LinkedChoice__c choice
  ) {
    Map<Id, Division__c> once = new Map<Id, Division__c>(
      new AgentLinkedDivisions(refs).offered()
    );
    once.putAll(new AgentLinkedDivisions(refs).namedBy(choice));
    return once.values();
  }
}
