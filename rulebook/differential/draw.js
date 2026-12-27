/**
 * The seeded draws a camp or a week is made from (seatCamps.js, checkWeeks.js): the same seed
 * always draws the same things, so a failure names its seed.
 */
import { mulberry32 } from "../../force-app/main/default/lwc/engine/random";

export class Draw {
  constructor(seed) {
    this.r = mulberry32(Math.imul(seed, 0x9e3779b9) >>> 0);
  }
  f() {
    return this.r();
  }
  chance(p) {
    return this.r() < p;
  }
  below(n) {
    return Math.min(Math.floor(this.r() * n), Math.max(n - 1, 0));
  }
  pick(list) {
    return list.length ? list[this.below(list.length)] : undefined;
  }
  /** Sets the field, or now and then (p) null, or leaves it out. */
  maybe(row, field, value, p) {
    if (this.chance(p)) {
      if (this.chance(0.5)) {
        row[field] = null;
      }
    } else {
      row[field] = value;
    }
  }
}
