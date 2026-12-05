/**
 * make_linked_choice: make a linked choice, as "+ Linked choice" and the first time block picked do in
 * the linked choices editor, through an agent or the command line (docs/protocol/api.md API-1.132).
 * Web address /v1/make_linked_choice, POST {season, elective_set, activity, name, times,
 * applies_to, divisions}. Saved by the editor's own save (LinkedChoiceSaves). The connector fills
 * in a name left out with the editor's proposal.
 */
@RestResource(urlMapping='/v1/make_linked_choice')
global with sharing class AgentMakeLinkedChoice implements AgentRequest.Change {
  private static final Set<String> FIELDS = new Set<String>{
    'season',
    'elective_set',
    'activity',
    'name',
    'times',
    'applies_to',
    'divisions'
  };

  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentMakeLinkedChoice());
  }

  public Set<String> fields() {
    return FIELDS;
  }

  public String run(Map<String, Object> body) {
    AgentLinkedChoiceRefs refs = new AgentLinkedChoiceRefs(body);
    Offering__c offering = refs.offeringOf(AgentFields.text(body, 'activity'));
    LinkedChoicePlaces.Places places = refs.places();
    if (places.complete && places.cells.isEmpty()) {
      throw new SchedulingException(
        refs.electiveSet.Name +
          ' isn\'t on any schedule, so no ' +
          refs.word() +
          ' can be made for it. Nothing was changed.'
      );
    }
    List<Object> periods = AgentFields.listOf(body, 'times');
    if (periods.isEmpty()) {
      throw new SchedulingException(
        'Say its time blocks (times): a ' + refs.word() + ' starts with one.'
      );
    }
    LinkedChoiceSaves.Edit edit = new LinkedChoiceSaves.Edit();
    edit.offeringId = offering.Id;
    edit.name = AgentFields.text(body, 'name');
    edit.appliesTo = AgentLinkedChoiceRefs.appliesToOf(body) ?? 'All';
    edit.periodsOn = new AgentLinkedPeriods(refs)
      .of(periods, new AgentLinkedPeriods(refs).placed());
    edit.divisionsOn = new AgentLinkedDivisions(refs)
      .idsOf(
        AgentFields.listOf(body, 'divisions'),
        new AgentLinkedDivisions(refs).offered()
      );
    // ELECT-4.12: the name, the All rule and where the set sits are checked by the editor's own
    // save, in its words, with where the set sits as read here.
    LinkedChoiceSaves.save(edit, refs.places());
    return 'Made the ' + refs.word() + ' "' + edit.name + '".';
  }
}
