/**
 * What is wrong with what is on the screen, by WCAG 2.2 AA: text under 4.5 to 1 against what is
 * behind it (1.4.3), a button or link under 24 by 24 (2.5.8) or without a name (4.1.2), the page
 * itself scrolling sideways (1.4.10), and an id used twice. The first page's own test has this
 * for buttons alone (page.test.ts); one of the two should go once both are merged.
 */
export const PROBLEMS = `(() => {
  const problems = [];
  const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  const over = (colours) => {
    canvas.clearRect(0, 0, 1, 1);
    for (const colour of colours) {
      canvas.fillStyle = colour;
      canvas.fillRect(0, 0, 1, 1);
    }
    return [...canvas.getImageData(0, 0, 1, 1).data];
  };
  const light = ([r, g, b]) => {
    const [x, y, z] = [r, g, b].map((v) => v / 255).map((v) =>
      v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * x + 0.7152 * y + 0.0722 * z;
  };
  const seen = (element) => element.checkVisibility({ visibilityProperty: true })
    && !element.closest(".assistive-text");
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const element = walker.currentNode.parentElement;
    if (walker.currentNode.data.trim() === "" || !seen(element)) continue;
    const behind = [];
    for (let at = element; at; at = at.parentElement) {
      behind.unshift(getComputedStyle(at).backgroundColor);
    }
    const back = ["white", ...behind];
    const [a, b] = [light(over(back)), light(over([...back, getComputedStyle(element).color]))];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 4.5) {
      problems.push(ratio.toFixed(2) + " to 1: " + walker.currentNode.data);
    }
  }
  for (const button of document.querySelectorAll("button, a[href]")) {
    if (!seen(button)) continue;
    const { width, height } = button.getBoundingClientRect();
    if (width < 24 || height < 24) problems.push("small: " + button.innerText);
    if ((button.ariaLabel ?? button.innerText).trim() === "") problems.push("a button with no name");
  }
  if (document.documentElement.scrollWidth > innerWidth) {
    problems.push("the page scrolls sideways: " + document.documentElement.scrollWidth);
  }
  const ids = [...document.querySelectorAll("[id]")].map(({ id }) => id);
  if (new Set(ids).size !== ids.length) problems.push("an id used twice");
  return [...new Set(problems)];
})()`;
