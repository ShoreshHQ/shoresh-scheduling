/**
 * Someone else saved what this save was about since the person (or their AI) read it: nothing was
 * changed. A screen shows it as any refusal; an AI's answer is a conflict (409, API-1.104), told
 * by its kind, never by matching its sentence (AgentRequest.refused, API-1.177).
 */
public with sharing virtual class ChangedSinceException extends SchedulingException {
}
