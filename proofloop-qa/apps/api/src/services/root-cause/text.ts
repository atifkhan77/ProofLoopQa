/** Longest line the rules look at. Together with the length limits below it bounds every pattern match. */
export const MAX_LINE_CHARS = 500;
const HEAD_SHARE = 0.25;

const ANSI_OSC = /\u001b\][^\u0007\u001b]{0,2000}(?:\u0007|\u001b\\)/g;
const ANSI_CSI = /\u001b\[[0-9;:?]{0,40}[@-~]/g;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Removes terminal formatting. Postgres JSON also refuses NUL characters. */
export const cleanTerminalText = (text: string): string =>
  text.replace(ANSI_OSC, '').replace(ANSI_CSI, '').replace(/\r\n?/g, '\n').replace(CONTROL, '');

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/** First `max` characters without splitting an emoji: Postgres JSON refuses half a character. */
export const cutEnd = (text: string, max: number): string => {
  if (text.length <= max) return text;
  return text.slice(0, max > 0 && isHighSurrogate(text.charCodeAt(max - 1)) ? max - 1 : max);
};

/** Last `max` characters. */
export const cutStart = (text: string, max: number): string => {
  if (text.length <= max) return text;
  const start = text.length - max;
  return text.slice(isLowSurrogate(text.charCodeAt(start)) ? start + 1 : start);
};

/** Keeps the start (setup) and the end (failures, summary) of a long text. */
export function keepEnds(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.floor(max * HEAD_SHARE);
  return `${cutEnd(text, head)}\n[...]\n${cutStart(text, max - head)}`;
}

export const toLines = (text: string): string[] => text.split('\n').map((line) => cutEnd(line, MAX_LINE_CHARS));
