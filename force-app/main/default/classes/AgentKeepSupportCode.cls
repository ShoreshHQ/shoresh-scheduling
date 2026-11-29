/**
 * keep_support_code: the AI connector keeps a support code for a problem only it met (its own
 * working out, a script error), as a screen keeps its own through ErrorCodes.keepFromScreen
 * (docs/protocol/api.md API-1.166, CORE-6.15). Web address /v1/keep_support_code, POST
 * {code, detail}. No AI tool: the connector calls it itself, then says the code only when this
 * answered that it was kept. Any Shoresh Scheduler user may add a log; nobody reads, changes or
 * deletes one through it, it always names who sent it (the log's Person), a code already kept is
 * not kept again, and it is kept even when a request is undone (ErrorLogEvent__e).
 */
@RestResource(urlMapping='/v1/keep_support_code')
global with sharing class AgentKeepSupportCode implements AgentRequest.Change {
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
      !(detail == null || detail instanceof String) ||
      !ErrorCodes.keepFromConnector((String) code, (String) detail)
    ) {
      throw new ShoreshException(
        'Not kept: a support code is six letters and digits, like K7Q-4MX, and its detail is text.'
      );
    }
    return 'Kept ' + code + ' for support.';
  }
}
