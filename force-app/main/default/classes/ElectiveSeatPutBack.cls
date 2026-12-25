/**
 * An elective seat put back as it was before a change by hand (Undo) or after it (Redo), its lock,
 * its by-hand mark and its linked choice with it (ELECT-5.16); no offering when the camper had
 * none, and ElectiveSeatChange then takes the seat away. Only the screen sends one, for its own
 * person's last changes; an AI's move and lock have no such field.
 */
public with sharing class ElectiveSeatPutBack {
  public Id offeringId;
  public Boolean locked;
  public Boolean byHand;
  public Id linkedChoiceId;

  /** The seat as it was, checked as any seat saved is where it goes to another offering. */
  public Assignment__c asItWas(
    ElectiveRunState state,
    Assignment__c seat,
    ElectiveSeatChange.ChangeRequest request
  ) {
    Assignment__c result = seat;
    if (seat == null || seat.Offering__c != offeringId) {
      ElectiveSeatSaves.SeatIn wanted = new ElectiveSeatSaves.SeatIn();
      wanted.camperId = request.camperId;
      wanted.day = request.day;
      wanted.blockId = request.blockId;
      wanted.offeringId = offeringId;
      wanted.linkedChoiceId = linkedChoiceId;
      ElectivePeriod at = ElectiveSeatChecks.offeredAt(state, wanted);
      // Its other times may have been moved by hand since, so only this one is checked.
      new ElectiveLinkedSeats(state).add(wanted, at);
      if (seat == null) {
        result = ElectiveSeatChecks.newSeat(state, wanted, at);
      }
      result.Offering__c = offeringId;
      result.LinkedChoice__c = linkedChoiceId;
    }
    result.Locked__c = locked == true;
    // Only a locked seat is by hand (as the padlock has it: ElectiveSeatChange).
    result.ByHand__c = result.Locked__c && byHand == true;
    return result;
  }
}
