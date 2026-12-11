/**
 * keep_support_code: the AI connector keeps a support code for a problem only it met (its own
 * working out, a script error), as a screen keeps its own through ErrorCodes.keepFromScreen
 * (docs/protocol/api.md API-1.166, CORE-6.15). Web address /v1/keep_support_code, POST
 * {code, detail}. No AI tool: the connector calls it itself, then says the code only when this
 * answered that it was kept. Any Shoresh Scheduler user may add a log; nobody reads, changes or
 * deletes one through it, it always names who sent it (the log's Person), a code already kept is
 * not kept again, it is kept even when a request is undone (ErrorLogEvent__e), and one person
 * keeps at most 50 an hour, so a loop of made-up codes can't fill the camp's storage. Its answer
 * is "Kept <code> for support." alone: it is about no season (API-1.173).
 */
@RestResource(urlMapping='/v1/keep_support_code')
global with sharing class AgentKeepSupportCode implements AgentRequest.SeasonlessChange {
  @HttpPost
  global static void post() {
    AgentRequest.answer(new AgentKeepSupportCode());
  }

  public Set<String> fields() {
    return new Set<String>{ 'code', 'detail' };
  }

  public String run(Map<String, Object> body) {
    Object code = body.get('code');
    Object detail = body.get('detail');
    if (
      !(code instanceof String) ||
      !ErrorCodes.isCode((String) code) ||
      !(detail == null || detail instanceof String)
    ) {
      throw new SchedulingException(
        'Not kept: a support code is six letters and digits, like K7Q-4MX, and its detail is text.'
      );
    }
    if (!ErrorCodes.keepFromConnector((String) code, (String) detail)) {
      throw new SchedulingException(
        'Not kept: Shoresh keeps at most 50 support codes an hour for one person, or Salesforce couldn\'t keep one just now.'
      );
    }
    return 'Kept ' + code + ' for support.';
  }
}
