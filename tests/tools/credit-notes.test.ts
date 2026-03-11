import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockCreditNotes, createMockFetch } from '../mocks/teamleader.js';
import {
  listCreditNotes,
  getCreditNoteInfo,
  createCreditNote,
  downloadCreditNote,
} from '../../src/tools/credit-notes.js';
import { TeamleaderClient } from '../../src/client/teamleader.js';

describe('Credit Notes Tools', () => {
  let mockFetch: ReturnType<typeof createMockFetch>;
  let client: TeamleaderClient;

  beforeEach(() => {
    vi.resetAllMocks();
    mockFetch = createMockFetch({
      'creditNotes.list': mockCreditNotes.list,
      'creditNotes.info': mockCreditNotes.info,
      'creditNotes.create': mockCreditNotes.create,
      'creditNotes.download': mockCreditNotes.download,
    });
    client = new TeamleaderClient({
      accessToken: 'test-token',
      fetch: mockFetch as unknown as typeof fetch,
    });
  });

  describe('teamleader_credit_notes_list', () => {
    it('should list all credit notes without filters', async () => {
      const result = await listCreditNotes(client, {});

      expect(result).toBeDefined();
      expect(result.data).toHaveLength(2);
      expect(result.data[0].id).toBe('credit-note-uuid-1');
      expect(result.data[1].id).toBe('credit-note-uuid-2');
    });

    it('should handle pagination metadata', async () => {
      const result = await listCreditNotes(client, {});

      expect(result.meta?.matches).toBe(2);
      expect(result.meta?.page.number).toBe(1);
    });

    it('should filter by status', async () => {
      const filteredMockFetch = createMockFetch({
        'creditNotes.list': {
          data: mockCreditNotes.list.data.filter(cn => cn.status === 'draft'),
          meta: { page: { size: 20, number: 1 }, matches: 1 },
        },
      });
      const filteredClient = new TeamleaderClient({
        accessToken: 'test-token',
        fetch: filteredMockFetch as unknown as typeof fetch,
      });

      const result = await listCreditNotes(filteredClient, { status: 'draft' });

      expect(result.data).toHaveLength(1);
      expect(result.data[0].status).toBe('draft');
    });

    it('should return credit note statuses', async () => {
      const result = await listCreditNotes(client, {});

      expect(result.data[0].status).toBe('draft');
      expect(result.data[1].status).toBe('booked');
    });

    it('should return total amounts', async () => {
      const result = await listCreditNotes(client, {});
      const creditNote = result.data[0];

      expect(creditNote.total.tax_exclusive.amount).toBe(500.00);
      expect(creditNote.total.tax_inclusive.amount).toBe(605.00);
      expect(creditNote.total.payable.amount).toBe(605.00);
    });

    it('should return invoicee information', async () => {
      const result = await listCreditNotes(client, {});
      const creditNote = result.data[0];

      expect(creditNote.invoicee.name).toBe('Acme Corporation');
      expect(creditNote.invoicee.vat_number).toBe('BE0899623035');
      expect(creditNote.invoicee.customer.type).toBe('company');
    });

    it('should return tax information', async () => {
      const result = await listCreditNotes(client, {});
      const taxes = result.data[0].total.taxes;

      expect(taxes).toHaveLength(1);
      expect(taxes[0].rate).toBe(0.21);
      expect(taxes[0].tax.amount).toBe(105.00);
    });

    it('should return currency exchange rate', async () => {
      const result = await listCreditNotes(client, {});
      const creditNote = result.data[0];

      expect(creditNote.currency_exchange_rate.from).toBe('EUR');
      expect(creditNote.currency_exchange_rate.to).toBe('EUR');
      expect(creditNote.currency_exchange_rate.rate).toBe(1);
    });

    it('should return linked invoice reference', async () => {
      const result = await listCreditNotes(client, {});

      expect(result.data[0].invoice).toEqual({
        type: 'invoice',
        id: 'invoice-uuid-1',
      });
    });

    it('should return file reference for booked credit note', async () => {
      const result = await listCreditNotes(client, {});

      expect(result.data[0].file).toBeNull();
      expect(result.data[1].file).toEqual({
        type: 'file',
        id: 'file-uuid-1',
      });
    });

    it('should validate department_id is UUID', async () => {
      await expect(
        listCreditNotes(client, { department_id: 'not-a-uuid' })
      ).rejects.toThrow();
    });
  });

  describe('teamleader_credit_note_info', () => {
    it('should get credit note details by id', async () => {
      const result = await getCreditNoteInfo(client, 'f1dfb84c-3c29-4548-9b9b-9090a080742a');

      expect(result.data.id).toBe('credit-note-uuid-1');
      expect(result.data.status).toBe('draft');
      expect(result.data.credit_note_date).toBe('2026-02-15');
    });

    it('should include all credit note fields', async () => {
      const result = await getCreditNoteInfo(client, 'f1dfb84c-3c29-4548-9b9b-9090a080742a');
      const creditNote = result.data;

      expect(creditNote).toHaveProperty('id');
      expect(creditNote).toHaveProperty('department');
      expect(creditNote).toHaveProperty('credit_note_number');
      expect(creditNote).toHaveProperty('credit_note_date');
      expect(creditNote).toHaveProperty('status');
      expect(creditNote).toHaveProperty('invoice');
      expect(creditNote).toHaveProperty('invoicee');
      expect(creditNote).toHaveProperty('total');
      expect(creditNote).toHaveProperty('grouped_lines');
      expect(creditNote).toHaveProperty('payment_term');
      expect(creditNote).toHaveProperty('currency_exchange_rate');
      expect(creditNote).toHaveProperty('file');
      expect(creditNote).toHaveProperty('created_at');
      expect(creditNote).toHaveProperty('updated_at');
    });

    it('should include grouped line items', async () => {
      const result = await getCreditNoteInfo(client, 'f1dfb84c-3c29-4548-9b9b-9090a080742a');
      const groupedLines = result.data.grouped_lines;

      expect(groupedLines).toBeDefined();
      expect(groupedLines).toHaveLength(1);
      expect(groupedLines![0].section.title).toBe('Refund Items');
      expect(groupedLines![0].line_items).toHaveLength(1);
    });

    it('should return line item details', async () => {
      const result = await getCreditNoteInfo(client, 'f1dfb84c-3c29-4548-9b9b-9090a080742a');
      const lineItem = result.data.grouped_lines![0].line_items[0];

      expect(lineItem.quantity).toBe(5);
      expect(lineItem.description).toBe('Refund for unused consulting hours');
      expect(lineItem.unit_price.amount).toBe(100.00);
      expect(lineItem.unit_price.tax).toBe('excluding');
    });

    it('should return currency exchange rate', async () => {
      const result = await getCreditNoteInfo(client, 'f1dfb84c-3c29-4548-9b9b-9090a080742a');

      expect(result.data.currency_exchange_rate).toBeDefined();
      expect(result.data.currency_exchange_rate.from).toBe('EUR');
      expect(result.data.currency_exchange_rate.to).toBe('EUR');
      expect(result.data.currency_exchange_rate.rate).toBe(1);
    });

    it('should validate id is UUID', async () => {
      await expect(getCreditNoteInfo(client, 'invalid')).rejects.toThrow();
    });

    it('should handle non-existent credit note', async () => {
      const errorClient = new TeamleaderClient({
        accessToken: 'test-token',
        fetch: createMockFetch({}) as unknown as typeof fetch,
      });

      await expect(
        getCreditNoteInfo(errorClient, 'f1dfb84c-3c29-4548-9b9b-9090a0807000')
      ).rejects.toThrow();
    });
  });

  describe('teamleader_credit_note_create', () => {
    it('should create a credit note with required fields', async () => {
      const result = await createCreditNote(client, {
        credit_note_date: '2026-02-15',
        invoicee: {
          customer: {
            type: 'company',
            id: 'f1dfb84c-3c29-4548-9b9b-9090a080742a',
          },
        },
        department_id: 'f1dfb84c-3c29-4548-9b9b-9090a080742b',
        payment_term: {
          type: 'cash',
        },
        grouped_lines: [
          {
            section: {
              title: 'Refund',
            },
            line_items: [
              {
                quantity: 5,
                description: 'Refund for unused hours',
                unit_price: {
                  amount: 100,
                  tax: 'excluding',
                },
                tax_rate_id: 'f1dfb84c-3c29-4548-9b9b-9090a080742c',
              },
            ],
          },
        ],
      });

      expect(result.type).toBe('creditNote');
      expect(result.id).toBe('new-credit-note-uuid');
    });

    it('should create a credit note linked to an invoice', async () => {
      const result = await createCreditNote(client, {
        credit_note_date: '2026-02-15',
        invoicee: {
          customer: {
            type: 'company',
            id: 'f1dfb84c-3c29-4548-9b9b-9090a080742a',
          },
        },
        department_id: 'f1dfb84c-3c29-4548-9b9b-9090a080742b',
        payment_term: {
          type: 'cash',
        },
        grouped_lines: [],
        invoice_id: 'f1dfb84c-3c29-4548-9b9b-9090a080742d',
      });

      expect(result.id).toBeDefined();
    });

    it('should create a credit note with optional note', async () => {
      const result = await createCreditNote(client, {
        credit_note_date: '2026-02-15',
        invoicee: {
          customer: {
            type: 'company',
            id: 'f1dfb84c-3c29-4548-9b9b-9090a080742a',
          },
        },
        department_id: 'f1dfb84c-3c29-4548-9b9b-9090a080742b',
        payment_term: {
          type: 'cash',
        },
        grouped_lines: [],
        note: 'Refund for cancelled services',
      });

      expect(result.id).toBeDefined();
    });

    it('should validate customer type', async () => {
      await expect(
        createCreditNote(client, {
          credit_note_date: '2026-02-15',
          invoicee: {
            customer: {
              type: 'invalid' as 'company',
              id: 'f1dfb84c-3c29-4548-9b9b-9090a080742a',
            },
          },
          department_id: 'f1dfb84c-3c29-4548-9b9b-9090a080742b',
          payment_term: { type: 'cash' },
          grouped_lines: [],
        })
      ).rejects.toThrow();
    });

    it('should validate department_id is UUID', async () => {
      await expect(
        createCreditNote(client, {
          credit_note_date: '2026-02-15',
          invoicee: {
            customer: {
              type: 'company',
              id: 'f1dfb84c-3c29-4548-9b9b-9090a080742a',
            },
          },
          department_id: 'not-a-uuid',
          payment_term: { type: 'cash' },
          grouped_lines: [],
        })
      ).rejects.toThrow();
    });
  });

  describe('teamleader_credit_note_download', () => {
    it('should download a credit note as PDF', async () => {
      const result = await downloadCreditNote(
        client,
        'f1dfb84c-3c29-4548-9b9b-9090a080742a',
        'pdf'
      );

      expect(result.data.location).toBe('https://cdn.teamleader.eu/credit-note.pdf');
    });

    it('should validate id is UUID', async () => {
      await expect(
        downloadCreditNote(client, 'not-a-uuid')
      ).rejects.toThrow();
    });
  });
});
