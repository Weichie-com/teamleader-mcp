import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockMeetings, createMockFetch } from '../mocks/teamleader.js';
import {
  listMeetings,
  getMeetingInfo,
  scheduleMeeting,
  updateMeeting,
  completeMeeting,
  deleteMeeting,
  createMeetingReport,
} from '../../src/tools/meetings.js';
import { deleteCall } from '../../src/tools/calls.js';
import { deleteNote } from '../../src/tools/notes.js';
import { TeamleaderClient } from '../../src/client/teamleader.js';
import { createServer, TOOLS } from '../../src/server.js';
import { TOOL_SCOPES } from '../../src/scopes.js';

const MEETING_UUID = 'f29abf48-337d-44b4-aad4-585f5277a456';
const USER_UUID = 'b5094b3f-bb7a-4391-b01b-e709773f3509';
const CONTACT_UUID = '33333333-3333-3333-3333-333333333333';
const COMPANY_UUID = '22222222-2222-2222-2222-222222222222';
const PROJECT_UUID = 'bbbb772b-e7ad-46c5-935c-b0f6ef61d6bc';
const GROUP_UUID = '44444444-4444-4444-4444-444444444444';
const MILESTONE_UUID = 'bb8337d9-e669-4319-aa57-355ef6ff4f2d';
const DEAL_UUID = '66666666-6666-6666-6666-666666666666';

const base = {
  title: 'Kick-off',
  starts_at: '2026-12-04T10:00:00+01:00',
  ends_at: '2026-12-04T11:00:00+01:00',
  attendees: [{ type: 'user' as const, id: USER_UUID }],
};

