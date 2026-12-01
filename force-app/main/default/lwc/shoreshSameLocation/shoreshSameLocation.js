import { LightningElement, api } from "lwc";

/**
 * "Same location?" (desktop src/screens/LocationsScreen.jsx, NearDuplicateGate): places whose
 * names differ only in capitals and spacing, one to keep. Each shows how many groups fit there
 * and how many activities happen there. The kept place starts as the one with the most
 * activities, then the one that fits the most (desktop locationMigrationReview.js
 * defaultWinner); groups that fit start at the most any of them fits. Merge moves everything to
 * the kept place and removes the others; Keep separate (or Escape) leaves them as they are.
 *
 * places: [{ id, name, fits, activities, order }] (order: its place in the Locations table, which
 * breaks a tie); terms: the camp's words; title: "Same location?" in
 * the camp's word; busy: a merge is being made; error: why the last Merge was refused.
 * Fires merge { keepId, otherIds, groupsThatFit } and close.
 */
const ORDINALS = ["first", "second", "third", "fourth", "fifth"];

/**
 * The place the question starts on: the most activities, then the most that fit (desktop
 * defaultWinner; blank fits none), then the first in the Locations table's order (order; else its
 * place in the list), whichever row's button opened it. The AI's read_same_locations says the same
 * (AgentSameLocations.keptByDefault), held to it by ShoreshRuleExamples' sameLocationKept. API-1.178.
 */
export function keptByDefault(places) {
  const orderOf = (place, i) => {
    return typeof place.order === "number" ? place.order : i;
  };
  let keep = null;
  let keptAt = 0;
  (places || []).forEach((place, i) => {
    const better =
      !keep ||
      place.activities > keep.activities ||
      (place.activities === keep.activities &&
        ((place.fits || 0) > (keep.fits || 0) ||
          ((place.fits || 0) === (keep.fits || 0) &&
            orderOf(place, i) < keptAt)));
    if (better) {
      keep = place;
      keptAt = orderOf(place, i);
    }
  });
  return keep;
}

export default class ShoreshSameLocation extends LightningElement {
  @api terms;
  @api title = "Same location?";
  @api busy = false;
  chosen;
  fits;
  _places = [];
  _error;
  focused = false;
  focusRefusal = false;

  @api
  get places() {
    return this._places;
  }
  set places(value) {
    const first = this._places.length === 0;
    this._places = value || [];
    // Shown again after a refusal: the director's choice and number stay if they still can.
    if (!this._places.some((place) => place.id === this.chosen)) {
      const best = keptByDefault(this._places);
      this.chosen = best ? best.id : null;
    }
    if (first) {
      this.fits = Math.max(1, ...this._places.map((p) => p.fits || 0));
    }
  }

  /** Why the last Merge was refused; the focus goes to it, inside the question. */
  @api
  get error() {
    return this._error;
  }
  set error(value) {
    this._error = value;
    this.focusRefusal = !!value;
  }

  get options() {
    const t = this.terms;
    const fits = this.fitsLabel;
    const activities = (n) => (n === 1 ? t.sIn("Activity") : t.pIn("Activity"));
    const labels = this._places.map((place) => {
      const fit = place.fits || place.fits === 0 ? place.fits : "—";
      const kind = place.kind ? ` (${place.kind})` : "";
      return `${place.name}${kind} · ${fits}: ${fit} · ${place.activities} ${activities(place.activities)} here`;
    });
    // Two choices never read the same (word walk W6): one still like another says which it is.
    return this._places.map((place, i) => ({
      value: place.id,
      label:
        labels.indexOf(labels[i]) === labels.lastIndexOf(labels[i])
          ? labels[i]
          : `${labels[i]} · ${ORDINALS[i] || `number ${i + 1}`} in the list`
    }));
  }

  /** "Which location to keep", in the camp's word. */
  get keepLabel() {
    return `Which ${this.terms.sIn("Location")} to keep`;
  }

  /** One word for the idea: the camp's "Groups that fit", in the list and on the number. */
  get fitsLabel() {
    return this.terms.s("GroupsThatFit");
  }

  /** The field's refusal names it and its limit (word walk W4). */
  get fitsWords() {
    const label = this.fitsLabel;
    return {
      low: `${label}: at least 1.`,
      whole: `${label}: a whole number.`,
      missing: `${label}: needed.`
    };
  }

  get mergeDisabled() {
    return this.busy ? "true" : "false";
  }

  renderedCallback() {
    if (!this.focused) {
      const first = this.template.querySelector('[data-id="keep"]');
      if (first) {
        first.focus();
        this.focused = true;
      }
    }
    if (this.focusRefusal) {
      const refusal = this.template.querySelector('[data-id="refusal"]');
      if (refusal) {
        this.focusRefusal = false;
        refusal.focus();
      }
    }
  }

  handleChoose(event) {
    this.chosen = event.detail.value;
  }

  handleFits(event) {
    const value = event.detail.value;
    this.fits = value === "" || value === null ? null : Number(value);
  }

  handleMerge() {
    // The buttons stay focusable while merging (aria-disabled), so focus never leaves the
    // question; a click then does nothing.
    if (this.busy) {
      return;
    }
    const input = this.template.querySelector('[data-id="fits"]');
    if (input && !input.reportValidity()) {
      return;
    }
    this.dispatchEvent(
      new CustomEvent("merge", {
        detail: {
          keepId: this.chosen,
          otherIds: this._places
            .map((p) => p.id)
            .filter((id) => id !== this.chosen),
          groupsThatFit: this.fits
        }
      })
    );
  }

  handleClose() {
    if (this.busy) {
      return;
    }
    this.dispatchEvent(new CustomEvent("close"));
  }

  /** Escape leaves the places as they are; Tab and Shift+Tab stay inside the question. */
  handleKeyDown(event) {
    if (event.key === "Escape") {
      this.handleClose();
      return;
    }
    if (event.key !== "Tab") {
      return;
    }
    const stops = [
      ...this.template.querySelectorAll(
        '[data-id="refusal"], lightning-radio-group, lightning-input, button'
      )
    ];
    const at = stops.indexOf(this.template.activeElement);
    const next = event.shiftKey
      ? (at - 1 + stops.length) % stops.length
      : (at + 1) % stops.length;
    event.preventDefault();
    stops[next].focus();
  }
}
