import { SqlSyntaxError, tokenize, type Token } from './sql-tokenizer';

/**
 * Fast, readable rejection of queries that are not a single read. The guarantee that nothing is
 * written comes from the READ ONLY transaction (executor.ts); this guard adds what that
 * transaction does not stop: server file access, killing sessions, sleeping, locks, and
 * functions that open another connection or run SQL passed as text.
 */

export type GuardResult = { ok: true; sql: string; isExplain: boolean } | { ok: false; reason: string };

const READ_STATEMENTS = new Set(['select', 'with', 'table', 'values']);

const DENIED_FUNCTIONS = new Set([
  'pg_terminate_backend',
  'pg_cancel_backend',
  'pg_stat_file',
  'pg_reload_conf',
  'pg_rotate_logfile',
  'pg_promote',
  'pg_switch_wal',
  'pg_switch_xlog',
  'pg_create_restore_point',
  'pg_log_backend_memory_contexts',
  'pg_notify',
  'set_config',
  'lo_export',
  'lo_import',
  'connectby',
  // These run SQL given as a string, which the guard cannot see into.
  'ts_stat',
  'ts_rewrite',
  'xpath_table',
]);

const DENIED_PREFIXES = [
  'pg_sleep',
  'pg_read_',
  'pg_ls_',
  'pg_file_',
  'pg_advisory_',
  'pg_try_advisory_',
  'pg_stat_reset',
  'pg_stat_statements_reset',
  'pg_backup_',
  'pg_start_backup',
  'pg_stop_backup',
  'pg_wal_replay_',
  'pg_logical_',
  'pg_replication_',
  'pg_create_logical_replication_slot',
  'pg_create_physical_replication_slot',
  'pg_copy_logical_replication_slot',
  'pg_copy_physical_replication_slot',
  'pg_drop_replication_slot',
  'dblink',
  'crosstab',
  'query_to_xml',
  'cursor_to_xml',
];

const isDeniedFunction = (name: string) => DENIED_FUNCTIONS.has(name) || DENIED_PREFIXES.some((prefix) => name.startsWith(prefix));

const isWord = (token: Token | undefined, ...values: string[]) => token?.kind === 'word' && values.includes(token.value);
const isSymbol = (token: Token | undefined, value: string) => token?.kind === 'symbol' && token.value === value;
const isName = (token: Token | undefined) => token?.kind === 'word' || token?.kind === 'quotedIdentifier';

const deny = (reason: string): GuardResult => ({ ok: false, reason });

/** Index of the statement after EXPLAIN and its options. */
function afterExplain(tokens: Token[]): number {
  let i = 1;
  if (isSymbol(tokens[i], '(')) {
    while (i < tokens.length && !isSymbol(tokens[i], ')')) i++;
    return i + 1;
  }
  while (isWord(tokens[i], 'analyze', 'analyse', 'verbose')) i++;
  return i;
}

function hasBalancedParentheses(tokens: Token[]): boolean {
  let depth = 0;
  for (const token of tokens) {
    if (isSymbol(token, '(')) depth++;
    if (isSymbol(token, ')') && --depth < 0) return false;
  }
  return depth === 0;
}

function findDeniedFunction(tokens: Token[]): string | null {
  const call = tokens.find((token, i) => isName(token) && isSymbol(tokens[i + 1], '(') && isDeniedFunction(token.value));
  return call?.value ?? null;
}

/** `AS (INSERT INTO ...`: a write inside WITH. Matches the statement form, not a column of that name. */
function findWritingCte(tokens: Token[]): string | null {
  for (let i = 2; i < tokens.length; i++) {
    if (!isSymbol(tokens[i - 1], '(') || !isWord(tokens[i - 2], 'as', 'materialized')) continue;
    const next = tokens[i + 1];
    const isWrite =
      (isWord(tokens[i], 'insert', 'merge') && isWord(next, 'into')) ||
      (isWord(tokens[i], 'delete') && isWord(next, 'from')) ||
      (isWord(tokens[i], 'update') && tokens.slice(i + 1, i + 9).some((token) => isWord(token, 'set')));
    if (isWrite) return tokens[i].value.toUpperCase();
  }
  return null;
}

/** On success, `sql` is the statement without its trailing semicolon. */
export function guardQuery(source: string): GuardResult {
  let tokens: Token[];
  try {
    tokens = tokenize(source);
  } catch (error) {
    if (error instanceof SqlSyntaxError) return deny(`the query could not be parsed (${error.message})`);
    throw error;
  }

  let sql = source;
  const semicolon = tokens.findIndex((token) => isSymbol(token, ';'));
  if (semicolon !== -1) {
    if (tokens.slice(semicolon).some((token) => !isSymbol(token, ';'))) return deny('only one statement is allowed');
    sql = source.slice(0, tokens[semicolon].start);
    tokens = tokens.slice(0, semicolon);
  }

  const isExplain = isWord(tokens[0], 'explain');
  const statement = tokens[isExplain ? afterExplain(tokens) : 0];
  if (!statement) return deny('the query is empty');
  // "(SELECT ...) UNION ..." is valid too, but one accepted form keeps the rule simple.
  if (!isWord(statement, ...READ_STATEMENTS)) {
    return deny('only read-only SELECT, WITH, TABLE, VALUES and EXPLAIN statements are allowed');
  }
  if (!hasBalancedParentheses(tokens)) return deny('parentheses are not balanced');

  const write = findWritingCte(tokens);
  if (write) return deny(`${write} is not allowed inside WITH`);
  const denied = findDeniedFunction(tokens);
  if (denied) return deny(`the function ${denied}() is not allowed`);
  return { ok: true, sql, isExplain };
}
