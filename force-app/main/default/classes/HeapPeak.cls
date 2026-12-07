/**
 * The most heap a request was seen holding, read at its known peaks (CORE-6.22): Apex gives only
 * the heap held at a moment, never the most a request reached, so the large-camp tests assert this
 * reading. Read where a large request holds the most: an AI change's body just read, its text
 * still held (AgentFields.sent; a hand edit's or its Undo's runs read typed, RunsBody), a hand edit
 * or its Undo just saved (AgentCells, AgentUndo), and an AI read's answer just made with its season said
 * (AgentRequest), the seats sent before and after they are read and while they are
 * compared with the run's (AgentAssignElectiveSeats), the seats checked and the rows to write built
 * (ElectiveSeatSaves), and a run's view built (ElectiveSeats.viewOf), its seats read for Assign
 * (ElectiveSeats.openForAssign) and written out for an AI.
 */
public with sharing class HeapPeak {
  @TestVisible
  private static Integer most = 0;
  // Where the most was read, for a test's message.
  @TestVisible
  private static String mostAt = '';

  /** Notes the heap held now, at one of a request's peaks (holding: what is held then). */
  public static void note(String holding) {
    Integer now = Limits.getHeapSize();
    if (now > most) {
      most = now;
      mostAt = holding;
    }
  }
}
