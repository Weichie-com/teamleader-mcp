/**
 * SQL guard for the teamleader_sql tool.
 *
 * Defence in depth only. The primary gates are the database itself: a
 * read-only role with SELECT on the mirror schema and nothing else, a
 * READ ONLY transaction, a statement timeout, and execution through the
 * extended query protocol (which refuses more than one statement server
 * side). This guard rejects the obvious abuse early, with a message the
 * model can act on:
 *
 * - exactly one statement (a single trailing semicolon is tolerated)
 * - it must start with SELECT or WITH
 * - no data-modifying or DDL keywords anywhere (also inside a CTE)
 * - no SELECT ... INTO, no locking clauses
 * - only allowlisted functions (aggregates, window, date, string, math,
 *   json and array functions); everything else, quoted or schema-qualified,
 *   is rejected
 * - no system catalogs
 *
 * The query is tokenized the way Postgres does it with
 * standard_conforming_strings = on (the tool forces that setting per
 * transaction): a backslash is an escape only inside E'...' strings. Quoted
 * identifiers are unquoted and lowercased before any name check, so
 * "pg_sleep"(1) is the same as pg_sleep(1).
 */

export type GuardResult = { ok: true; sql: string } | { ok: false; reason: string };

type Token =
  | { kind: 'word'; value: string } // unquoted identifier or keyword, lowercased
  | { kind: 'qident'; value: string } // "quoted identifier", unquoted, lowercased
  | { kind: 'string' }
  | { kind: 'number' }
  | { kind: 'param' }
  | { kind: 'punct'; value: string };

const FORBIDDEN_KEYWORDS = new Set([
  'insert', 'update', 'delete', 'merge', 'upsert', 'truncate',
  'create', 'alter', 'drop',
  'grant', 'revoke', 'reassign',
  'copy', 'into', 'call', 'do', 'execute', 'prepare', 'deallocate',
  'lock', 'vacuum', 'analyze', 'analyse', 'cluster', 'reindex', 'refresh',
  'set', 'reset', 'listen', 'notify', 'unlisten', 'load', 'discard',
  'begin', 'commit', 'rollback', 'savepoint', 'release', 'checkpoint',
  'import', 'show', 'explain',
]);

/** Keywords that may be followed by "(" without being a function call. */
const PAREN_KEYWORDS = new Set([
  'select', 'with', 'recursive', 'as', 'from', 'join', 'lateral', 'on', 'using', 'where',
  'and', 'or', 'not', 'in', 'exists', 'any', 'all', 'some', 'values', 'over', 'filter', 'group', 'by',
  'partition', 'order', 'having', 'when', 'then', 'else', 'case', 'union', 'intersect', 'except',
  'between', 'is', 'like', 'ilike', 'similar', 'to', 'distinct', 'limit', 'offset', 'fetch', 'row',
  'array', 'sets', 'rollup', 'cube', 'escape', 'at', 'zone', 'of', 'only', 'return', 'returning',
  'for', 'window', 'interval', 'collate', 'asc', 'desc', 'nulls', 'first', 'last',
]);

/**
 * Functions (and type names that take a modifier) the tool accepts. Names
 * are matched after unquoting, lowercasing and stripping any schema prefix.
 */
