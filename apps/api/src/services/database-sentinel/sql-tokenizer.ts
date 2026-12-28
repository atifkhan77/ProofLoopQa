/**
 * Minimal PostgreSQL lexer: just enough to tell code apart from strings, quoted identifiers and
 * comments, following the server's own rules (scan.l) so that nothing can hide in between.
 */

export type TokenKind = 'word' | 'quotedIdentifier' | 'string' | 'number' | 'symbol';

export interface Token {
  kind: TokenKind;
  /** Lower-cased for words, unescaped for quoted identifiers, one character for symbols. */
  value: string;
  /** Offset of the first character in the source. */
  start: number;
}

export class SqlSyntaxError extends Error {}

const WHITESPACE = /[ \t\n\r\f\v]/;
// The server treats every non-ASCII character as part of an identifier (including U+00A0).
const WORD = /[A-Za-z_\u0080-\uffff][A-Za-z0-9_$\u0080-\uffff]*/y;
const NUMBER = /[0-9][0-9.]*/y;
const DOLLAR_TAG = /\$(?:[A-Za-z_\u0080-\uffff][A-Za-z0-9_\u0080-\uffff]*)?\$/y;

function matchAt(pattern: RegExp, sql: string, at: number): string | null {
  pattern.lastIndex = at;
  return pattern.exec(sql)?.[0] ?? null;
}

function endOfLineComment(sql: string, start: number): number {
  let i = start + 2;
  while (i < sql.length && sql[i] !== '\n' && sql[i] !== '\r') i++;
  return i;
}

/** Block comments nest in PostgreSQL. */
function endOfBlockComment(sql: string, start: number): number {
  let depth = 1;
  let i = start + 2;
  while (i < sql.length) {
    const pair = sql.slice(i, i + 2);
    if (pair === '/*') depth++;
    if (pair === '*/') depth--;
    i += pair === '/*' || pair === '*/' ? 2 : 1;
    if (depth === 0) return i;
  }
  throw new SqlSyntaxError('unterminated comment');
}

/** Position after the closing quote. Doubled quotes are literal; backslashes escape only in E'' strings. */
function endOfQuoted(sql: string, open: number, backslashEscapes: boolean): number {
  const quote = sql[open];
  let i = open + 1;
  while (i < sql.length) {
    if (backslashEscapes && sql[i] === '\\') i += 2;
    else if (sql[i] !== quote) i++;
    else if (sql[i + 1] === quote) i += 2;
    else return i + 1;
  }
  throw new SqlSyntaxError(quote === '"' ? 'unterminated quoted identifier' : 'unterminated string');
}

function endOfDollarString(sql: string, start: number, tag: string): number {
  const close = sql.indexOf(tag, start + tag.length);
  if (close === -1) throw new SqlSyntaxError('unterminated dollar-quoted string');
  return close + tag.length;
}

/** End of the whitespace or comment starting at `i`, or `i` when there is none. */
function skipBlank(sql: string, i: number): number {
  if (WHITESPACE.test(sql[i])) return i + 1;
  if (sql.startsWith('--', i)) return endOfLineComment(sql, i);
  if (sql.startsWith('/*', i)) return endOfBlockComment(sql, i);
  return i;
}

export function tokenize(sql: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let lastEnd = 0;
  let lastWasEscapeString = false;

  const push = (kind: TokenKind, value: string, end: number) => {
    tokens.push({ kind, value, start: i });
    lastWasEscapeString = false;
    i = end;
    lastEnd = end;
  };

  while (i < sql.length) {
    const afterBlank = skipBlank(sql, i);
    if (afterBlank !== i) {
      i = afterBlank;
      continue;
    }

    const char = sql[i];
    if (char === '\0') throw new SqlSyntaxError('null character');

    if (char === "'") {
      // 'a' <newline> 'b' is one string, and it keeps the E'' escape rules of its first part.
      const escapes: boolean = lastWasEscapeString && /[\n\r]/.test(sql.slice(lastEnd, i));
      push('string', '', endOfQuoted(sql, i, escapes));
      lastWasEscapeString = escapes;
      continue;
    }
    if (/^e'/i.test(sql.slice(i, i + 2))) {
      push('string', '', endOfQuoted(sql, i + 1, true));
      lastWasEscapeString = true;
      continue;
    }
    if (/^u&"/i.test(sql.slice(i, i + 3))) {
      // U&"\0070g_sleep" spells a name this lexer would have to decode to check.
      throw new SqlSyntaxError('Unicode-escaped identifiers are not supported');
    }
    if (char === '"') {
      const end = endOfQuoted(sql, i, false);
      push('quotedIdentifier', sql.slice(i + 1, end - 1).replace(/""/g, '"'), end);
      continue;
    }
    const tag = char === '$' ? matchAt(DOLLAR_TAG, sql, i) : null;
    if (tag) {
      push('string', '', endOfDollarString(sql, i, tag));
      continue;
    }
    const word = matchAt(WORD, sql, i);
    if (word) {
      push('word', word.toLowerCase(), i + word.length);
      continue;
    }
    const number = matchAt(NUMBER, sql, i);
    if (number) {
      push('number', number, i + number.length);
      continue;
    }
    push('symbol', char, i + 1);
  }
  return tokens;
}
