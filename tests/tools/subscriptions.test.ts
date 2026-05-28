import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockSubscriptions, createMockFetch } from '../mocks/teamleader.js';
import {
  listSubscriptions,
  getSubscriptionInfo,
  createSubscription,
  updateSubscription,
  deactivateSubscription,
} from '../../src/tools/subscriptions.js';
import { TeamleaderClient } from '../../src/client/teamleader.js';

describe('Subscriptions Tools', () => {
  let mockFetch: ReturnType<typeof createMockFetch>;
  let client: TeamleaderClient;

  beforeEach(() => {
    vi.resetAllMocks();
    mockFetch = createMockFetch({
      'subscriptions.list': mockSubscriptions.list,
      'subscriptions.info': mockSubscriptions.info,
      'subscriptions.create': mockSubscriptions.create,
      'subscriptions.update': {},
      'subscriptions.deactivate': {},
    });
    client = new TeamleaderClient({
      accessToken: 'test-token',
      fetch: mockFetch as unknown as typeof fetch,
    });
  });

  describe('teamleader_subscriptions_list', () => {
    it('should list all subscriptions without filters', async () => {
      const result = await listSubscriptions(client, {});

      expect(result).toBeDefined();
      expect(result.data).toHaveLength(2);
      expect(result.data[0].title).toBe('Monthly Hosting Package');
      expect(result.data[1].title).toBe('Annual Support Contract');
    });

    it('should handle pagination metadata', async () => {
      const result = await listSubscriptions(client, {});

      expect(result.meta?.matches).toBe(2);
      expect(result.meta?.page.number).toBe(1);
    });

    it('should filter by status', async () => {
      const filteredMockFetch = createMockFetch({
        'subscriptions.list': {
          data: mockSubscriptions.list.data.filter(sub => sub.status === 'active'),
          meta: { page: { size: 20, number: 1 }, matches: 1 },
        },
      });
      const filteredClient = new TeamleaderClient({
        accessToken: 'test-token',
        fetch: filteredMockFetch as unknown as typeof fetch,
      });

      const result = await listSubscriptions(filteredClient, { status: ['active'] });

      expect(result.data).toHaveLength(1);
      expect(result.data[0].status).toBe('active');
    });

    it('should return subscription status', async () => {
      const result = await listSubscriptions(client, {});

      expect(result.data[0].status).toBe('active');
      expect(result.data[1].status).toBe('deactivated');
    });

    it('should return total amounts', async () => {
      const result = await listSubscriptions(client, {});
      const subscription = result.data[0];

      expect(subscription.total.tax_exclusive.amount).toBe(250.00);
      expect(subscription.total.tax_inclusive.amount).toBe(302.50);
    });

    it('should return invoicee information', async () => {
      const result = await listSubscriptions(client, {});
      const subscription = result.data[0];

      expect(subscription.invoicee.name).toBe('Acme Corporation');
      expect(subscription.invoicee.vat_number).toBe('BE0899623035');
      expect(subscription.invoicee.customer.type).toBe('company');
    });

    it('should return repeat_after information', async () => {
      const result = await listSubscriptions(client, {});

      expect(result.data[0].repeat_after.amount).toBe(1);
      expect(result.data[0].repeat_after.unit).toBe('month');
      expect(result.data[1].repeat_after.unit).toBe('year');
    });

    it('should validate department_id is UUID', async () => {
      await expect(
        listSubscriptions(client, { department_id: 'not-a-uuid' })
      ).rejects.toThrow();
    });
  });

  describe('teamleader_subscription_info', () => {
    it('should get subscription details by id', async () => {
      const result = await getSubscriptionInfo(client, 'f1dfb84c-3c29-4548-9b9b-9090a080742a');

      expect(result.data.id).toBe('subscription-uuid-1');
      expect(result.data.title).toBe('Monthly Hosting Package');
      expect(result.data.status).toBe('active');
    });

    it('should include all subscription fields', async () => {
      const result = await getSubscriptionInfo(client, 'f1dfb84c-3c29-4548-9b9b-9090a080742a');
      const subscription = result.data;

      expect(subscription).toHaveProperty('id');
      expect(subscription).toHaveProperty('title');
      expect(subscription).toHaveProperty('department');
      expect(subscription).toHaveProperty('status');
      expect(subscription).toHaveProperty('invoicee');
      expect(subscription).toHaveProperty('starts_on');
      expect(subscription).toHaveProperty('repeat_after');
      expect(subscription).toHaveProperty('next_renewal_date');
      expect(subscription).toHaveProperty('send_automatically');
      expect(subscription).toHaveProperty('total');
      expect(subscription).toHaveProperty('grouped_lines');
      expect(subscription).toHaveProperty('payment_term');
      expect(subscription).toHaveProperty('created_at');
      expect(subscription).toHaveProperty('updated_at');
    });

    it('should include grouped line items', async () => {
      const result = await getSubscriptionInfo(client, 'f1dfb84c-3c29-4548-9b9b-9090a080742a');
      const groupedLines = result.data.grouped_lines;

      expect(groupedLines).toBeDefined();
      expect(groupedLines).toHaveLength(1);
      expect(groupedLines![0].section.title).toBe('Hosting Services');
      expect(groupedLines![0].line_items).toHaveLength(1);
    });

    it('should return line item details', async () => {
      const result = await getSubscriptionInfo(client, 'f1dfb84c-3c29-4548-9b9b-9090a080742a');
      const lineItem = result.data.grouped_lines![0].line_items[0];

      expect(lineItem.quantity).toBe(1);
      expect(lineItem.description).toBe('Web Hosting - Premium Plan');
      expect(lineItem.unit_price.amount).toBe(250.00);
      expect(lineItem.unit_price.tax).toBe('excluding');
    });

    it('should validate id is UUID', async () => {
      await expect(getSubscriptionInfo(client, 'invalid')).rejects.toThrow();
    });

    it('should handle non-existent subscription', async () => {
      const errorClient = new TeamleaderClient({
        accessToken: 'test-token',
        fetch: createMockFetch({}) as unknown as typeof fetch,
      });

      await expect(
        getSubscriptionInfo(errorClient, 'f1dfb84c-3c29-4548-9b9b-9090a0807000')
      ).rejects.toThrow();
    });
  });

  describe('teamleader_subscription_create', () => {
    it('should create a subscription with required fields', async () => {
      const result = await createSubscription(client, {
        title: 'New Monthly Subscription',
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
              title: 'Services',
            },
            line_items: [
              {
                quantity: 1,
                description: 'Hosting',
                unit_price: {
                  amount: 100,
                  tax: 'excluding',
                },
                tax_rate_id: 'f1dfb84c-3c29-4548-9b9b-9090a080742c',
              },
            ],
          },
        ],
        starts_on: '2026-04-01',
        repeat_after: {
          amount: 1,
          unit: 'month',
        },
      });

      expect(result.type).toBe('subscription');
      expect(result.id).toBe('new-subscription-uuid');
    });

    // Capture the request body sent to the Teamleader API.
    const baseInput = () => ({
      title: 'Sub',
      invoicee: { customer: { type: 'company' as const, id: 'f1dfb84c-3c29-4548-9b9b-9090a080742a' } },
      department_id: 'f1dfb84c-3c29-4548-9b9b-9090a080742b',
      payment_term: { type: 'cash' as const },
      grouped_lines: [
        {
          section: { title: 'Services' },
          line_items: [
            { quantity: 1, description: 'Hosting', unit_price: { amount: 100, tax: 'excluding' as const }, tax_rate_id: 'f1dfb84c-3c29-4548-9b9b-9090a080742c' },
          ],
        },
      ],
      starts_on: '2026-04-01',
    });

    function captureClient() {
      let body: Record<string, unknown> | undefined;
      const fetch = async (_url: string, options?: RequestInit): Promise<Response> => {
        body = JSON.parse(options?.body as string);
        return new Response(JSON.stringify({ data: { type: 'subscription', id: 'new-subscription-uuid' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'X-RateLimit-Limit': '200', 'X-RateLimit-Remaining': '199' },
        });
      };
      const c = new TeamleaderClient({ accessToken: 'test-token', fetch: fetch as unknown as typeof fetch });
      return { client: c, getBody: () => body };
    }

    it('derives billing_cycle from repeat_after and defaults invoice_generation to draft', async () => {
      const { client: c, getBody } = captureClient();
      await createSubscription(c, { ...baseInput(), repeat_after: { amount: 1, unit: 'month' } });
      const body = getBody()!;
      expect(body.billing_cycle).toEqual({ periodicity: { unit: 'month', period: 1 }, days_in_advance: 0 });
      expect(body.invoice_generation).toEqual({ action: 'draft' });
      expect(body.repeat_after).toBeUndefined();
    });

    it('forwards an explicit billing_cycle and invoice_generation', async () => {
      const { client: c, getBody } = captureClient();
      await createSubscription(c, {
        ...baseInput(),
        billing_cycle: { periodicity: { unit: 'week', period: 2 }, days_in_advance: 7 },
        invoice_generation: { action: 'book_and_send', sending_methods: [{ method: 'email' }] },
      });
      const body = getBody()!;
      expect(body.billing_cycle).toEqual({ periodicity: { unit: 'week', period: 2 }, days_in_advance: 7 });
      expect(body.invoice_generation).toEqual({ action: 'book_and_send', sending_methods: [{ method: 'email' }] });
    });

    it('throws on a daily repeat_after (not supported by billing_cycle)', async () => {
      await expect(
        createSubscription(client, { ...baseInput(), repeat_after: { amount: 1, unit: 'day' } })
      ).rejects.toThrow(/daily billing cycle/);
    });

    it('throws when neither billing_cycle nor repeat_after is given', async () => {
      await expect(createSubscription(client, baseInput())).rejects.toThrow(/billing_cycle is required/);
    });

    it('rejects a period that is invalid for its unit', async () => {
      await expect(
        createSubscription(client, {
          ...baseInput(),
          billing_cycle: { periodicity: { unit: 'month', period: 5 as 1 }, days_in_advance: 0 },
        })
      ).rejects.toThrow();
    });

    it('should validate customer type', async () => {
      await expect(
        createSubscription(client, {
          title: 'Invalid Subscription',
          invoicee: {
            customer: {
              type: 'invalid' as 'company',
              id: 'f1dfb84c-3c29-4548-9b9b-9090a080742a',
            },
          },
          department_id: 'f1dfb84c-3c29-4548-9b9b-9090a080742b',
          payment_term: { type: 'cash' },
          grouped_lines: [],
          starts_on: '2026-04-01',
          repeat_after: { amount: 1, unit: 'month' },
        })
      ).rejects.toThrow();
    });

    it('should validate department_id is UUID', async () => {
      await expect(
        createSubscription(client, {
          title: 'Invalid Subscription',
          invoicee: {
            customer: {
              type: 'company',
              id: 'f1dfb84c-3c29-4548-9b9b-9090a080742a',
            },
          },
          department_id: 'not-a-uuid',
          payment_term: { type: 'cash' },
          grouped_lines: [],
          starts_on: '2026-04-01',
          repeat_after: { amount: 1, unit: 'month' },
        })
      ).rejects.toThrow();
    });
  });

  describe('teamleader_subscription_update', () => {
    it('should update a subscription by id', async () => {
      await expect(
        updateSubscription(client, {
          id: 'f1dfb84c-3c29-4548-9b9b-9090a080742a',
          title: 'Updated Subscription Title',
        })
      ).resolves.not.toThrow();
    });

    it('should validate id is UUID', async () => {
      await expect(
        updateSubscription(client, {
          id: 'not-a-uuid',
          title: 'Updated',
        })
      ).rejects.toThrow();
    });
  });

  describe('teamleader_subscription_deactivate', () => {
    it('should deactivate a subscription by id', async () => {
      await expect(
        deactivateSubscription(client, 'f1dfb84c-3c29-4548-9b9b-9090a080742a')
      ).resolves.not.toThrow();
    });

    it('should validate id is UUID', async () => {
      await expect(
        deactivateSubscription(client, 'not-a-uuid')
      ).rejects.toThrow();
    });
  });

});