const ALLOWED_FUNCTIONS = new Set([
  // aggregates
  'count', 'sum', 'avg', 'min', 'max', 'array_agg', 'string_agg', 'json_agg', 'jsonb_agg',
  'json_object_agg', 'jsonb_object_agg', 'bool_and', 'bool_or', 'every', 'bit_and', 'bit_or',
  'stddev', 'stddev_pop', 'stddev_samp', 'variance', 'var_pop', 'var_samp', 'corr', 'covar_pop',
  'covar_samp', 'regr_slope', 'regr_intercept', 'regr_r2', 'regr_count', 'percentile_cont',
  'percentile_disc', 'mode', 'grouping', 'any_value',
  // window
  'row_number', 'rank', 'dense_rank', 'percent_rank', 'cume_dist', 'ntile', 'lag', 'lead',
  'first_value', 'last_value', 'nth_value',
  // conditional
  'coalesce', 'nullif', 'greatest', 'least', 'cast',
  // date and time
  'now', 'date_trunc', 'date_part', 'date_bin', 'extract', 'age', 'make_date', 'make_time',
  'make_timestamp', 'make_timestamptz', 'make_interval', 'to_char', 'to_date', 'to_timestamp',
  'to_number', 'justify_days', 'justify_hours', 'justify_interval', 'isfinite', 'clock_timestamp',
  'statement_timestamp', 'transaction_timestamp', 'timezone', 'overlaps',
  // string
  'lower', 'upper', 'initcap', 'length', 'char_length', 'character_length', 'octet_length',
  'bit_length', 'substring', 'substr', 'position', 'strpos', 'trim', 'btrim', 'ltrim', 'rtrim',
  'concat', 'concat_ws', 'replace', 'translate', 'split_part', 'left', 'right', 'lpad', 'rpad',
  'repeat', 'reverse', 'overlay', 'starts_with', 'format', 'quote_literal', 'quote_ident',
  'quote_nullable', 'md5', 'ascii', 'chr', 'regexp_replace', 'regexp_match', 'regexp_matches',
  'regexp_like', 'regexp_count', 'regexp_instr', 'regexp_substr', 'regexp_split_to_array',
  'regexp_split_to_table', 'string_to_array', 'string_to_table', 'unaccent', 'normalize',
  'to_hex', 'encode', 'decode',
  // math
  'abs', 'round', 'ceil', 'ceiling', 'floor', 'trunc', 'power', 'pow', 'sqrt', 'cbrt', 'exp', 'ln',
  'log', 'log10', 'mod', 'sign', 'div', 'width_bucket', 'random', 'pi', 'degrees', 'radians',
  'scale', 'gcd', 'lcm', 'factorial',
  // set-returning helpers
  'generate_series', 'unnest',
  // json
  'to_json', 'to_jsonb', 'row_to_json', 'array_to_json', 'json_build_object', 'jsonb_build_object',
  'json_build_array', 'jsonb_build_array', 'json_object', 'jsonb_object', 'json_array_elements',
  'jsonb_array_elements', 'json_array_elements_text', 'jsonb_array_elements_text', 'json_each',
  'jsonb_each', 'json_each_text', 'jsonb_each_text', 'json_object_keys', 'jsonb_object_keys',
  'json_extract_path', 'jsonb_extract_path', 'json_extract_path_text', 'jsonb_extract_path_text',
  'json_typeof', 'jsonb_typeof', 'json_array_length', 'jsonb_array_length', 'json_strip_nulls',
  'jsonb_strip_nulls', 'jsonb_pretty', 'jsonb_set', 'jsonb_insert', 'jsonb_path_query',
  'jsonb_path_query_array', 'jsonb_path_query_first', 'jsonb_path_exists', 'jsonb_path_match',
  'json_to_record', 'jsonb_to_record', 'json_to_recordset', 'jsonb_to_recordset',
  'json_populate_record', 'jsonb_populate_record',
  // arrays
  'array_length', 'array_to_string', 'array_position', 'array_positions', 'array_remove',
  'array_replace', 'array_append', 'array_prepend', 'array_cat', 'array_dims', 'array_lower',
  'array_upper', 'cardinality',
  // misc harmless
  'uuid', 'gen_random_uuid', 'num_nulls', 'num_nonnulls',
  // type names with a modifier, e.g. numeric(10,2) or ::varchar(20)
  'numeric', 'decimal', 'varchar', 'char', 'character', 'varying', 'bit', 'varbit', 'timestamp',
  'timestamptz', 'time', 'timetz', 'float',
]);

/** Explicit denylist, checked first so the error names the reason. */
const DENIED_FUNCTION = /^(pg_|lo_|dblink|set_config$|current_setting$|query_to_xml|table_to_xml|cursor_to_xml|schema_to_xml|database_to_xml|xpath|xml|txid_|inet_|version$)/;

