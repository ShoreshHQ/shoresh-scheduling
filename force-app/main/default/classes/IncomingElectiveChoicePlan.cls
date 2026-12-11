/**
 * What camper_elective_choice does with each record (IncomingCamperElectiveChoice;
 * docs/protocol/api.md). Choices are stored as the choices sheet stores them
 * (ChoicesImport.SheetChoice: ranked, the name as written and the activity it is), so a camper's
 * choices read the same however they came in.
 *
 * - API-4.1, ELECT-2.6: choices a person changed in Shoresh are kept; the incoming ones are kept
 *   beside them (ImportedChoices__c) and a person is asked on Roots. The same merge as the choices
 *   sheet's (CamperChoices.mergeIn); only the words are this door's.
 * - API-2.5: the same choices again change nothing; changed_at older than the last taken for
 *   those choices is ignored, and said.
 * - Final seats are never changed from outside.
 */
public with sharing class IncomingElectiveChoicePlan {
  private IncomingBatch batch;
  private IncomingCampers campers;
  private IncomingRuns runs;
  private Map<String, Preference__c> saved;
  // What each set offers: activity by folded name (proposed offerings too, as the sheet).
  // Each set's offered activities: their names, and their Ids in the same order.
  private Map<Id, List<String>> offeredNames = new Map<Id, List<String>>();
  private Map<Id, FoldedNames> offeredFolded = new Map<Id, FoldedNames>();
  private Map<Id, List<Id>> offered = new Map<Id, List<Id>>();
  private Set<String> seen = new Set<String>();
  // The record being looked at: its position, itself, and the elective run it names.
  private Integer i;
  private IncomingCamperElectiveChoice.Record record;
  private ElectiveRun__c run;

  public IncomingElectiveChoicePlan(IncomingBatch batch) {
    this.batch = batch;
  }

  public void plan(List<Object> sent) {
    List<IncomingCamperElectiveChoice.Record> records = new List<IncomingCamperElectiveChoice.Record>();
    List<Camper__c> asSent = new List<Camper__c>();
    for (Object item : sent) {
      IncomingCamperElectiveChoice.Record record = item == null
        ? new IncomingCamperElectiveChoice.Record()
        : (IncomingCamperElectiveChoice.Record) item;
      records.add(record);
      asSent.add(
        IncomingCampers.asSent(
          record.source_system,
          record.camper_id,
          record.camper_name
        )
      );
    }
    campers = new IncomingCampers(batch.season.Id, asSent);
    runs = IncomingRuns.forChoices(batch.season.Id);
    saved = runs.choicesOf(campers.found());
    readOffered(records);
    for (Integer i = 0; i < records.size(); i++) {
      if (batch.open(i)) {
        this.i = i;
        record = records[i];
        run = runs.run(record.elective_set, record.week);
        planOne();
      }
    }
  }

  private void planOne() {
    String refusal = refusal();
    if (refusal != null) {
      batch.problem(i, refusal);
      return;
    }
    Id camperId = campers.at(i).Id;
    if (!seen.add(run.Id + '|' + camperId)) {
      batch.problem(
        i,
        'This camper is in the batch more than once for this elective set. Only the first was used.'
      );
      return;
    }
    List<ChoicesImport.SheetChoice> choices = choicesOf();
    if (choices != null) {
      bringIn(choices);
    }
  }

  private String refusal() {
    String aboutCamper = camperRefusal();
    if (aboutCamper != null) {
      return aboutCamper;
    }
    if (run == null) {
      return runs.noRun(batch, record.elective_set, record.week);
    }
    // ELECT-2.5: a saved version is never the week's schedule, as on the screen.
    if (runs.onVersion(run)) {
      return 'Restore a saved ' +
        batch.labels.singularInSentence('Version') +
        ' or build ' +
        run.Week__r.Name +
        ' first.';
    }
    if (run.Status__c == ChoicesImport.FINAL_STATUS) {
      return batch.labels.plural('Seats') +
        ' for ' +
        run.Name +
        ' are final, so choices were not changed.';
    }
    return null;
  }

  /** Who the record is about, and when it changed. */
  private String camperRefusal() {
    if (
      String.isBlank(record.camper_id) && String.isBlank(record.camper_name)
    ) {
      return IncomingCampers.sayWho();
    }
    if (IncomingCamperPlan.isFuture(record.changed_at)) {
      return IncomingCamperPlan.FUTURE;
    }
    if (String.isBlank(record.elective_set) || String.isBlank(record.week)) {
      return 'Say which elective set (elective_set) and which week (week).';
    }
    if (campers.doubt(i)) {
      return campers.doubtWords(i);
    }
    return campers.at(i) == null ? IncomingCampers.notFound() : null;
  }

  private void readOffered(List<IncomingCamperElectiveChoice.Record> records) {
    for (IncomingCamperElectiveChoice.Record each : records) {
      ElectiveRun__c named = runs.run(each.elective_set, each.week);
      if (named != null) {
        offered.put(named.ElectiveSet__c, new List<Id>());
        offeredNames.put(named.ElectiveSet__c, new List<String>());
      }
    }
    Set<Id> setIds = offered.keySet();
    for (Offering__c offering : [
      SELECT ElectiveSet__c, Activity__c, Activity__r.Name
      FROM Offering__c
      WHERE ElectiveSet__c IN :setIds
      WITH USER_MODE
    ]) {
      offered.get(offering.ElectiveSet__c).add(offering.Activity__c);
      offeredNames.get(offering.ElectiveSet__c).add(offering.Activity__r.Name);
    }
    for (Id setId : offeredNames.keySet()) {
      offeredFolded.put(setId, new FoldedNames(offeredNames.get(setId)));
    }
  }

  /** The choices as the sheet stores them, or null with a problem for a name not offered. */
  private List<ChoicesImport.SheetChoice> choicesOf() {
    List<ChoicesImport.SheetChoice> choices = new List<ChoicesImport.SheetChoice>();
    for (String name : record.choices()) {
      // As every name is found (FoundByName): two offered that read the same are asked about.
      List<String> names = offeredNames.get(run.ElectiveSet__c);
      List<Integer> found = offeredFolded.get(run.ElectiveSet__c)
        .called(name.normalizeSpace());
      if (found.size() != 1) {
        batch.problem(
          i,
          found.isEmpty()
            ? '"' +
              name.left(80) +
              '" is not offered in ' +
              run.ElectiveSet__r.Name +
              '. Use the activity\'s name as Shoresh has it.'
            : FoundByName.sameNameSaid(
                  FoldedNames.namesAt(names, found),
                  batch.labels.pluralInSentence('Activity')
                )
                .removeEnd(' Nothing was changed.') +
              ' Use the activity\'s name exactly as Shoresh has it.'
        );
        return null;
      }
      Id activityId = offered.get(run.ElectiveSet__c)[found[0]];
      ChoicesImport.SheetChoice choice = new ChoicesImport.SheetChoice();
      choice.n = name.left(255);
      choice.a = activityId;
      choice.r = choices.size() + 1;
      choice.k = 'ranked';
      choices.add(choice);
    }
    return choices;
  }

  private void bringIn(List<ChoicesImport.SheetChoice> choices) {
    Preference__c had = saved.get(run.Id + '|' + campers.at(i).Id);
    if (
      had != null &&
      IncomingCamperPlan.isOlder(record.changed_at, had.ChoicesChangedAt__c)
    ) {
      batch.unchanged(
        i,
        'Ignored: Shoresh already has later choices for this camper.'
      );
      return;
    }
    CamperChoices.Merged merged = CamperChoices.mergeIn(had, choices);
    if (merged.unchanged) {
      batch.unchanged(i, 'Already up to date.');
      return;
    }
    Preference__c row = merged.row;
    if (had == null) {
      row.ElectiveRun__c = run.Id;
      row.Camper__c = campers.at(i).Id;
      row.ChoicesChangedAt__c = record.changed_at;
      batch.save(i, row, 'Saved.');
      return;
    }
    row.ChoicesChangedAt__c = record.changed_at == null
      ? had.ChoicesChangedAt__c
      : record.changed_at;
    if (merged.outcome == CamperChoices.Outcome.TAKEN) {
      batch.save(i, row, 'Saved.');
      return;
    }
    // API-4.1: a person's change wins; the incoming choices are kept beside it, and asked about.
    batch.save(
      i,
      row,
      'A person changed these choices in Shoresh, so theirs are kept. These are kept beside them for a person to look at.'
    );
    batch.ask(
      'choices|' + had.Id,
      campers.at(i).Name +
        '\'s choices for ' +
        run.Name +
        ' were changed in Shoresh, and ' +
        record.source_system.normalizeSpace() +
        ' now sends different ones. Shoresh kept the ones changed in Shoresh.'
    );
  }
}