describe('Meetings Tools', () => {
  let mockFetch: ReturnType<typeof vi.fn>;
  let client: TeamleaderClient;

  const lastBody = (endpoint: string) => {
    const call = mockFetch.mock.calls.filter(([url]) => String(url).endsWith(endpoint)).pop();
    return call ? JSON.parse((call[1] as RequestInit).body as string) : undefined;
  };

  beforeEach(() => {
    vi.resetAllMocks();
    mockFetch = vi.fn(createMockFetch({
      'meetings.list': mockMeetings.list,
      'meetings.info': mockMeetings.info,
      'meetings.schedule': mockMeetings.schedule,
      'meetings.update': {},
      'meetings.complete': {},
      'meetings.delete': {},
      'meetings.createReport': mockMeetings.createReport,
      'files.list': { data: [{ id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Afspraakverslag 2026-12-04 10u00 Test.pdf', mime_type: 'application/pdf', folder: 'Afspraakverslagen', size: 1000, updated_at: new Date().toISOString(), subject: null, uploaded_by: null }] },
      'calls.delete': {},
      'notes.delete': {},
    }));
    client = new TeamleaderClient({ accessToken: 'test-token', fetch: mockFetch as unknown as typeof fetch });
  });

  describe('teamleader_meetings_list', () => {
    it('lists meetings and sends filter, sort and includes', async () => {
      const result = await listMeetings(
        client,
        { employee_id: USER_UUID, start_date: '2026-12-01', end_date: '2026-12-31' },
        { sort: [{ field: 'scheduled_at', order: 'desc' }], include_tracked_time: true, page: { size: 50 } },
      );
      expect(result.data).toHaveLength(1);
      expect(result.data[0].title).toBe('Kick-off');
      expect(lastBody('meetings.list')).toEqual({
        filter: { employee_id: USER_UUID, start_date: '2026-12-01', end_date: '2026-12-31' },
        sort: [{ field: 'scheduled_at', order: 'desc' }],
        includes: 'tracked_time',
        page: { size: 50, number: 1 },
      });
    });

    it('sends an empty body without filters', async () => {
      await listMeetings(client);
      expect(lastBody('meetings.list')).toEqual({});
    });

    it('rejects milestone_id combined with group_id', async () => {
      await expect(listMeetings(client, { milestone_id: MILESTONE_UUID, group_id: GROUP_UUID })).rejects.toThrow(/group_id/);
    });

    it('rejects unknown filter keys', async () => {
      // @ts-expect-error unknown key
      await expect(listMeetings(client, { customer_id: COMPANY_UUID })).rejects.toThrow();
    });
  });

  describe('teamleader_meeting_info', () => {
    it('gets a meeting with tracked time', async () => {
      const result = await getMeetingInfo(client, MEETING_UUID, true);
      expect(result.data.id).toBe(MEETING_UUID);
      expect(lastBody('meetings.info')).toEqual({ id: MEETING_UUID, includes: 'tracked_time' });
    });

    it('throws on invalid uuid', async () => {
      await expect(getMeetingInfo(client, 'nope')).rejects.toThrow();
    });
  });

  describe('teamleader_meeting_schedule', () => {
    it('schedules a meeting with customer, project, group and location', async () => {
      const result = await scheduleMeeting(client, {
        ...base,
        attendees: [...base.attendees, { type: 'contact', id: CONTACT_UUID }],
        customer: { type: 'company', id: COMPANY_UUID },
        project_id: PROJECT_UUID,
        group_id: GROUP_UUID,
        deal_id: DEAL_UUID,
        location: {
          type: 'company',
          id: COMPANY_UUID,
          address: { line_1: 'Dok Noord 4', postal_code: '9000', city: 'Gent', country: 'BE' },
        },
      });
      expect(result.type).toBe('meeting');
      expect(lastBody('meetings.schedule').group_id).toBe(GROUP_UUID);
    });

    it('omits blank optional strings instead of sending them', async () => {
      await scheduleMeeting(client, {
        ...base,
        description: '',
        project_id: ' ',
        group_id: '',
        milestone_id: '',
        deal_id: '',
        work_order_id: '  ',
      });
      expect(lastBody('meetings.schedule')).toEqual(base);
    });

    it('requires at least one user attendee', async () => {
      await expect(
        scheduleMeeting(client, { ...base, attendees: [{ type: 'contact', id: CONTACT_UUID }] }),
      ).rejects.toThrow(/user attendee/);
    });

    it('rejects project_id together with milestone_id', async () => {
      await expect(
        scheduleMeeting(client, { ...base, project_id: PROJECT_UUID, milestone_id: MILESTONE_UUID }),
      ).rejects.toThrow(/mutually exclusive/);
    });

    it('rejects group_id without project_id', async () => {
      await expect(scheduleMeeting(client, { ...base, group_id: GROUP_UUID })).rejects.toThrow(/requires project_id/);
    });

    it('rejects a location id without an address', async () => {
      await expect(
        scheduleMeeting(client, { ...base, location: { type: 'company', id: COMPANY_UUID } }),
      ).rejects.toThrow(/address/);
    });

    it('requires title, starts_at, ends_at and attendees', async () => {
      // @ts-expect-error missing required fields
      await expect(scheduleMeeting(client, { title: 'x' })).rejects.toThrow();
    });
  });

  describe('teamleader_meeting_update', () => {
    it('updates a meeting and clears nullable links', async () => {
      await expect(
        updateMeeting(client, { id: MEETING_UUID, title: 'Moved', description: null, customer: null, deal_id: null }),
      ).resolves.toBeUndefined();
      expect(lastBody('meetings.update')).toEqual({
        id: MEETING_UUID, title: 'Moved', description: null, customer: null, deal_id: null,
      });
    });

    it('sends null instead of an empty description', async () => {
      await updateMeeting(client, { id: MEETING_UUID, description: '' });
      expect(lastBody('meetings.update')).toEqual({ id: MEETING_UUID, description: null });
    });

    it('turns blank or whitespace-only nullable fields into null', async () => {
      await updateMeeting(client, {
        id: MEETING_UUID,
        description: '   ',
        project_id: '',
        group_id: ' ',
        milestone_id: '',
        deal_id: '\t',
      });
      expect(lastBody('meetings.update')).toEqual({
        id: MEETING_UUID, description: null, project_id: null, group_id: null, milestone_id: null, deal_id: null,
      });
    });

    it('keeps a non-empty description as is', async () => {
      await updateMeeting(client, { id: MEETING_UUID, description: ' Agenda ' });
      expect(lastBody('meetings.update')).toEqual({ id: MEETING_UUID, description: ' Agenda ' });
    });

    it('rejects an attendee list without a user', async () => {
      await expect(
        updateMeeting(client, { id: MEETING_UUID, attendees: [{ type: 'contact', id: CONTACT_UUID }] }),
      ).rejects.toThrow(/user attendee/);
    });

    it('does not accept work_order_id (schedule only)', async () => {
      // @ts-expect-error work_order_id is not part of meetings.update
      await expect(updateMeeting(client, { id: MEETING_UUID, work_order_id: DEAL_UUID })).rejects.toThrow();
    });
  });

  describe('teamleader_meeting_complete / delete', () => {
    it('completes a meeting', async () => {
      await expect(completeMeeting(client, MEETING_UUID)).resolves.toBeUndefined();
      expect(lastBody('meetings.complete')).toEqual({ id: MEETING_UUID });
    });

    it('deletes a meeting', async () => {
      await expect(deleteMeeting(client, MEETING_UUID)).resolves.toBeUndefined();
      expect(lastBody('meetings.delete')).toEqual({ id: MEETING_UUID });
    });

    it('rejects invalid ids', async () => {
      await expect(completeMeeting(client, 'x')).rejects.toThrow();
      await expect(deleteMeeting(client, 'x')).rejects.toThrow();
    });
  });

  describe('teamleader_meeting_create_report', () => {
    it('creates a report attached to a deal', async () => {
      const result = await createMeetingReport(client, {
        id: MEETING_UUID,
        attach_to: { type: 'deal', id: DEAL_UUID },
        summary: 'Scope agreed',
      });
      expect(result.type).toBe('meetingReport');
      expect(lastBody('meetings.createReport')).toEqual({
        id: MEETING_UUID, attach_to: { type: 'deal', id: DEAL_UUID }, summary: 'Scope agreed',
      });
    });

    it('rejects an unsupported attach_to type', async () => {
      await expect(
        // @ts-expect-error project is not a valid attach_to type
        createMeetingReport(client, { id: MEETING_UUID, attach_to: { type: 'project', id: PROJECT_UUID } }),
      ).rejects.toThrow();
    });
  });

  describe('calls.delete and notes.delete', () => {
    it('deletes a call', async () => {
      await expect(deleteCall(client, MEETING_UUID)).resolves.toBeUndefined();
      expect(lastBody('calls.delete')).toEqual({ id: MEETING_UUID });
    });

    it('deletes a note', async () => {
      await expect(deleteNote(client, MEETING_UUID)).resolves.toBeUndefined();
      expect(lastBody('notes.delete')).toEqual({ id: MEETING_UUID });
    });
  });

  describe('server wiring', () => {
    const NEW_TOOLS = [
      'teamleader_meetings_list',
      'teamleader_meeting_info',
      'teamleader_meeting_schedule',
      'teamleader_meeting_update',
      'teamleader_meeting_complete',
      'teamleader_meeting_delete',
      'teamleader_meeting_create_report',
      'teamleader_call_delete',
      'teamleader_note_delete',
    ];

    it('lists every new tool with a scope tag', () => {
      const names = TOOLS.map((t) => t.name);
      for (const name of NEW_TOOLS) {
        expect(names, name).toContain(name);
        expect(TOOL_SCOPES[name], name).toBeDefined();
      }
      expect(TOOL_SCOPES.teamleader_meetings_list).toEqual({ group: 'time', mode: 'read' });
      expect(TOOL_SCOPES.teamleader_meeting_schedule).toEqual({ group: 'time', mode: 'write' });
      expect(TOOL_SCOPES.teamleader_call_delete).toEqual({ group: 'notes_calls', mode: 'write' });
    });

    const callTool = (name: string, args: Record<string, unknown>) =>
      (createServer(client) as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>> })
        ._requestHandlers.get('tools/call')!({ method: 'tools/call', params: { name, arguments: args } }, {});

    it('maps flat customer and attach_to args to the API shape', async () => {
      await callTool('teamleader_meeting_schedule', { ...base, customer_type: 'contact', customer_id: CONTACT_UUID });
      expect(lastBody('meetings.schedule').customer).toEqual({ type: 'contact', id: CONTACT_UUID });

      const created = await callTool('teamleader_meeting_create_report', { id: MEETING_UUID, attach_to_type: 'company', attach_to_id: COMPANY_UUID });
      expect(lastBody('meetings.createReport').attach_to).toEqual({ type: 'company', id: COMPANY_UUID });
      expect(JSON.parse(created.content[0].text)).toMatchObject({ file_id: 'aaaaaaaa-0000-4000-8000-000000000001', file_name: 'Afspraakverslag 2026-12-04 10u00 Test.pdf' });
      expect(lastBody('files.list').filter).toEqual({ subject: { type: 'company', id: COMPANY_UUID } });

      await callTool('teamleader_meeting_update', { id: MEETING_UUID, customer_id: null });
      expect(lastBody('meetings.update')).toEqual({ id: MEETING_UUID, customer: null });

      await callTool('teamleader_meetings_list', { group_id: GROUP_UUID, sort_order: 'desc' });
      // The list wrapper adds includes=pagination to every *.list call.
      expect(lastBody('meetings.list')).toEqual({
        filter: { group_id: GROUP_UUID },
        sort: [{ field: 'scheduled_at', order: 'desc' }],
        includes: 'pagination',
      });
    });

    it('clears fields when the update tool gets empty strings', async () => {
      await callTool('teamleader_meeting_update', {
        id: MEETING_UUID, description: '', customer_type: '', customer_id: '', deal_id: '', project_id: '', group_id: '', milestone_id: '',
      });
      expect(lastBody('meetings.update')).toEqual({
        id: MEETING_UUID, description: null, customer: null, deal_id: null, project_id: null, group_id: null, milestone_id: null,
      });

      await callTool('teamleader_meeting_update', { id: MEETING_UUID, customer_type: 'company', customer_id: ' ' });
      expect(lastBody('meetings.update')).toEqual({ id: MEETING_UUID, customer: null });
    });

    it('omits empty customer and description on the schedule tool', async () => {
      await callTool('teamleader_meeting_schedule', { ...base, description: '', customer_type: '', customer_id: '' });
      expect(lastBody('meetings.schedule')).toEqual(base);
    });

    it('refuses customer_type without customer_id before calling Teamleader', async () => {
      await expect(
        callTool('teamleader_meeting_schedule', { ...base, customer_type: 'contact' }),
      ).rejects.toThrow(/customer_type and customer_id/);
      expect(mockFetch.mock.calls.some(([url]) => String(url).endsWith('meetings.schedule'))).toBe(false);
    });
  });
});
