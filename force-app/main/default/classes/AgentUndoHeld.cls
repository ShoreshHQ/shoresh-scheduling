/**
 * What a change through an agent or the command line leaves for undo_last_change
 * (docs/protocol/api.md API-1.14, API-1.148, API-1.176), held while its request runs and answered
 * with it: the connector holds it while it runs (every chat of an AI app shares one connector),
 * never saved in Salesforce. The record itself, each kind's maker and reader, is AgentUndoRecord.
 */
public with sharing class AgentUndoHeld {
  // What the action now running leaves for its Undo; answered with it when done.
  private static Map<String, Object> held;

  /** What this change leaves for its Undo, made by its kind's maker (AgentUndoRecord). */
  public static void hold(AgentUndoRecord.Made made) {
    held = made.record();
  }

  /** A new request: nothing held yet. */
  public static void forget() {
    held = null;
  }

  /** The answer's body: its sentence (and season), with what Undo needs when it was done. */
  public static Map<String, Object> answered(
    Map<String, String> said,
    Integer status
  ) {
    Map<String, Object> body = (Map<String, Object>) JSON.deserializeUntyped(
      JSON.serialize(said)
    );
    if (status == 200 && held != null) {
      body.put('undo', held);
    }
    return body;
  }
}
