import { describe, it, expect } from 'vitest';
import { filterToolsByScopes, permits, toolMode, TOOL_SCOPES } from '../src/scopes.js';
import { TOOLS } from '../src/server.js';

describe('scope registry', () => {
  it('tags every tool exposed by the server', () => {
    // An untagged tool is denied by permits(), so it silently disappears from
    // tools/list for every OAuth client. Adding a tool means adding a tag.
    expect(TOOLS.length).toBeGreaterThan(100); // guard against a vacuous pass
    const untagged = TOOLS.map((t) => t.name).filter((name) => !(name in TOOL_SCOPES));
    expect(untagged).toEqual([]);
  });

  it('treats every tool as either read or write', () => {
    for (const [name, tag] of Object.entries(TOOL_SCOPES)) {
      expect(['read', 'write']).toContain(tag.mode);
      expect(['crm', 'billing', 'time', 'projects', 'notes_calls', 'custom_fields', 'files', 'admin', 'meta']).toContain(tag.group);
    }
  });
});

describe('permits()', () => {
  it('grants when the exact scope is present', () => {
    const result = permits(['tl:crm.read'], 'teamleader_deals_list');
    expect(result).toEqual({ ok: true });
  });

  it('denies when the matching scope is missing', () => {
    const result = permits(['tl:billing.read'], 'teamleader_deals_list');
    expect(result.ok).toBe(false);
    if (!result.ok && result.reason === 'missing_scope') {
      expect(result.needed).toBe('tl:crm.read');
    }
  });

  it('write implies read', () => {
    const result = permits(['tl:crm.write'], 'teamleader_deals_list');
    expect(result).toEqual({ ok: true });
  });

  it('read does NOT imply write', () => {
    const result = permits(['tl:crm.read'], 'teamleader_deal_create');
    expect(result.ok).toBe(false);
  });

  it('denies unknown tools', () => {
    const result = permits(['tl:crm.read', 'tl:crm.write'], 'teamleader_nonexistent');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('unknown_tool');
  });
});

describe('filterToolsByScopes()', () => {
  const tools = [
    { name: 'teamleader_deals_list' },        // crm.read
    { name: 'teamleader_deal_create' },       // crm.write
    { name: 'teamleader_invoice_book' },      // billing.write
    { name: 'teamleader_users_list' },        // admin.read
  ];

  it('filters by scope, including write→read inheritance', () => {
    const result = filterToolsByScopes(tools, ['tl:crm.read'], null);
    expect(result.map(t => t.name)).toEqual(['teamleader_deals_list']);
  });

  it('grants both read and write tools when write scope is present', () => {
    const result = filterToolsByScopes(tools, ['tl:crm.write'], null);
    expect(result.map(t => t.name).sort()).toEqual(['teamleader_deal_create', 'teamleader_deals_list']);
  });

  it('further restricts via tool allowlist', () => {
    const result = filterToolsByScopes(tools, ['tl:crm.write'], ['teamleader_deals_list']);
    expect(result.map(t => t.name)).toEqual(['teamleader_deals_list']);
  });

  it('combines scopes additively', () => {
    const result = filterToolsByScopes(tools, ['tl:crm.read', 'tl:admin.read'], null);
    expect(result.map(t => t.name).sort()).toEqual(['teamleader_deals_list', 'teamleader_users_list']);
  });
});

describe('toolMode()', () => {
  it('returns the mode for known tools', () => {
    expect(toolMode('teamleader_deals_list')).toBe('read');
    expect(toolMode('teamleader_deal_create')).toBe('write');
    expect(toolMode('teamleader_invoice_book')).toBe('write');
  });

  it('returns undefined for unknown tools', () => {
    expect(toolMode('teamleader_unknown')).toBeUndefined();
  });
});
