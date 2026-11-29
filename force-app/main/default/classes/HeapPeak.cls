/**
 * The most heap a request was seen holding, read at its known peaks (CORE-6.22): Apex gives only
 * the heap held at a moment, never the most a request reached, so the large-camp tests assert this
 * reading. Read where a large request holds the most: an AI change's body just read, its text
 * still held (AgentFields.sent), and an AI read's answer just made with its season said
 * (AgentRequest), the seats sent before and after they are read and while they are
 * compared with the run's (AgentAssignElectiveSeats), the seats checked and the rows to write built
 * (ElectiveSeatSaves), and a run's view built (ElectiveSeats.viewOf) and written out for an AI.
 */
public with sharing class HeapPeak {
  @TestVisible
  private static Integer most = 0;

  /** Notes the heap held now, at one of a request's peaks. */
  public static void note() {
    most = Math.max(most, Limits.getHeapSize());
  }
}