const FORBIDDEN_SCHEMAS = /^(pg_catalog|information_schema|pg_toast|pg_temp[a-z0-9_]*)$/;

/**
 * Whitespace as the Postgres lexer defines it (scan.l: space = [ \t\n\r\f\v]).
 * Postgres 16 has no \v there and raises a syntax error on it, so skipping it here
 * can only make the guard accept a query Postgres refuses, never the reverse.
 */
const isSqlSpace = (c: string) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v';

const isIdentStart = (c: string) => /[A-Za-z_\u0080-￿]/.test(c);
const isIdentChar = (c: string) => /[A-Za-z0-9_$\u0080-￿]/.test(c);

/** Tokenize like Postgres with standard_conforming_strings = on. Throws on malformed input. */
export function tokenizeSql(sql: string): Token[] {
  const tokens: Token[] = [];
  const n = sql.length;
  let i = 0;

  const readQuoted = (quote: string, backslashEscapes: boolean): string => {
    // sql[i] is the opening quote
    let value = '';
    i++;
    for (;;) {
      if (i >= n) throw new Error(quote === '"' ? 'Unterminated quoted identifier.' : 'Unterminated string literal.');
      const ch = sql[i];
      if (backslashEscapes && ch === '\\') { value += sql.slice(i, i + 2); i += 2; continue; }
      if (ch === quote) {
        if (sql[i + 1] === quote) { value += quote; i += 2; continue; }
        i++;
        return value;
      }
      value += ch;
      i++;
    }
  };

  while (i < n) {
    const c = sql[i];
    const next = sql[i + 1];

    if (isSqlSpace(c)) { i++; continue; }

    if (c === '-' && next === '-') {
      // Postgres ends a line comment at \n or \r (scan.l: non_newline = [^\n\r]).
      while (i < n && sql[i] !== '\n' && sql[i] !== '\r') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      let depth = 0;
      while (i < n) {
        if (sql[i] === '/' && sql[i + 1] === '*') { depth++; i += 2; continue; }
        if (sql[i] === '*' && sql[i + 1] === '/') { depth--; i += 2; if (depth === 0) break; continue; }
        i++;
      }
      if (depth !== 0) throw new Error('Unterminated block comment.');
      continue;
    }

    // Prefixed literals: E'..' (backslash escapes), B'..', X'..', N'..', U&'..', U&".."
    if ((c === 'e' || c === 'E') && next === "'" && !isIdentChar(sql[i - 1] ?? ' ')) {
      i++;
      readQuoted("'", true);
      tokens.push({ kind: 'string' });
      continue;
    }
    if (/[bBxXnN]/.test(c) && next === "'" && !isIdentChar(sql[i - 1] ?? ' ')) {
      i++;
      readQuoted("'", false);
      tokens.push({ kind: 'string' });
      continue;
    }
    if ((c === 'u' || c === 'U') && next === '&' && !isIdentChar(sql[i - 1] ?? ' ')) {
      if (sql[i + 2] === '"') throw new Error('Unicode-escaped identifiers (U&"...") are not allowed.');
      if (sql[i + 2] === "'") {
        i += 2;
        readQuoted("'", false);
        tokens.push({ kind: 'string' });
        continue;
      }
    }

    if (c === "'") {
      readQuoted("'", false);
      tokens.push({ kind: 'string' });
      continue;
    }
    if (c === '"') {
      const value = readQuoted('"', false);
      if (value === '') throw new Error('Empty quoted identifier.');
      tokens.push({ kind: 'qident', value: value.toLowerCase() });
      continue;
    }
    if (c === '$') {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (m) {
        const tag = m[0];
        const end = sql.indexOf(tag, i + tag.length);
        if (end === -1) throw new Error('Unterminated dollar-quoted string.');
        i = end + tag.length;
        tokens.push({ kind: 'string' });
        continue;
      }
      const p = /^\$\d+/.exec(sql.slice(i));
      if (p) { i += p[0].length; tokens.push({ kind: 'param' }); continue; }
      throw new Error('Unexpected "$" in query.');
    }
    if (isIdentStart(c)) {
      let j = i + 1;
      while (j < n && isIdentChar(sql[j])) j++;
      tokens.push({ kind: 'word', value: sql.slice(i, j).toLowerCase() });
      i = j;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(next ?? ''))) {
      let j = i + 1;
      while (j < n && /[0-9a-zA-Z_.]/.test(sql[j])) {
        if ((sql[j] === 'e' || sql[j] === 'E') && /[+-]/.test(sql[j + 1] ?? '')) j++;
        j++;
      }
      tokens.push({ kind: 'number' });
      i = j;
      continue;
    }
    if (c === '\\') throw new Error('Backslash meta-commands are not allowed.');
    if (c === ':' && next === ':') { tokens.push({ kind: 'punct', value: '::' }); i += 2; continue; }
    tokens.push({ kind: 'punct', value: c });
    i++;
  }
  return tokens;
}

