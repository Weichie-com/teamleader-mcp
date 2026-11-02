import { describe, it, expect } from 'vitest';
import { guardSql } from '../../src/sql/guard.js';

const ok = (q: string) => expect(guardSql(q).ok, q).toBe(true);
const no = (q: string) => expect(guardSql(q).ok, q).toBe(false);

describe('SQL guard', () => {
  it('accepts plain SELECT and WITH queries', () => {
    ok('SELECT * FROM deals');
    ok('select name, count(*) from companies group by name;');
    ok('WITH won AS (SELECT * FROM deals WHERE status = \'won\') SELECT count(*) FROM won');
    ok('(SELECT 1) UNION ALL (SELECT 2)');
    ok("SELECT raw->>'website' FROM companies WHERE name ILIKE '%delete%'");
    ok('SELECT "update" FROM t -- drop table x');
  });

  it('rejects data modification and DDL', () => {
    for (const q of [
      'INSERT INTO deals VALUES (1)',
      'UPDATE deals SET title = 1',
      'DELETE FROM deals',
      'TRUNCATE deals',
      'DROP TABLE deals',
      'CREATE TABLE x (id int)',
      'ALTER TABLE deals ADD c int',
      'GRANT SELECT ON deals TO public',
      'WITH x AS (DELETE FROM deals RETURNING *) SELECT * FROM x',
      'WITH x AS (UPDATE deals SET title = 1 RETURNING *) SELECT * FROM x',
      'SELECT * INTO newtable FROM deals',
      'SELECT * FROM deals FOR UPDATE',
      'COPY deals TO \'/tmp/x\'',
      'SET statement_timeout = 0',
      'EXPLAIN ANALYZE DELETE FROM deals',
      'CALL do_something()',
    ]) no(q);
  });

  it('rejects multiple statements', () => {
    no('SELECT 1; SELECT 2');
    no('SELECT 1; DROP TABLE deals');
    no('SELECT 1;; ');
    no('SELECT 1 /* x */ ; DELETE FROM deals');
  });

  it('is not fooled by comments or quoting', () => {
    no('SELECT 1 /* ; */; DELETE FROM deals');
    no("SELECT $$x$$; DELETE FROM deals");
    no('SELECT 1 /* unterminated');
    no("SELECT 'unterminated");
  });

  it('rejects dangerous functions and system catalogs', () => {
    for (const q of [
      "SELECT pg_read_file('/etc/passwd')",
      "SELECT pg_read_binary_file('/etc/passwd')",
      "SELECT * FROM pg_ls_dir('.')",
      'SELECT pg_sleep(100)',
      'SELECT PG_SLEEP (100)',
      "SELECT lo_import('/etc/passwd')",
      "SELECT dblink('host=evil', 'select 1')",
      "SELECT set_config('search_path', 'public', false)",
      "SELECT current_setting('data_directory')",
      "SELECT query_to_xml('select 1', true, true, '')",
      'SELECT * FROM pg_catalog.pg_authid',
      'SELECT * FROM information_schema.tables',
    ]) no(q);
  });

  it('rejects empty and non-string input', () => {
    no('');
    no('   ');
    expect(guardSql(undefined).ok).toBe(false);
    expect(guardSql(42).ok).toBe(false);
  });

  it('strips a single trailing semicolon', () => {
    const r = guardSql('SELECT 1;  ');
    expect(r).toEqual({ ok: true, sql: 'SELECT 1' });
  });

  // Regression tests for the review of 2026-11-02 (quinn#36).
  it('treats a backslash as a plain character in standard strings (no desync)', () => {
    no("SELECT '\\' ) q; COMMIT; SET SESSION statement_timeout=0; SET SESSION default_transaction_read_only=off; SELECT * FROM (SELECT 1 --'");
    no("SELECT '\\'; SELECT pg_sleep(100) --'");
    ok("SELECT 'C:\\temp\\' AS path");
    ok("SELECT name FROM companies WHERE name LIKE '%\\%'");
  });

  it('honours backslash escapes only in E strings', () => {
    ok("SELECT E'it\\'s' AS s");
    ok("SELECT E'\\'; DELETE FROM deals --'"); // one literal for Postgres too
    no("SELECT E'\\\\'; DELETE FROM deals --'"); // E'\\' ends the literal
    no("SELECT e'x\\' ; SELECT 1");
  });

  it('rejects quoted function names', () => {
    for (const q of [
      'SELECT "pg_sleep"(1)',
      'SELECT "PG_SLEEP"(1)',
      "SELECT \"set_config\"('default_transaction_read_only', 'off', false)",
      "SELECT \"current_setting\"('data_directory')",
      "SELECT \"pg_read_file\"('/etc/passwd')",
      "SELECT \"dblink\"('host=x', 'select 1')",
      'SELECT "lo_import"(1)',
      'SELECT * FROM "pg_catalog"."pg_authid"',
      'SELECT "version"()',
      'SELECT U&"pg\\005fsleep"(1)',
    ]) no(q);
  });

  it('rejects schema-qualified and comment-split function calls', () => {
    for (const q of [
      'SELECT pg_catalog.pg_sleep(1)',
      'SELECT "pg_catalog".pg_sleep(1)',
      'SELECT pg_catalog."pg_sleep"(1)',
      'SELECT pg_catalog.lower(\'x\')',
      'SELECT tl_mirror.count(*)',
      'SELECT pg_sleep /* x */ (1)',
      'SELECT pg_sleep\n(1)',
      'SELECT * FROM pg_database',
      'SELECT rolname FROM pg_roles',
    ]) no(q);
  });

  it('rejects functions that are not on the allowlist', () => {
    no("SELECT txid_current()");
    no("SELECT inet_server_addr()");
    no("SELECT some_unknown_function(1)");
    no("SELECT xmlparse(document '<a/>')");
    no('SHOW ALL');
  });

  it('accepts normal analytics SQL', () => {
    for (const q of [
      "SELECT date_trunc('month', created_at) AS m, count(*), sum(value) FROM deals GROUP BY 1 ORDER BY 1",
      "SELECT extract(year FROM created_at)::int AS y, avg(value)::numeric(10,2) FROM deals GROUP BY 1",
      'SELECT title, rank() OVER (PARTITION BY phase_id ORDER BY value DESC) FROM deals',
      'SELECT lag(value) OVER (ORDER BY created_at), lead(value, 2) OVER w FROM deals WINDOW w AS (ORDER BY id)',
      'SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY value) FROM deals',
      "SELECT count(*) FILTER (WHERE status = 'won') FROM deals",
      "SELECT string_agg(name, ', ' ORDER BY name) FROM companies",
      "SELECT coalesce(nullif(trim(lower(name)), ''), 'n/a') FROM companies",
      "SELECT split_part(email, '@', 2), left(name, 3), right(name, 2) FROM contacts",
      "SELECT jsonb_array_elements(raw->'custom_fields')->>'value' FROM companies",
      'SELECT g.n FROM generate_series(1, 12) AS g(n)',
      'WITH monthly(m, total) AS (SELECT 1, 2) SELECT * FROM monthly',
      'WITH x AS MATERIALIZED (SELECT 1) SELECT * FROM x',
      "SELECT CAST(value AS numeric(12, 2)), name::varchar(20) FROM deals",
      "SELECT * FROM deals d LEFT JOIN companies c ON (c.id = d.customer_id) WHERE d.id IN (SELECT id FROM deals) AND EXISTS (SELECT 1)",
      "SELECT now() - interval '30 days', age(now(), created_at), current_date FROM deals",
      'SELECT "update", "Name" AS col FROM t',
    ]) ok(q);
  });

  it('points to AS for a column alias list without it', () => {
    const r = guardSql('SELECT * FROM generate_series(1, 3) g(n)');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/AS g\(\.\.\.\)/);
  });

  // Regression tests for the re-review of 2026-11-02 (quinn#42).
  it('ends a line comment at CR as Postgres does', () => {
    no("SELECT 1 AS a --\r, set_config('statement_timeout','0',false) AS s");
    no("SELECT 1 AS a --\r, current_setting('server_version')");
    no("SELECT 1 AS a --\r, (SELECT string_agg(datname, ',') FROM pg_database)");
    no("SELECT 1 --\r; DELETE FROM deals");
    ok('SELECT 1 AS a --\r\nFROM deals');
    ok('SELECT name\rFROM companies');
  });

  it('uses the exact Postgres whitespace set', () => {
    ok('SELECT\f1,\t2\r\nFROM deals');
    // A non-breaking space is an identifier character for Postgres, not whitespace.
    no('SELECT 1 ; DELETE FROM deals');
  });

  it('applies the name checks after a dot (attribute notation)', () => {
    no('SELECT c.pg_column_size FROM companies c');
    no('SELECT c."pg_column_size" FROM companies c');
    no('SELECT c.set_config FROM companies c');
    no('SELECT c.current_setting FROM companies c');
    no('SELECT c.dblink FROM companies c');
    ok('SELECT c.version, c.name FROM companies c');
  });

  it('checks the denylist before the column-definition exemption', () => {
    no("SELECT * FROM dblink('host=x', 'select 1') AS (a int)");
    no("SELECT * FROM dblink('host=x', 'select 1') AS t(a int)");
    ok('WITH won(id) AS (SELECT id FROM deals) SELECT * FROM won');
  });

  it('treats MATERIALIZED as CTE syntax only in name AS [NOT] MATERIALIZED (', () => {
    // quinn#43 nit 1: a column alias named materialized must not switch off the function check
    no("SELECT set_config('statement_timeout','0',false) AS materialized");
    no("SELECT current_setting('server_version') AS materialized");
    no("SELECT query_to_xml('select datname from pg_database', true, false, '') AS materialized");
    // not on the denylist, not on the allowlist: still refused
    no("SELECT current_database() AS materialized");
    no("SELECT has_table_privilege('deals', 'select') AS not");
    no("SELECT current_database() AS materialized (SELECT 1)");
    no('SELECT materialized(1)');
    no("SELECT * FROM deals, current_database() AS materialized (x)");
    no("WITH x AS (SELECT 1) SELECT current_database() AS materialized");
    no("WITH x AS (SELECT 1), y AS (SELECT current_database() AS materialized) SELECT * FROM y");
    no("WITH current_database(a) AS NOT MATERIALIZED (SELECT 1) SELECT current_database() AS materialized");
    ok('WITH x AS MATERIALIZED (SELECT 1) SELECT * FROM x');
    ok('WITH x AS NOT MATERIALIZED (SELECT 1) SELECT * FROM x');
    ok('WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r WHERE n < 3), m(a) AS MATERIALIZED (SELECT 2) SELECT * FROM r, m');
    ok('SELECT x FROM (WITH t(v) AS NOT MATERIALIZED (SELECT 1) SELECT v AS materialized FROM t) AS s(x)');
    ok('SELECT count(*) AS materialized FROM deals');
    ok('SELECT n FROM generate_series(1, 3) AS materialized(n)');
  });
});
