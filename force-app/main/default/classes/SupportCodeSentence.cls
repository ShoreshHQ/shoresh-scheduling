/**
 * A sentence that ends with a support code ("... For support: K7Q-4MX.", CORE-6.15), cut to fit
 * where it is kept: the middle is cut, marked with an ellipsis, so the code that finds the detail
 * is never lost (CORE-6.24).
 */
public with sharing class SupportCodeSentence {
  private static final String SAID = ' For support: ';

  /** The sentence in at most most characters, its support code kept whole; as it is when it fits. */
  public static String shortened(String sentence, Integer most) {
    if (sentence == null || sentence.length() <= most) {
      return sentence;
    }
    String code = codeAtEnd(sentence);
    return sentence.left(most - code.length() - 1) + '…' + code;
  }

  /** " For support: K7Q-4MX." when the sentence ends with a code of Shoresh's shape, else ''. */
  private static String codeAtEnd(String sentence) {
    Integer at = sentence.lastIndexOf(SAID);
    if (at < 0) {
      return '';
    }
    String code = sentence.substring(at);
    return ErrorCodes.isCode(code.removeStart(SAID).removeEnd('.')) ? code : '';
  }
}
