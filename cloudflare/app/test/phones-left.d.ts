/**
 * The walks that still ask for a phone: bar-walk and the seats bar's two (tsconfig.phones-left.json).
 * Only they are typed with this. Once their phone cases are gone, delete this file and that one.
 */
import "./chrome.ts";

declare module "./chrome.ts" {
  interface WalkWidths {
    390: true;
    [width: number]: true;
  }
  interface WalkTouch {
    readonly phones: boolean;
  }
}
