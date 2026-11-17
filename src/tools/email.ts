/**
 * Email Tools for Teamleader Focus
 * 
 * NOTE: Teamleader Focus API does NOT have a direct emails.send endpoint
 * for sending arbitrary emails.
 * 
 * Available email-related functionality:
 * - emailTracking.create - Track/log an email sent externally
 * - emailTracking.list - List tracked emails
 * - invoices.send - Send invoice via email (document-specific)
 * - quotations.send - Send quotation via email (document-specific)
 * 
 * For arbitrary email sending, integrate with external email services
 * (SendGrid, Mailgun, SMTP, etc.) and use emailTracking to log them.
 */

import { z } from 'zod';
import type { TeamleaderClient, ApiResponse, CreateResponse } from '../client/teamleader.js';

// Email tracking schemas
// emailTracking.create takes { subject: { type, id }, title, content, attachments }.
// In the API "subject" is the linked entity, not the email subject line.
export const EMAIL_TRACKING_SUBJECT_TYPES = [
  'contact',
  'company',
  'deal',
  'invoice',
  'creditNote',
  'subscription',
  'product',
  'quotation',
  'nextgenProject',
] as const;

export const EmailTrackingCreateSchema = z.object({
  subject: z.string().optional().describe('Email subject line (stored as the tracking title)'),
  body: z.string().describe('Email body (HTML supported)'),
  from: z.string().email().optional().describe('Sender email address (added to the logged content)'),
  to: z.array(z.string().email()).optional().describe('Recipient email addresses (added to the logged content)'),
  cc: z.array(z.string().email()).optional().describe('CC recipients (added to the logged content)'),
  bcc: z.array(z.string().email()).optional().describe('BCC recipients (added to the logged content)'),
  sent_at: z.string().optional().describe('When the email was sent (added to the logged content)'),
  attachments: z.array(z.string().uuid()).optional().describe('Teamleader file UUIDs; files must be attached to the same subject'),
  subject_type: z.enum(EMAIL_TRACKING_SUBJECT_TYPES).describe('Type of linked entity'),
  subject_id: z.string().uuid().describe('ID of linked entity'),
}).strict();

export type EmailTrackingCreateInput = z.infer<typeof EmailTrackingCreateSchema>;

// Email tracking response types
export interface EmailTrackingAttachment {
  filename: string;
  url: string;
}

export interface EmailTracking {
  id: string;
  subject: string;
  body: string;
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  sent_at: string;
  subject_type: string;
  subject_id: string;
  attachments: EmailTrackingAttachment[];
}

export interface EmailTrackingFilter {
  subject_type?: 'contact' | 'company' | 'deal' | 'nextgenProject';
  subject_id?: string;
}

/**
 * Track an externally sent email in Teamleader
 * 
 * Use this to log emails sent through external email services
 * (SendGrid, Mailgun, SMTP, etc.) so they appear in Teamleader's
 * activity timeline for the linked contact/company/deal.
 */
export async function trackEmail(
  client: TeamleaderClient,
  input: EmailTrackingCreateInput
): Promise<CreateResponse> {
  const validated = EmailTrackingCreateSchema.parse(input);

  // Teamleader has no fields for sender, recipients or send date, so they are
  // kept as a short header above the body instead of being dropped.
  const header: string[] = [];
  if (validated.from) header.push(`From: ${validated.from}`);
  if (validated.to && validated.to.length > 0) header.push(`To: ${validated.to.join(', ')}`);
  if (validated.cc && validated.cc.length > 0) header.push(`Cc: ${validated.cc.join(', ')}`);
  if (validated.bcc && validated.bcc.length > 0) header.push(`Bcc: ${validated.bcc.join(', ')}`);
  if (validated.sent_at) header.push(`Sent: ${validated.sent_at}`);
  const content = header.length > 0
    ? `<p>${header.map(escapeHtml).join('<br>')}</p>${validated.body}`
    : validated.body;

  const body: Record<string, unknown> = {
    subject: {
      type: validated.subject_type,
      id: validated.subject_id,
    },
    content,
  };

  if (validated.subject) {
    body.title = validated.subject;
  }
  if (validated.attachments && validated.attachments.length > 0) {
    body.attachments = validated.attachments;
  }

  return client.create('emailTracking.create', body);
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * List tracked emails
 */
export async function listTrackedEmails(
  client: TeamleaderClient,
  filter: EmailTrackingFilter = {},
  page?: { size?: number; number?: number }
): Promise<ApiResponse<EmailTracking[]>> {
  const body: Record<string, unknown> = {};
  
  if (filter.subject_type && filter.subject_id) {
    body.filter = {
      subject: {
        type: filter.subject_type,
        id: filter.subject_id,
      },
    };
  }
  
  if (page) {
    body.page = {
      size: page.size || 20,
      number: page.number || 1,
    };
  }
  
  return client.request<EmailTracking[]>('emailTracking.list', body);
}

// Invoice sending (document-specific)
export interface InvoiceRecipients {
  to?: Array<{ email: string; name?: string }>;
  cc?: Array<{ email: string; name?: string }>;
  bcc?: Array<{ email: string; name?: string }>;
}

/**
 * Send an invoice via email
 * 
 * This sends the invoice document (PDF) to the specified recipients.
 */
export async function sendInvoice(
  client: TeamleaderClient,
  invoiceId: string,
  recipients: InvoiceRecipients,
  options?: {
    mail_template_id?: string;
  }
): Promise<void> {
  z.string().uuid().parse(invoiceId, { path: ['invoice_id'] });
  
  const body: Record<string, unknown> = {
    id: invoiceId,
    recipients,
  };
  
  if (options?.mail_template_id) {
    body.mail_template_id = options.mail_template_id;
  }
  
  await client.request('invoices.send', body);
}

// Quotation sending (document-specific)
export interface QuotationRecipients {
  to?: Array<{ email: string; name?: string }>;
  cc?: Array<{ email: string; name?: string }>;
  bcc?: Array<{ email: string; name?: string }>;
}

/**
 * Send a quotation via email
 * 
 * This sends the quotation document to the specified recipients.
 */
export async function sendQuotation(
  client: TeamleaderClient,
  quotationId: string,
  recipients: QuotationRecipients
): Promise<void> {
  z.string().uuid().parse(quotationId, { path: ['quotation_id'] });
  
  const body: Record<string, unknown> = {
    id: quotationId,
    recipients,
  };
  
  await client.request('quotations.send', body);
}
