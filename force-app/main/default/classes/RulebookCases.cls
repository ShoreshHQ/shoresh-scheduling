/**
 * What the rules areas' Apex tests share (rulebook/README.md, "A rules case"): each case read
 * from its text, and a reply compared with the case's, exactly: text by its every letter (Apex's
 * == on text ignores capitals), maps by their keys, lists in order. Test code only.
 */
@IsTest
public class RulebookCases {
  /** Each case, read. */
  public static List<Map<String, Object>> read(List<String> cases) {
    List<Map<String, Object>> result = new List<Map<String, Object>>();
    for (String text : cases) {
      result.add((Map<String, Object>) JSON.deserializeUntyped(text));
    }
    return result;
  }

  /** The text of each case of these calls, unread: a case's text names its call. */
  public static List<String> ofCalls(List<String> cases, Set<String> calls) {
    List<String> texts = new List<String>();
    for (String text : cases) {
      for (String call : calls) {
        if (text.contains('"call":"' + call + '"')) {
          texts.add(text);
        }
      }
    }
    return texts;
  }

  /** The slice-th run of size cases (from 0), as many as there are. */
  public static List<String> slice(
    List<String> texts,
    Integer slice,
    Integer size
  ) {
    List<String> result = new List<String>();
    for (
      Integer i = slice * size;
      i < Math.min(texts.size(), (slice + 1) * size);
      i++
    ) {
      result.add(texts[i]);
    }
    return result;
  }

  /** The case's list of text, as Apex text. */
  public static List<String> texts(Object raw) {
    List<String> result = new List<String>();
    for (Object item : (List<Object>) raw) {
      result.add((String) item);
    }
    return result;
  }

  /** Fails unless the reply got is exactly the case's. */
  public static void assertReply(Map<String, Object> testCase, Object got) {
    Object want = testCase.get('reply');
    Assert.isTrue(
      same(want, got),
      testCase.get('id') +
        ': want ' +
        JSON.serialize(want) +
        ', got ' +
        JSON.serialize(got)
    );
  }

  /** The same value: text exactly, maps by key, lists in order. */
  public static Boolean same(Object want, Object got) {
    if (want == null || got == null) {
      return want == null && got == null;
    }
    if (want instanceof String) {
      return got instanceof String && ((String) want).equals((String) got);
    }
    if (want instanceof Map<String, Object>) {
      return got instanceof Map<String, Object> &&
        sameMap((Map<String, Object>) want, (Map<String, Object>) got);
    }
    if (want instanceof List<Object>) {
      return got instanceof List<Object> &&
        sameList((List<Object>) want, (List<Object>) got);
    }
    return want == got;
  }

  private static Boolean sameMap(
    Map<String, Object> want,
    Map<String, Object> got
  ) {
    if (want.size() != got.size()) {
      return false;
    }
    for (String key : want.keySet()) {
      if (!got.containsKey(key) || !same(want.get(key), got.get(key))) {
        return false;
      }
    }
    return true;
  }

  private static Boolean sameList(List<Object> want, List<Object> got) {
    if (want.size() != got.size()) {
      return false;
    }
    for (Integer i = 0; i < want.size(); i++) {
      if (!same(want[i], got[i])) {
        return false;
      }
    }
    return true;
  }
}
