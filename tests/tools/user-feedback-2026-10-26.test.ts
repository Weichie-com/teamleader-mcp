import { describe, it, expect } from 'vitest';
import { TeamleaderClient } from '../../src/client/teamleader.js';
import { buildTasksListArgs, listTasks, createTask } from '../../src/tools/tasks.js';
import { listContacts } from '../../src/tools/contacts.js';
import { trackEmail } from '../../src/tools/email.js';
import { uploadFile } from '../../src/tools/files.js';
import { DEAL_SORT_FIELDS } from '../../src/tools/deals.js';
import { TOOLS } from '../../src/server.js';

/**
 * Regression tests for the user feedback of 26/10/2026. Each test records the
 * exact request sent to Teamleader. Any URL that is not explicitly stubbed
 * fails the test, so nothing reaches the network.
 */

const CONTACT_ID = 'f29abf48-337d-44b4-aad4-585f5277a456';
const DEAL_ID = '03ee0fdc-a78b-0d07-9876-235cf22c5915';
const USER_ID = '66abace2-62af-0836-a927-fe3f44b9b47b';

interface Recorded {
  url: string;
  init?: RequestInit;
  json?: Record<string, unknown>;
}

function recordingClient(stubs: Record<string, { status?: number; body?: unknown }>) {
  const calls: Recorded[] = [];
  const fetchFn = async (url: string, init?: RequestInit): Promise<Response> => {
    const stub = stubs[url];
    if (!stub) {
      throw new Error(`Stray request to ${url}`);
    }
    const json = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url, init, json });
    return new Response(stub.body === undefined ? null : JSON.stringify(stub.body), {
      status: stub.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  const client = new TeamleaderClient({ accessToken: 'test-token', fetch: fetchFn as unknown as typeof fetch });
  return { client, calls };
}

const API = 'https://api.focus.teamleader.eu';

function toolSchema(name: string) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`tool ${name} not registered`);
  return tool.inputSchema as { properties: Record<string, { enum?: string[] }>; required?: string[] };
}

describe('1. tasks.list filters on completion and due date', () => {
  it('maps completed and due range onto the documented filter keys', async () => {
    const { client, calls } = recordingClient({ [`${API}/tasks.list`]: { body: { data: [] } } });
    const { filter, page, sort } = buildTasksListArgs({
      completed: true,
      due_from: '2026-10-01',
      due_by: '2026-10-31',
      assignee_id: USER_ID,
      sort_by: 'due_on',
      sort_order: 'desc',
    });
    await listTasks(client, filter, page, sort);

    expect(calls[0].json).toEqual({
      filter: { completed: true, due_from: '2026-10-01', due_by: '2026-10-31', user_id: USER_ID },
      sort: [{ field: 'due_on', order: 'desc' }],
    });
  });

  it('keeps the old argument names working', () => {
    expect(buildTasksListArgs({ status: 'done', due_date_before: '2026-11-01', due_date_after: '2026-10-01' }).filter).toEqual({
      completed: true,
      due_by: '2026-11-01',
      due_from: '2026-10-01',
    });
    expect(buildTasksListArgs({ status: 'to_do' }).filter).toEqual({ completed: false });
  });

  it('still sends the customer filter', () => {
    expect(buildTasksListArgs({ customer_type: 'contact', customer_id: CONTACT_ID }).filter).toEqual({
      customer: { type: 'contact', id: CONTACT_ID },
    });
  });

  it('rejects statuses and sort fields Teamleader does not know instead of ignoring them', () => {
    expect(() => buildTasksListArgs({ status: 'in_progress' })).toThrow(/only open or completed/);
    expect(() => buildTasksListArgs({ sort_by: 'title' })).toThrow(/created_at, due_on/);
  });

  it('advertises only real filters in the tool schema', () => {
    const props = toolSchema('teamleader_tasks_list').properties;
    expect(props.completed).toBeDefined();
    expect(props.due_from).toBeDefined();
    expect(props.due_by).toBeDefined();
    expect(props.status.enum).toEqual(['to_do', 'done']);
    expect(props.sort_by.enum).toEqual(['created_at', 'due_on']);
  });
});

describe('2a. contacts.list email filter', () => {
  it('sends filter.email as an object with type primary', async () => {
    const { client, calls } = recordingClient({ [`${API}/contacts.list`]: { body: { data: [] } } });
    await listContacts(client, { email: 'info@piedpiper.eu' }, undefined, [{ field: 'updated_at', order: 'desc' }]);

    expect(calls[0].json).toEqual({
      filter: { email: { type: 'primary', email: 'info@piedpiper.eu' } },
      sort: [{ field: 'updated_at', order: 'desc' }],
    });
  });
});

