/**
 * A large season's Clear in the background: each part deletes the next seats of the runs going,
 * then campers together with their own choices, then the choices of campers who stay, and
 * empties them from the Recycle Bin at once, so none are left there; the last part removes the
 * runs.
 */
public with sharing class ElectiveClearRows extends ElectiveBigSave.Work {
  private List<Id> camperIds = new List<Id>();

  public ElectiveClearRows(
    List<ElectiveRun__c> going,
    List<Camper__c> campers,
    Integer under
  ) {
    for (ElectiveRun__c run : going) {
      runIds.add(run.Id);
    }
    for (Camper__c camper : campers) {
      camperIds.add(camper.Id);
    }
    // The campers are rows of the save too, a part at a time, each with their own choices: a
    // season of thousands of campers is never deleted all at once, and one stopped partway
    // leaves no camper whose choices are gone.
    total = under + camperIds.size();
    emptiesRecycleBin = true;
  }

  /**
   * For each run: its mark, its delete and its emptying by the last part (one spare), and the
   * choices past its share of the camper a part ends on (one a run at most), deleted and emptied.
   */
  public override Integer rowsBesides() {
    return 6 * runIds.size();
  }

  // A run, seat or camper someone removed meanwhile is left out: fewer rows than asked for means
  // none is left, and the Clear ends (ELECT-5.17).
  public override Boolean usedUp(Integer wrote, Integer given) {
    return wrote < given;
  }

  public override Integer write(Integer most) {
    List<Assignment__c> seats = [
      SELECT Id
      FROM Assignment__c
      WHERE ElectiveRun__c IN :runIds
      WITH USER_MODE
      ORDER BY Id
      LIMIT :most
    ];
    ElectiveSeatSaves.deleteForGood(seats);
    Integer written = seats.size();
    if (written < most) {
      written += writeCampersAndChoices(most - written);
    }
    return written;
  }

  /**
   * Each camper goes together with their own choices in these runs, in one part, so a Clear that
   * stops partway never leaves a camper whose choices are gone (the choices are what say whose
   * campers they are, ELECT-5.17). A part writes at least what it was given, by the rest of a
   * camper's rows. Once the campers are gone, the choices of campers who stay in these runs go.
   */
  private Integer writeCampersAndChoices(Integer left) {
    List<Camper__c> campers = [
      SELECT Id
      FROM Camper__c
      WHERE Id IN :camperIds
      WITH USER_MODE
      ORDER BY Id
      LIMIT :left
    ];
    // A camper has at most a choice in each run: reading that many more than asked for never
    // cuts the choices of the camper the part ends on.
    Integer reading = left + runIds.size();
    Map<Id, List<Preference__c>> choicesOf = new Map<Id, List<Preference__c>>();
    for (Preference__c choice : [
      SELECT Id, Camper__c
      FROM Preference__c
      WHERE Camper__c IN :campers AND ElectiveRun__c IN :runIds
      WITH USER_MODE
      ORDER BY Camper__c, Id
      LIMIT :reading
    ]) {
      if (!choicesOf.containsKey(choice.Camper__c)) {
        choicesOf.put(choice.Camper__c, new List<Preference__c>());
      }
      choicesOf.get(choice.Camper__c).add(choice);
    }
    List<Camper__c> going = new List<Camper__c>();
    List<Preference__c> choices = new List<Preference__c>();
    Integer rows = 0;
    for (Camper__c camper : campers) {
      if (rows >= left) {
        break;
      }
      going.add(camper);
      rows++;
      if (choicesOf.containsKey(camper.Id)) {
        choices.addAll(choicesOf.get(camper.Id));
        rows += choicesOf.get(camper.Id).size();
      }
    }
    ElectiveSeatSaves.deleteForGood(choices);
    ElectiveSeatSaves.deleteForGood(going);
    if (rows < left) {
      rows += writeStayersChoices(left - rows);
    }
    return rows;
  }

  /** The choices left in these runs are those of campers who stay. */
  private Integer writeStayersChoices(Integer left) {
    List<Preference__c> choices = [
      SELECT Id
      FROM Preference__c
      WHERE ElectiveRun__c IN :runIds
      WITH USER_MODE
      ORDER BY Id
      LIMIT :left
    ];
    ElectiveSeatSaves.deleteForGood(choices);
    return choices.size();
  }

  public override void finish() {
    // A run deleted since the Clear began is gone already: the rest of them go.
    List<ElectiveRun__c> runs = new List<ElectiveRun__c>();
    for (ElectiveRun__c still : [
      SELECT Id
      FROM ElectiveRun__c
      WHERE Id IN :runIds
      WITH USER_MODE
    ]) {
      runs.add(new ElectiveRun__c(Id = still.Id));
    }
    ElectiveSeatSaves.deleteForGood(runs);
  }
}
