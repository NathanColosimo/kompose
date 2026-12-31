/**
 * React Native has no CSS color-mix(), so calendar tints are mixed here, in
 * Oklab like the web's `event-surface` utility.
 */

type Rgb = [number, number, number];

const HEX_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/iu;
const HSL_PATTERN =
  /^hsl\(\s*(?<hue>[\d.]+)[\s,]+(?<saturation>[\d.]+)%[\s,]+(?<lightness>[\d.]+)%\s*\)$/iu;

function parseHex(hex: string): Rgb {
  const digits =
    hex.length === 4
      ? hex
          .slice(1)
          .split("")
          .map((digit) => digit + digit)
          .join("")
      : hex.slice(1);
  const channel = (start: number) =>
    Number.parseInt(digits.slice(start, start + 2), 16) / 255;
  return [channel(0), channel(2), channel(4)];
}

function parseHsl(hue: number, saturation: number, lightness: number): Rgb {
  const s = saturation / 100;
  const l = lightness / 100;
  const k = (n: number) => (n + hue / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) =>
    l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [channel(0), channel(8), channel(4)];
}

/** Parses "#rgb", "#rrggbb", or "hsl(h, s%, l%)"; null for anything else. */
function parseColor(color: string): Rgb | null {
  const value = color.trim();
  if (HEX_PATTERN.test(value)) {
    return parseHex(value);
  }
  const hsl = HSL_PATTERN.exec(value);
  if (hsl) {
    return parseHsl(Number(hsl[1]), Number(hsl[2]), Number(hsl[3]));
  }
  return null;
}

const toLinear = (c: number) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const fromLinear = (c: number) =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;

function toOklab([r, g, b]: Rgb): Rgb {
  const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)];
  const l = Math.cbrt(
    0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb
  );
  const m = Math.cbrt(
    0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb
  );
  const s = Math.cbrt(
    0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb
  );
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** As an rgb() string. */
function fromOklab([lightness, a, b]: Rgb): string {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb: Rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const [red, green, blue] = rgb.map((c) =>
    Math.round(Math.min(1, Math.max(0, fromLinear(c))) * 255)
  );
  return `rgb(${red}, ${green}, ${blue})`;
}

/** A hex color's hue in the strength of the web's `--tag-ink` on paper. */
export function inkColor(hex: string): string {
  const [, a, b] = toOklab(parseHex(hex));
  const hue = Math.atan2(b, a);
  return fromOklab([0.5, 0.11 * Math.cos(hue), 0.11 * Math.sin(hue)]);
}

/** The color made dark, as the web's `event-surface` does. */
export function darkColor(color: string, lightness: number): string {
  const [l, a, b] = toOklab(parseColor(color) ?? [0, 0, 0]);
  const strength = Math.min(1.3, 0.055 / Math.hypot(a, b));
  return fromOklab([l * lightness, a * strength, b * strength]);
}

/**
 * `amount` of `color` over `base`, as an rgb() string. Falls back to `base`
 * when either color can't be parsed.
 */
export function mixColor(color: string, base: string, amount: number): string {
  const top = parseColor(color);
  const bottom = parseColor(base);
  if (!(top && bottom)) {
    return base;
  }
  const over = toOklab(top);
  const under = toOklab(bottom);
  const mixed = (channel: 0 | 1 | 2) =>
    over[channel] * amount + under[channel] * (1 - amount);
  return fromOklab([mixed(0), mixed(1), mixed(2)]);
}

/** Fade through the same hue. A fade to `transparent` passes through grey. */
export function hslWithOpacity(color: string, opacity = 0) {
  return color.replace("hsl(", "hsla(").replace(")", `, ${opacity})`);
}
