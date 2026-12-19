const HEX6_RE = /^#[0-9a-fA-F]{6}$/;

// Palette definitions can use HSL or opaque HSLA, but editor marks and stored colors require HEX.
function paletteHex(color: string) {
  if (HEX6_RE.test(color)) return color.toUpperCase();
  const match = /^hsla?\(([\d.]+),\s*([\d.]+)%,\s*([\d.]+)%(?:,\s*1(?:\.0+)?)?\)$/.exec(color);
  if (!match) throw new Error('잘못된 팔레트 색상 ' + color);
  const [, hue, saturation, lightness] = match.map(Number);
  const v = lightness + (saturation * Math.min(lightness, 100 - lightness)) / 100;
  return hsvToHex({ h: hue, s: v ? 200 * (1 - lightness / v) : 0, v });
}
const light = [
  'hsl(356, 86%, 83%)', // 빨강: 살짝 로즈/코랄 쪽으로
  'hsl(28, 88%, 80%)',  // 주황
  'hsl(48, 88%, 78%)',  // 노랑: 눈부심 방지 위해 L 살짝 하향
  'hsl(88, 74%, 79%)',  // 연두: 형광기 완화
  'hsl(150, 68%, 78%)', // 초록/민트
  'hsl(182, 74%, 79%)', // 청록
  'hsl(216, 86%, 83%)', // 파랑: 밝게 보정
  'hsl(264, 84%, 85%)', // 보라: 가장 어둡게 보이므로 L 상향
  'hsl(322, 82%, 84%)', // 분홍
  '#FFFFFF',
].map(paletteHex);

const muted = [
  'hsl(356, 32%, 52%)', // 빨강: 기존 40%보다 가독성 보강
  'hsl(26, 34%, 50%)',  // 주황
  'hsl(44, 34%, 49%)',  // 노랑: 올리브끼 방지 위해 따뜻한 쪽으로
  'hsl(88, 26%, 48%)',  // 연두
  'hsl(150, 28%, 48%)', // 초록
  'hsl(182, 34%, 52%)', // 청록
  'hsl(217, 38%, 59%)', // 파랑
  'hsl(264, 32%, 61%)', // 보라
  'hsl(322, 32%, 58%)', // 분홍
  'hsl(0, 0%, 73%)',
].map(paletteHex);

export const vivid = [
  'hsl(357, 94%, 60%)', // 빨강
  'hsl(29, 98%, 54%)',  // 주황
  'hsl(49, 98%, 51%)',  // 노랑
  'hsl(90, 72%, 47%)',  // 연두
  'hsl(152, 72%, 45%)', // 초록
  'hsl(182, 88%, 45%)', // 청록
  'hsl(218, 96%, 59%)', // 파랑
  'hsl(264, 94%, 63%)', // 보라
  'hsl(322, 84%, 56%)', // 분홍
  'hsl(0, 0%, 38%)',
].map(paletteHex);

const dark = [
  'hsl(352, 58%, 30%)', // 빨강: 버건디/자주 쪽으로 이동
  'hsl(24, 62%, 29%)',  // 주황: 따뜻한 브라운/테라코타
  'hsl(40, 62%, 27%)',  // 노랑: 칙칙한 올리브를 피해 머스터드로 이동
  'hsl(88, 48%, 25%)',  // 연두: 차분한 모스 그린
  'hsl(152, 52%, 24%)', // 초록: 딥 포레스트
  'hsl(184, 58%, 25%)', // 청록: 딥 틸
  'hsl(218, 62%, 32%)', // 파랑: 다크 배경에서 묻히지 않게 L 상향
  'hsl(264, 56%, 34%)', // 보라: L 상향
  'hsl(322, 54%, 31%)', // 분홍: 딥 플럼/마젠타
  'hsl(0, 0%, 15%)',
].map(paletteHex);
// const light = [
//   'hsl(0, 100%, 84%)',
//   'hsl(30, 100%, 79%)',
//   'hsl(50, 100%, 80%)',
//   'hsl(90, 100%, 83%)',
//   'hsl(150, 82%, 78%)',
//   'hsl(180, 100%, 78%)',
//   'hsl(217, 100%, 81%)',
//   'hsl(264, 100%, 84%)',
//   'hsl(320, 100%, 84%)',
//   '#FFFFFF',
// ].map(paletteHex);
// const muted = [
//   'hsl(0, 30%, 40%)',
//   'hsl(30, 30%, 40%)',
//   'hsl(50, 30%, 40%)',
//   'hsl(90, 30%, 40%)',
//   'hsl(150, 30%, 40%)',
//   'hsl(180, 34%, 54%)',
//   'hsl(217, 37%, 59%)',
//   'hsl(264, 31%, 60%)',
//   'hsl(320, 31%, 58%)',
//   'hsl(0, 0%, 73%)',
// ].map(paletteHex);
// export const vivid = [
//   'hsl(0, 80%, 60%)',
//   'hsl(30, 80%, 60%)',
//   'hsl(52, 80%, 60%)',
//   'hsl(90, 80%, 60%)',
//   'hsl(150, 80%, 60%)',
//   'hsl(180, 80%, 60%)',
//   'hsl(219, 80%, 60%)',
//   'hsl(264, 80%, 60%)',
//   'hsl(320, 80%, 60%)',
//   'hsl(0, 0%, 38%)',
// ].map(paletteHex);
// const dark = [
//   'hsl(0, 65%, 30%)',
//   'hsl(26, 65%, 30%)',
//   'hsl(52, 65%, 30%)',
//   'hsl(90, 65%, 30%)',
//   'hsl(150, 65%, 30%)',
//   'hsl(180, 65%, 30%)',
//   'hsl(219, 65%, 30%)',
//   'hsl(264, 65%, 30%)',
//   'hsl(320, 65%, 30%)',
//   'hsl(0, 0%, 15%)',
// ].map(paletteHex);
export const palette = [...light, ...muted, ...vivid, ...dark];