const isName = (t: Token | undefined): t is { kind: 'word' | 'qident'; value: string } =>
  !!t && (t.kind === 'word' || t.kind === 'qident');
const isPunct = (t: Token | undefined, v: string) => !!t && t.kind === 'punct' && t.value === v;

/**
 * Walk every WITH list and record the token positions that are CTE syntax:
 * the name of a CTE that has a column list (name(a, b) AS ...) and the
 * MATERIALIZED keyword in name AS [NOT] MATERIALIZED (. Only those positions
 * may skip the function check; anywhere else "name(" is a call and
 * "materialized" is just an identifier (e.g. a column alias).
 */
function cteSyntaxPositions(tokens: Token[]): Set<number> {
  const positions = new Set<number>();
  const isWord = (t: Token | undefined, v: string) => !!t && t.kind === 'word' && t.value === v;
  for (let w = 0; w < tokens.length; w++) {
    if (!isWord(tokens[w], 'with')) continue;
    let k = w + 1;
    if (isWord(tokens[k], 'recursive')) k++;
    for (;;) {
      // name [ (columns) ] AS [ [NOT] MATERIALIZED ] ( body )
      if (!isName(tokens[k])) break;
      const name = k;
      k++;
      let hasColumns = false;
      if (isPunct(tokens[k], '(')) {
        const close = matchingParen(tokens, k);
        if (close === -1) break;
        hasColumns = true;
        k = close + 1;
      }
      if (!isWord(tokens[k], 'as')) break;
      k++;
      let materialized = -1;
      if (isWord(tokens[k], 'not') && isWord(tokens[k + 1], 'materialized')) { materialized = k + 1; k += 2; }
      else if (isWord(tokens[k], 'materialized')) { materialized = k; k++; }
      if (!isPunct(tokens[k], '(')) break;
      const bodyClose = matchingParen(tokens, k);
      if (bodyClose === -1) break;
      if (hasColumns) positions.add(name);
      if (materialized !== -1) positions.add(materialized);
      k = bodyClose + 1;
      if (!isPunct(tokens[k], ',')) break;
      k++;
    }
  }
  return positions;
}

/** Index of the ")" matching the "(" at index open, or -1. */
function matchingParen(tokens: Token[], open: number): number {
  let depth = 0;
  for (let k = open; k < tokens.length; k++) {
    if (isPunct(tokens[k], '(')) depth++;
    else if (isPunct(tokens[k], ')')) { depth--; if (depth === 0) return k; }
  }
  return -1;
}

