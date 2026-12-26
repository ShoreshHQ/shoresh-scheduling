/** How a screen's grid is laid out, in whole pixels, to lay one screen beside another. */
import type { Page } from "playwright-core";

/** A grid's measures under its bar: Clear is laid out as Generated Schedule is, gap by gap. */
export const measures = (
  page: Page,
  bar: string,
  parts: { week: string; label: string; cell: string; name: string }
): Promise<Record<string, string>> =>
  page.evaluate(
    ([barAt, at]) => {
      const all = (selector: string): Element[] => {
        const found: Element[] = [];
        const look = (root: ParentNode): void => {
          found.push(...root.querySelectorAll(selector));
          for (const one of root.querySelectorAll("*")) {
            if (one.shadowRoot) {
              look(one.shadowRoot);
            }
          }
        };
        look(document);
        return found.filter((one) => one.getClientRects().length > 0);
      };
      const first = (selector: string): Element => {
        const [one] = all(selector);
        if (one === undefined) {
          throw new Error(`Not there: ${selector}`);
        }
        return one;
      };
      const [week, label, cell, name, top] = [
        at.week,
        at.label,
        at.cell,
        at.name,
        barAt
      ].map((selector) => first(selector)) as [
        Element,
        Element,
        Element,
        Element,
        Element
      ];
      const box = (one: Element): DOMRect => one.getBoundingClientRect();
      const px = (n: number): string => String(Math.round(n));
      const type = (one: Element): string => {
        const { fontSize, fontWeight, color } = getComputedStyle(one);
        return `${fontSize} ${fontWeight} ${color}`;
      };
      const under = all(at.cell).find(
        (one) =>
          box(one).left === box(cell).left && box(one).top > box(cell).top
      );
      const { borderRadius, backgroundColor, boxShadow, padding } =
        getComputedStyle(cell);
      return {
        "edge to labels": px(box(label).left - box(top).left),
        "bar to weeks": px(box(week).top - box(top).bottom),
        "labels' width": px(box(label).width),
        "labels' inset": getComputedStyle(label).paddingLeft,
        "labels to cells": px(box(cell).left - box(label).right),
        "weeks' height": px(box(week).height),
        "weeks to the first row": px(box(label).top - box(week).bottom),
        "row to row": px(
          (under ? box(under).top : Number.NaN) - box(cell).bottom
        ),
        "row's height": px(box(cell).height),
        "cells to the edge": px(
          box(top).right -
            Math.max(...all(at.cell).map((one) => box(one).right))
        ),
        "week's words": type(week),
        "label's words": type(label),
        "cell's words": type(name),
        cell: [borderRadius, backgroundColor, boxShadow, padding].join(" | ")
      };
    },
    [bar, parts] as const
  );