export const quickPalette = [
  vivid[0], vivid[1], vivid[2], vivid[4], vivid[5], vivid[6], vivid[7],
  light[9], vivid[9], dark[9],
];

export function recentColors(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const valid = values.filter((v) => typeof v === 'string' && HEX6_RE.test(v));
  return [...new Set(valid.map((v: string) => v.toUpperCase()))].slice(0, 8);
}

export type HSV = { h: number; s: number; v: number };
export function hexToRgb(hex: string) {
  const n = parseInt(resolvePickerColor(hex).slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

export function rgbToHex(rgb: number[]) {
  return (
    '#' +
    rgb
      .map((n) =>
        Math.round(Math.max(0, Math.min(255, n)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
      .toUpperCase()
  );
}

export function hexToHsv(hex: string, fallbackHue = 0): HSV {
  const [r, g, b] = hexToRgb(hex);
  const top = Math.max(r, g, b);
  const delta = top - Math.min(r, g, b);
  if (!delta) return { h: fallbackHue, s: 0, v: (top / 255) * 100 };
  const sector =
    top === r ? (g - b) / delta : top === g ? 2 + (b - r) / delta : 4 + (r - g) / delta;
  return { h: (sector * 60 + 360) % 360, s: (delta / top) * 100, v: (top / 255) * 100 };
}

export function hsvToHex({ h, s, v }: HSV) {
  const top = (v / 100) * 255;
  const chroma = (top * s) / 100;
  const sector = (h / 60) % 6;
  const mid = chroma * (1 - Math.abs((sector % 2) - 1));
  const rgb = [
    [chroma, mid, 0],
    [mid, chroma, 0],
    [0, chroma, mid],
    [0, mid, chroma],
    [mid, 0, chroma],
    [chroma, 0, mid],
  ][Math.floor(sector)];
  return rgbToHex(rgb.map((n) => n + top - chroma));
}

/**
 * 컬러코드 입력(#RRGGBB 또는 RRGGBB, 직접 입력/클립보드 붙여넣기 포함)에서
 * '#'과 공백을 제거하고 최대 6자리 대문자(Uppercase) 문자열로 정규화합니다.
 */
export function normalizeColorCodeInput(raw: string): string {
  return raw.replace(/[#\s]/g, '').slice(0, 6).toUpperCase();
}

/**
 * 저장된 색상 값('#RRGGBB' 등)에서 '#'을 제거한 대문자 표시용 코드를 반환합니다.
 */
export function formatColorCodeForInput(value: string): string {
  return value.replace(/#/g, '').toUpperCase();
}

/**
 * 입력된 코드 문자열을 저장용 대문자 색상 값('#RRGGBB' 또는 빈 문자열)으로 변환합니다.
 */
export function toStoredColorValue(rawCodeInput: string): string {
  const code = normalizeColorCodeInput(rawCodeInput);
  return code ? `#${code}` : '';
}

/**
 * 유효한 '#RRGGBB' 문자열이면 대문자로 반환하고, 아니면 기본 색상('#888888')을 반환합니다.
 */
export function resolvePickerColor(value: string, fallback = '#888888'): string {
  return HEX6_RE.test(value) ? value.toUpperCase() : fallback;
}

/**
 * 배경색('#RRGGBB')의 상대 휘도를 계산해 대비가 높은 '#' 글자색('#000000' 또는 '#ffffff')을 반환합니다.
 */
export function getContrastTextColor(hex: string): '#000000' | '#ffffff' {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return '#ffffff';
  const int = parseInt(match[1], 16);
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return lum > 0.179 ? '#000000' : '#ffffff';
}