export function guardSql(input: unknown): GuardResult {
  if (typeof input !== 'string' || input.trim() === '') {
    return { ok: false, reason: 'Provide a single SELECT query in the "query" argument.' };
  }
  if (input.length > 20_000) {
    return { ok: false, reason: 'Query is too long (max 20,000 characters).' };
  }
  if (input.includes('\u0000')) {
    return { ok: false, reason: 'Query contains a NUL byte.' };
  }

  let tokens: Token[];
  try {
    tokens = tokenizeSql(input);
  } catch (e) {
    return { ok: false, reason: (e as Error).message };
  }

  // Strip one trailing semicolon from the token list and the text.
  let sql = input;
  if (isPunct(tokens.at(-1), ';')) {
    tokens = tokens.slice(0, -1);
    sql = sql.slice(0, sql.lastIndexOf(';'));
  }
  if (tokens.some((t) => isPunct(t, ';'))) {
    return { ok: false, reason: 'Only one statement per call is allowed (found a semicolon).' };
  }

  const first = tokens.find((t) => !isPunct(t, '('));
  const firstWord = first?.kind === 'word' ? first.value : undefined;
  if (firstWord !== 'select' && firstWord !== 'with') {
    return { ok: false, reason: 'Only SELECT queries (optionally starting with WITH) are allowed.' };
  }

  for (const t of tokens) {
    if (t.kind === 'word' && FORBIDDEN_KEYWORDS.has(t.value)) {
      return { ok: false, reason: `The keyword "${t.value.toUpperCase()}" is not allowed: this tool only reads.` };
    }
  }
  for (let k = 0; k + 1 < tokens.length; k++) {
    const a = tokens[k];
    const b = tokens[k + 1];
    if (a.kind === 'word' && a.value === 'for' && b.kind === 'word' && ['update', 'share', 'no', 'key'].includes(b.value)) {
      return { ok: false, reason: 'Locking clauses (FOR UPDATE / FOR SHARE) are not allowed.' };
    }
  }

  const cteSyntax = cteSyntaxPositions(tokens);

  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (!isName(t)) continue;

    // Schema references: name . something
    if (isPunct(tokens[k + 1], '.') && FORBIDDEN_SCHEMAS.test(t.value)) {
      return { ok: false, reason: 'System catalogs are not available. Use teamleader_sql_schema to see the tables.' };
    }
    if (t.value.startsWith('pg_')) {
      // pg_database, pg_roles, ... are reachable without a prefix via the search path.
      // Also after a dot: x.pg_column_size is attribute notation for pg_column_size(x).
      return { ok: false, reason: 'System catalogs are not available. Use teamleader_sql_schema to see the tables.' };
    }
    // Attribute notation x.f calls f(x), so denied functions are refused after a dot too.
    // "version" is exempt: it is a mirror column and version() takes no argument.
    if (isPunct(tokens[k - 1], '.') && t.value !== 'version' && DENIED_FUNCTION.test(t.value)) {
      return { ok: false, reason: `The function "${t.value}" is not allowed.` };
    }

    if (!isPunct(tokens[k + 1], '(')) continue;
    const prev = tokens[k - 1];

    // Unquoted keyword followed by "(" (IN (...), OVER (...), AS (...), ...)
    if (t.kind === 'word' && PAREN_KEYWORDS.has(t.value) && !isPunct(prev, '.')) continue;

    // The function name with any schema prefix stripped: the last part of a.b.c(.
    // Checked before the CTE exemption, so FROM dblink(...) AS (a int) is refused.
    const name = t.value;
    if (DENIED_FUNCTION.test(name)) {
      return { ok: false, reason: `The function "${name}" is not allowed.` };
    }

    // CTE syntax inside a WITH list: name(a, b) AS ( ... ) and AS [NOT] MATERIALIZED (
    if (cteSyntax.has(k)) continue;

    // Alias column list after AS: FROM generate_series(1, 3) AS g(n)
    if (prev?.kind === 'word' && prev.value === 'as') continue;
    if (!ALLOWED_FUNCTIONS.has(name)) {
      const hint = isName(prev) || isPunct(prev, ')')
        ? ` If this is a column alias list, write AS ${name}(...).`
        : '';
      return { ok: false, reason: `The function "${name}" is not allowed in this tool.${hint}` };
    }
    if (isPunct(prev, '.')) {
      // Schema-qualified call: only pg_catalog would make sense, and that is refused above.
      return { ok: false, reason: `Schema-qualified function calls are not allowed ("${name}").` };
    }
  }

  return { ok: true, sql: sql.trim() };
}
