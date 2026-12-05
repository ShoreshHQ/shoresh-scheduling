/**
 * A failure Shoresh can't explain, already said in Shoresh's words with its support code
 * ("Shoresh couldn't tell why. Try again. For support: K7Q-4MX."): an AI's answer is 500 for it,
 * from every door (AgentRequest.refused, API-1.177); a screen shows it as any refusal.
 */
public with sharing class UnexplainedException extends SchedulingException {
}
