// Synthetic shadow watches every <slot onslotchange> through one MutationObserver kept for the
// whole test file, and jsdom's observer holds each node it watches strongly (its node list), so
// each page with such a slot (shoreshDotField, drawn by Camp Setup's empty states and Roots)
// stayed in memory to the end of the file (review 2026-11-29). Here each slot gets its own
// observer, which goes with its page. Slot changes still reach the component as before: one
// slotchange per batch of changes to the slot's content. Tests only.
const watched = new WeakSet();

Object.defineProperty(HTMLSlotElement.prototype, "addEventListener", {
  configurable: true,
  writable: true,
  value(type, listener, options) {
    HTMLElement.prototype.addEventListener.call(this, type, listener, options);
    if (type === "slotchange" && !watched.has(this)) {
      watched.add(this);
      const slot = this;
      new MutationObserver(() =>
        slot.dispatchEvent(new CustomEvent("slotchange"))
      ).observe(slot, { childList: true });
    }
  }
});