describe('2b. emailTracking.create payload', () => {
  it('sends subject as the linked entity, title and content', async () => {
    const { client, calls } = recordingClient({
      [`${API}/emailTracking.create`]: { status: 201, body: { data: { type: 'emailTracking', id: 'x' } } },
    });
    await trackEmail(client, {
      subject: 'Offerte website',
      body: '<p>Hallo</p>',
      from: 'sales@weichie.com',
      to: ['info@piedpiper.eu'],
      sent_at: '2026-10-26T10:00:00+01:00',
      subject_type: 'deal',
      subject_id: DEAL_ID,
    });

    expect(calls[0].json).toEqual({
      subject: { type: 'deal', id: DEAL_ID },
      title: 'Offerte website',
      content: '<p>From: sales@weichie.com<br>To: info@piedpiper.eu<br>Sent: 2026-10-26T10:00:00+01:00</p><p>Hallo</p>',
    });
    expect(calls[0].json).not.toHaveProperty('linked_subject');
  });

  it('only requires body and the linked entity', () => {
    expect(toolSchema('teamleader_email_track').required).toEqual(['body', 'subject_type', 'subject_id']);
  });
});

describe('3. tasks.create linked to a deal', () => {
  it('passes deal_id next to the customer', async () => {
    const { client, calls } = recordingClient({
      [`${API}/tasks.create`]: { status: 201, body: { data: { type: 'task', id: 'x' } } },
    });
    await createTask(client, {
      title: 'Follow up offerte',
      due_on: '2026-10-30',
      customer: { type: 'contact', id: CONTACT_ID },
      deal_id: DEAL_ID,
      estimated_duration: { unit: 'min', value: 30 },
    });

    expect(calls[0].json).toEqual({
      title: 'Follow up offerte',
      due_on: '2026-10-30',
      customer: { type: 'contact', id: CONTACT_ID },
      deal_id: DEAL_ID,
      estimated_duration: { unit: 'min', value: 30 },
    });
  });

  it('exposes deal_id on the tool', () => {
    expect(toolSchema('teamleader_task_create').properties.deal_id).toBeDefined();
  });
});

describe('4. files.upload to a deal', () => {
  const LOCATION = 'https://files.teamleader.eu/upload/66726166a';
  const pdf = Buffer.from('%PDF-1.4 test');

  it('requests an upload location and posts the raw bytes there', async () => {
    const { client, calls } = recordingClient({
      [`${API}/files.upload`]: { body: { data: { location: LOCATION, expires_at: '2026-10-26T12:00:00+00:00' } } },
      [LOCATION]: { status: 204 },
    });
    const result = await uploadFile(client, {
      name: 'Offerte 2026-042.pdf',
      subject_type: 'deal',
      subject_id: DEAL_ID,
      folder: 'Offertes',
      content_base64: pdf.toString('base64'),
    });

    expect(calls[0].json).toEqual({
      name: 'Offerte 2026-042.pdf',
      subject: { type: 'deal', id: DEAL_ID },
      folder: 'Offertes',
    });
    expect(calls[1].url).toBe(LOCATION);
    expect(calls[1].init?.method).toBe('POST');
    expect(Buffer.from(calls[1].init?.body as Uint8Array).toString()).toBe('%PDF-1.4 test');
    expect(result).toEqual({ name: 'Offerte 2026-042.pdf', subject: { type: 'deal', id: DEAL_ID }, size: pdf.length });
  });

  it('refuses an upload location outside teamleader.eu', async () => {
    const { client, calls } = recordingClient({
      [`${API}/files.upload`]: { body: { data: { location: 'https://evil.example.com/upload', expires_at: '' } } },
    });
    await expect(
      uploadFile(client, { name: 'a.pdf', subject_type: 'deal', subject_id: DEAL_ID, content_base64: pdf.toString('base64') })
    ).rejects.toThrow(/unexpected location host/);
    expect(calls).toHaveLength(1);
  });

  it('rejects invalid base64 before calling Teamleader', async () => {
    const { client, calls } = recordingClient({});
    await expect(
      uploadFile(client, { name: 'a.pdf', subject_type: 'deal', subject_id: DEAL_ID, content_base64: 'not base64!' })
    ).rejects.toThrow(/valid base64/);
    expect(calls).toHaveLength(0);
  });

  it('is registered as a tool', () => {
    expect(toolSchema('teamleader_file_upload').properties.subject_type.enum).toContain('deal');
  });
});

describe('5. deals.list sort fields', () => {
  it('only offers the sort fields Teamleader accepts', () => {
    expect([...DEAL_SORT_FIELDS]).toEqual(['created_at', 'weighted_value']);
    expect(toolSchema('teamleader_deals_list').properties.sort_by.enum).toEqual(['created_at', 'weighted_value']);
    expect(toolSchema('teamleader_deals_list').properties.updated_since).toBeDefined();
  });
});
