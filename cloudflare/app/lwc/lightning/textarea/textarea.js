import Input from "lightning/input";

/** Stands in for lightning-textarea: lightning-input's ways (change at every key, refusals), many lines. */
export default class Textarea extends Input {
  get field() {
    return this.template.querySelector("textarea");
  }
}
