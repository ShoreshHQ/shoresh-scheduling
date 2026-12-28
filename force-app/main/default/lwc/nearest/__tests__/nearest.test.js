import { nearest } from "c/nearest";

const place = (left, top) => {
  const one = document.createElement("div");
  one.getBoundingClientRect = () => ({
    left,
    top,
    right: left + 100,
    bottom: top + 40
  });
  return one;
};
const [a, b, below] = [place(0, 0), place(108, 0), place(0, 48)];
const box = document.createElement("div");
const at = (clientX, clientY) =>
  nearest({ clientX, clientY }, [a, b, below], box);

// CORE-6.41
it("is the nearer of two places, across or down, and none farther off than the gap", () => {
  box.style.columnGap = "8px";
  expect(at(102, 20)).toBe(a);
  expect(at(106, 20)).toBe(b);
  expect(at(50, 42)).toBe(a);
  expect(at(50, 46)).toBe(below);
  expect(at(217, 20)).toBeNull();
  box.style.columnGap = "";
  expect(at(102, 20)).toBeNull();
});
