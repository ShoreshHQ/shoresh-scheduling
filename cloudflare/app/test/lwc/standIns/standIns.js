import { LightningElement, track } from "lwc";

/** Every lightning-* the first screens didn't need, used as a screen uses them (stand-ins.test.ts). */
export default class StandIns extends LightningElement {
  @track options = [
    { label: "Last week", value: "a" },
    { label: "A version", value: "b" },
    { label: "Another version", value: "c" }
  ];
  boxes = ["c", "gone"];
  dot = null;
  off = false;

  connectedCallback() {
    window.heard = [];
    window.turnOff = (off) => (this.off = off);
    window.part = (id) => this.template.querySelector(`[data-id="${id}"]`);
  }
  hear(event) {
    const { type, detail, currentTarget } = event;
    window.heard.push(
      [currentTarget.dataset.id, type, JSON.stringify(detail?.value)]
        .filter(Boolean)
        .join(" ")
    );
  }
}
