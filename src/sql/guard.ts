/**
 * SQL guard for the teamleader_sql tool.
 *
 * Defence in depth only. The primary gates are the database itself: a
 * read-only role with SELECT on the mirror schema and nothing else, a
 * READ ONLY transaction and a statement timeout. This guard rejects the
 * obvious abuse early, with a message the model can act on:
 *
 * - exactly one statement (a single trailing semicolon is tolerated)
 * - it must start with SELECT or WITH
 * - no data-modifying or DDL keywords anywhere (also inside a CTE)
 * - no SELECT ... INTO, no locking clauses
 * - no functions that read files, talk to other servers, sleep, or change
 *   session settings
 *
 * The scan runs on a copy of the query with string literals, quoted
 * identifiers and comments blanked out, so a keyword inside 'text' does not
 * trigger a false positive, and a keyword hidden in a comment cannot slip
 * through as something else.
 */

export type GuardResult = { ok: true; sql: string } | { ok: false; reason: string };

const FORBIDDEN_KEYWORDS = [
  'insert', 'update', 'delete', 'merge', 'upsert', 'truncate',
  'create', 'alter', 'drop',
  'grant', 'revoke', 'reassign',
  'copy', 'into', 'call', 'do', 'execute', 'prepare', 'deallocate',
  'lock', 'vacuum', 'analyze', 'analyse', 'cluster', 'reindex', 'refresh',
  'set', 'reset', 'listen', 'notify', 'unlisten', 'load', 'discard',
  'begin', 'commit', 'rollback', 'savepoint', 'release', 'checkpoint',
  'import',
];

const FORBIDDEN_FUNCTION_PATTERNS: RegExp[] = [
  /\bpg_[a-z0-9_]*\s*\(/i, // pg_read_file, pg_sleep, pg_ls_dir, pg_terminate_backend, ...
  /\blo_[a-z0-9_]*\s*\(/i, // large object import/export
  /\bdblink[a-z0-9_]*\s*\(/i,
  /\bset_config\s*\(/i,
  /\bcurrent_setting\s*\(/i,
  /\bquery_to_xml[a-z0-9_]*\s*\(/i,
  /\btable_to_xml[a-z0-9_]*\s*\(/i,
  /\bcursor_to_xml[a-z0-9_]*\s*\(/i,
  /\bxpath\s*\(/i,
  /\bfile_fdw\b/i,
];

const FORBIDDEN_SCHEMAS = /\b(pg_catalog|information_schema|pg_temp[a-z0-9_]*)\s*\./i;

/** Blank out string literals, dollar-quoted strings, quoted identifiers and comments. */
export function maskSql(sql: string): string {
  let out = '';
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i];
    const next = sql[i + 1];

    // -- line comment
    if (c === '-' && next === '-') {
      while (i < n && sql[i] !== '\n') { out += ' '; i++; }
      continue;
    }
    // /* block comment */ (Postgres allows nesting)
    if (c === '/' && next === '*') {
      let depth = 0;
      while (i < n) {
        if (sql[i] === '/' && sql[i + 1] === '*') { depth++; out += '  '; i += 2; continue; }
        if (sql[i] === '*' && sql[i + 1] === '/') { depth--; out += '  '; i += 2; if (depth === 0) break; continue; }
        out += ' '; i++;
      }
      if (depth !== 0) throw new Error('Unterminated block comment.');
      continue;
    }
    // 'string' or E'string' (backslash escapes are only legal in E strings,
    // but treating them as escapes everywhere errs on the safe side)
    if (c === "'") {
      out += "'"; i++;
      while (i < n) {
        if (sql[i] === '\\') { out += '  '; i += 2; continue; }
        if (sql[i] === "'" && sql[i + 1] === "'") { out += '  '; i += 2; continue; }
        if (sql[i] === "'") break;
        out += ' '; i++;
      }
      if (i >= n) throw new Error('Unterminated string literal.');
      out += "'"; i++;
      continue;
    }
    // "quoted identifier"
    if (c === '"') {
      out += '"'; i++;
      while (i < n) {
        if (sql[i] === '"' && sql[i + 1] === '"') { out += '  '; i += 2; continue; }
        if (sql[i] === '"') break;
        out += ' '; i++;
      }
      if (i >= n) throw new Error('Unterminated quoted identifier.');
      out += '"'; i++;
      continue;
    }
    // $tag$ dollar-quoted string $tag$
    if (c === '$') {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (m) {
        const tag = m[0];
        const end = sql.indexOf(tag, i + tag.length);
        if (end === -1) throw new Error('Unterminated dollar-quoted string.');
        out += "'" + ' '.repeat(end - i - tag.length) + ' '.repeat(tag.length * 2 - 2) + "'";
        i = end + tag.length;
        continue;
      }
    }
    out += c;
    i++;
  }
  return out;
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

  let masked: string;
  try {
    masked = maskSql(input);
  } catch (e) {
    return { ok: false, reason: (e as Error).message };
  }

  // Strip one trailing semicolon (plus whitespace) from both copies.
  let sql = input;
  const trailing = /;\s*$/.exec(masked);
  if (trailing) {
    masked = masked.slice(0, trailing.index);
    sql = sql.slice(0, trailing.index);
  }
  if (masked.includes(';')) {
    return { ok: false, reason: 'Only one statement per call is allowed (found a semicolon).' };
  }
  if (masked.includes('\\')) {
    return { ok: false, reason: 'Backslash meta-commands are not allowed.' };
  }

  const firstWord = /^\s*\(*\s*([a-z]+)/i.exec(masked)?.[1]?.toLowerCase();
  if (firstWord !== 'select' && firstWord !== 'with') {
    return { ok: false, reason: 'Only SELECT queries (optionally starting with WITH) are allowed.' };
  }

  const words = new Set((masked.toLowerCase().match(/[a-z_][a-z0-9_]*/g) ?? []));
  for (const kw of FORBIDDEN_KEYWORDS) {
    if (words.has(kw)) {
      return { ok: false, reason: `The keyword "${kw.toUpperCase()}" is not allowed: this tool only reads.` };
    }
  }
  if (/\bfor\s+(update|share|no\s+key\s+update|key\s+share)\b/i.test(masked)) {
    return { ok: false, reason: 'Locking clauses (FOR UPDATE / FOR SHARE) are not allowed.' };
  }
  for (const pattern of FORBIDDEN_FUNCTION_PATTERNS) {
    const m = pattern.exec(masked);
    if (m) {
      return { ok: false, reason: `The function "${m[0].replace(/\s*\($/, '')}" is not allowed.` };
    }
  }
  if (FORBIDDEN_SCHEMAS.test(masked)) {
    return { ok: false, reason: 'System catalogs are not available. Use teamleader_sql_schema to see the tables.' };
  }

  return { ok: true, sql: sql.trim() };
}
