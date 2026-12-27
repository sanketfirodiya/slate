import { readFileSync } from "node:fs";
import { join } from "node:path";

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

function readTokens(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  if (start === -1) throw new Error(`No ${selector} block in globals.css`);
  const block = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map((match) => [
      match[1],
      match[2],
    ]),
  );
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((offset) => {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const SURFACES = ["background", "sidebar", "accent", "selected"];
const INPUT_SURFACES = ["background", "sidebar", "accent"];
const TEXT = [
  "foreground",
  "muted-foreground",
  "link",
  "destructive",
  "in-progress",
  "urgent",
];
const FILLS = ["primary", "destructive"];

test("contrast matches known WCAG values", () => {
  expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
  expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
});

describe.each([
  ["light", ":root"],
  ["dark", ".dark"],
])("%s theme", (_theme, selector) => {
  const tokens = readTokens(selector);

  function ratio(a: string, b: string): number {
    if (!tokens[a] || !tokens[b]) {
      throw new Error(`Missing hex token --${a} or --${b} in ${selector}`);
    }
    return contrast(tokens[a], tokens[b]);
  }

  // WCAG 1.4.3: normal-size text.
  test.each(TEXT.flatMap((text) => SURFACES.map((s) => [text, s])))(
    "%s text on %s is at least 4.5:1",
    (text, surface) => {
      expect(ratio(text, surface)).toBeGreaterThanOrEqual(4.5);
    },
  );

  test.each(FILLS)("text on the %s fill is at least 4.5:1", (fill) => {
    expect(ratio(`${fill}-foreground`, fill)).toBeGreaterThanOrEqual(4.5);
  });

  // WCAG 1.4.11: focus indicators and control boundaries.
  test.each(SURFACES)("focus ring on %s is at least 3:1", (surface) => {
    expect(ratio("ring", surface)).toBeGreaterThanOrEqual(3);
  });

  // Selected rows never contain inputs, so that surface is not covered here.
  test.each(INPUT_SURFACES)("input border on %s is at least 3:1", (surface) => {
    expect(ratio("input", surface)).toBeGreaterThanOrEqual(3);
  });
});
