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
});
