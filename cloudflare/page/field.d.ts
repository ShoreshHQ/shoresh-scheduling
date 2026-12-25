/** The living dot field's arithmetic, which is today's own file (force-app, dotField/field.js). */
declare module "*/dotField/field.js" {
  export interface Dots {
    readonly x: Float32Array;
    readonly y: Float32Array;
    readonly fade: Float32Array;
    readonly count: number;
  }
  export interface Rect {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
  }
  export type Colour = readonly number[];
  export const REST_FALLBACK: Colour;
  export const GLOW_FALLBACK: Colour;
  export const REACH: number;
  export const FADE_STEPS: number;
  export const DOT: {
    readonly restAlpha: number;
    readonly warmAlpha: number;
    readonly restRadius: number;
    readonly warmRadius: number;
    readonly glowShare: number;
  };
  export function layoutDots(
    width: number,
    height: number,
    clear?: readonly Rect[]
  ): Dots;
  export function warm(
    heat: Float32Array,
    dots: Dots,
    x: number,
    y: number
  ): boolean;
  export function settle(heat: Float32Array, seconds: number): boolean;
  export function rgb(hex: string): Colour | null;
  export function dotColour(
    rest: Colour,
    glow: Colour,
    warmth: number
  ): number[];
}
