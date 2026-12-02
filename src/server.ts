/**
 * Teamleader Focus MCP Server
 * 
 * Model Context Protocol server providing tools to interact with
 * Teamleader Focus API for CRM, invoicing, time tracking and more.
 */

import { buildUploadLink, buildDownloadLink, type FileLinkIssuer } from './file-links.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { SQL_TOOLS, SQL_TOOL_NAMES, SQL_NO_ACCESS_MESSAGE, SQL_INSTRUCTIONS, SQL_LIST_HINT, SQL_MIRRORED_LIST_TOOLS, auditDenied, runSqlTool, runSqlSchemaTool, sqlAccessDecision, type SqlAddon } from './sql/sql-tool.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  InitializeRequestSchema,
  type InitializeRequest,
  type InitializeResult,
  ErrorCode,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

import { TeamleaderClient, TeamleaderApiError } from './client/teamleader.js';
import { TokenManager } from './auth/token-manager.js';
import { AuditOutcome, classifyToolResult } from './auth/bearer.js';
import { errorDetail, teamleaderErrorText } from './error-detail.js';
import * as calendar from './tools/calendar.js';
import * as contacts from './tools/contacts.js';
import * as companies from './tools/companies.js';
import * as deals from './tools/deals.js';
import * as invoices from './tools/invoices.js';
import * as quotations from './tools/quotations.js';
import * as products from './tools/products.js';
import * as timetracking from './tools/timetracking.js';
import * as email from './tools/email.js';
import * as projectsV2 from './tools/projects-v2.js';
import * as taxRates from './tools/tax-rates.js';
import * as expenses from './tools/expenses.js';
import * as subscriptions from './tools/subscriptions.js';
import * as creditNotes from './tools/credit-notes.js';
import * as notes from './tools/notes.js';
import * as users from './tools/users.js';
import * as calls from './tools/calls.js';
import * as tags from './tools/tags.js';
import * as customFields from './tools/custom-fields.js';
import * as tasks from './tools/tasks.js';
import * as files from './tools/files.js';
import * as lookups from './tools/lookups.js';
import * as planning from './tools/planning.js';
import * as cloudPlatforms from './tools/cloud-platforms.js';
import * as meetings from './tools/meetings.js';
import * as meetingReports from './tools/meeting-reports.js';
import { formatZodError } from './tools/validators.js';
import { normalizeListArgs } from './tools/filter-alias.js';
import { isListTool, paginationClient, compactToolResult, compactList, FULL_PROPERTY } from './tools/list-output.js';
import { filterToolsByScopes, permits, toolMode } from './scopes.js';

// Tool definitions
export const TOOLS = [
  // ============================================================================
  // CALENDAR TOOLS
  // ============================================================================
  {
    name: 'teamleader_events_list',
    description: 'List calendar events from Teamleader Focus. Can filter by date range, contact, company, or deal. Supports pagination.',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Start of the period: a date (2026-02-01, taken as 00:00 Belgian time) or an ISO 8601 datetime (2026-02-01T09:00:00+01:00). Returns events that end after it.' },
        to: { type: 'string', description: 'End of the period: a date (2026-02-28, taken as 23:59:59 Belgian time) or an ISO 8601 datetime. Returns events that start before it.' },
        ids: { type: 'array', items: { type: 'string' }, description: 'Filter by specific event UUIDs' },
        done: { type: 'boolean', description: 'Filter by completion status' },
        contact_id: { type: 'string', description: 'Filter by linked contact UUID (use only one of contact_id, company_id, deal_id)' },
        company_id: { type: 'string', description: 'Filter by linked company UUID (use only one of contact_id, company_id, deal_id)' },
        deal_id: { type: 'string', description: 'Filter by linked deal UUID (use only one of contact_id, company_id, deal_id)' },
        user_id: { type: 'string', description: 'Filter by attendee user UUID' },
        page_size: { type: 'number', description: 'Items per page (max 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },
  {
    name: 'teamleader_event_info',
    description: 'Get details of a specific calendar event by ID.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Event UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_event_create',
    description: 'Create a new calendar event in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Event title' },
        starts_at: { type: 'string', description: 'Start datetime (ISO 8601)' },
        ends_at: { type: 'string', description: 'End datetime (ISO 8601)' },
        activity_type_id: { type: 'string', description: 'Activity type ID (required for some Teamleader setups)' },
        description: { type: 'string', description: 'Event description' },
        location: { type: 'string', description: 'Event location' },
        contact_ids: { type: 'array', items: { type: 'string' }, description: 'Contact UUIDs to link' },
        company_ids: { type: 'array', items: { type: 'string' }, description: 'Company UUIDs to link' },
        deal_ids: { type: 'array', items: { type: 'string' }, description: 'Deal UUIDs to link' },
        attendee_ids: { type: 'array', items: { type: 'string' }, description: 'User UUIDs of attendees' },
      },
      required: ['title', 'starts_at', 'ends_at'],
    },
  },
  {
    name: 'teamleader_event_update',
    description: 'Update an existing calendar event in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Event UUID (required)' },
        title: { type: 'string', description: 'Event title' },
        starts_at: { type: 'string', description: 'Start datetime (ISO 8601)' },
        ends_at: { type: 'string', description: 'End datetime (ISO 8601)' },
        description: { type: 'string', description: 'Event description' },
        location: { type: 'string', description: 'Event location' },
        contact_ids: { type: 'array', items: { type: 'string' }, description: 'Contact UUIDs to link (replaces existing)' },
        company_ids: { type: 'array', items: { type: 'string' }, description: 'Company UUIDs to link (replaces existing)' },
        deal_ids: { type: 'array', items: { type: 'string' }, description: 'Deal UUIDs to link (replaces existing)' },
        attendee_ids: { type: 'array', items: { type: 'string' }, description: 'User UUIDs of attendees (replaces existing)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_event_cancel',
    description:
      'Cancel a calendar event. Teamleader Focus does not expose events.delete — cancellation removes the event from active calendars and is the closest equivalent.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Event UUID' },
      },
      required: ['id'],
    },
  },

  // ============================================================================
  // CONTACTS TOOLS
  // ============================================================================
  {
    name: 'teamleader_contacts_list',
    description: 'List contacts from Teamleader Focus. Can filter by name, email, company, or tags. Supports sorting and pagination.',
    inputSchema: {
      type: 'object',
      properties: {
        term: { type: 'string', description: 'Search term (name, email, phone)' },
        name: { type: 'string', description: 'Search by name (first or last)' },
        email: { type: 'string', description: 'Exact primary email address of the contact' },
        company_id: { type: 'string', description: 'Filter by linked company UUID' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Filter by tags' },
        status: { type: 'string', enum: ['active', 'deactivated'], description: 'Filter by status' },
        ids: { type: 'array', items: { type: 'string' }, description: 'Filter by specific contact UUIDs' },
        updated_since: { type: 'string', description: 'Filter by update date (ISO 8601)' },
        sort_by: { type: 'string', enum: ['added_at', 'name', 'updated_at'], description: 'Sort field' },
        sort_order: { type: 'string', enum: ['asc', 'desc'], description: 'Sort order (default: asc)' },
        page_size: { type: 'number', description: 'Items per page (max 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },
  {
    name: 'teamleader_contact_info',
    description: 'Get details of a specific contact by ID, including linked companies.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Contact UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_contact_create',
    description: 'Create a new contact in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        first_name: { type: 'string', description: 'First name (required)' },
        last_name: { type: 'string', description: 'Last name (required)' },
        salutation: { type: 'string', description: 'Salutation (e.g., Mr., Mrs.)' },
        emails: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['primary', 'invoicing'], description: 'Email type' }, email: { type: 'string', description: 'Email address' } }, required: ['type', 'email'] }, description: 'Email addresses [{type, email}]' },
        telephones: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['phone', 'mobile', 'fax'], description: 'Phone type' }, number: { type: 'string', description: 'Phone number' } }, required: ['type', 'number'] }, description: 'Phone numbers [{type, number}]' },
        website: { type: 'string', description: 'Website URL' },
        language: { type: 'string', description: 'Language code (e.g., nl, en)' },
        gender: { type: 'string', enum: ['male', 'female', 'other'], description: 'Gender' },
        birthdate: { type: 'string', description: 'Birthdate (YYYY-MM-DD)' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Tags to add' },
        addresses: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['primary', 'invoicing', 'delivery', 'visiting'] }, address: { type: 'object', properties: { line_1: { type: 'string', description: 'Street and number' }, postal_code: { type: 'string' }, city: { type: 'string' }, country: { type: 'string', description: 'ISO country code, e.g. BE' }, addressee: { type: 'string' } }, required: ['line_1', 'postal_code', 'city', 'country'] } }, required: ['type', 'address'] }, description: 'Addresses [{type, address}]. On update this replaces the existing addresses.' },
        remarks: { type: 'string', description: 'Background information (Markdown)' },
        custom_fields: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'Custom field UUID' }, value: { description: 'Value: string, number, boolean (true/false, also "true"/"false") for Yes/No fields, array of strings for multi-select, or {type, id} for linked objects', oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'array', items: { type: 'string' } }, { type: 'object' }] } }, required: ['id', 'value'] }, description: 'Custom field values [{id, value}]. Use teamleader_custom_fields_list to find field IDs.' },
      },
      required: ['first_name', 'last_name'],
    },
  },
  {
    name: 'teamleader_contact_update',
    description: 'Update an existing contact in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Contact UUID (required)' },
        first_name: { type: 'string', description: 'First name' },
        last_name: { type: 'string', description: 'Last name' },
        salutation: { type: 'string', description: 'Salutation' },
        emails: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['primary', 'invoicing'], description: 'Email type' }, email: { type: 'string', description: 'Email address' } }, required: ['type', 'email'] }, description: 'Email addresses [{type, email}]' },
        telephones: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['phone', 'mobile', 'fax'], description: 'Phone type' }, number: { type: 'string', description: 'Phone number' } }, required: ['type', 'number'] }, description: 'Phone numbers [{type, number}]' },
        website: { type: 'string', description: 'Website URL' },
        language: { type: 'string', description: 'Language code' },
        gender: { type: 'string', enum: ['male', 'female', 'other'], description: 'Gender' },
        birthdate: { type: 'string', description: 'Birthdate (YYYY-MM-DD)' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Tags (overwrites existing)' },
        addresses: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['primary', 'invoicing', 'delivery', 'visiting'] }, address: { type: 'object', properties: { line_1: { type: 'string', description: 'Street and number' }, postal_code: { type: 'string' }, city: { type: 'string' }, country: { type: 'string', description: 'ISO country code, e.g. BE' }, addressee: { type: 'string' } }, required: ['line_1', 'postal_code', 'city', 'country'] } }, required: ['type', 'address'] }, description: 'Addresses [{type, address}]. On update this replaces the existing addresses.' },
        remarks: { type: 'string', description: 'Background information (Markdown)' },
        custom_fields: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'Custom field UUID' }, value: { description: 'Value: string, number, boolean (true/false, also "true"/"false") for Yes/No fields, array of strings for multi-select, or {type, id} for linked objects', oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'array', items: { type: 'string' } }, { type: 'object' }] } }, required: ['id', 'value'] }, description: 'Custom field values [{id, value}]. Use teamleader_custom_fields_list to find field IDs.' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_contact_tag',
    description: 'Add tags to a contact. Existing tags are kept.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Contact UUID' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Tags to add' },
      },
      required: ['id', 'tags'],
    },
  },
  {
    name: 'teamleader_contact_untag',
    description: 'Remove tags from a contact.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Contact UUID' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Tags to remove' },
      },
      required: ['id', 'tags'],
    },
  },
  {
    name: 'teamleader_contact_delete',
    description: 'Delete a contact from Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Contact UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_contact_link_to_company',
    description: 'Link a contact to a company in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        contact_id: { type: 'string', description: 'Contact UUID (required)' },
        company_id: { type: 'string', description: 'Company UUID (required)' },
        position: { type: 'string', description: 'Job position/title' },
        is_primary: { type: 'boolean', description: 'Whether this is the primary company link' },
      },
      required: ['contact_id', 'company_id'],
    },
  },

  // ============================================================================
  // COMPANIES TOOLS
  // ============================================================================
  {
    name: 'teamleader_companies_list',
    description: 'List companies from Teamleader Focus. Search by name, VAT number, email or phone with term (name is accepted as an alias of term). Can also filter by VAT number, tags and status. Supports sorting and pagination.',
    inputSchema: {
      type: 'object',
      properties: {
        term: { type: 'string', description: 'Search term (name, VAT, email, phone)' },
        name: { type: 'string', description: 'Company name to search for (alias of term)' },
        vat_number: { type: 'string', description: 'Filter by VAT number' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Filter by tags' },
        status: { type: 'string', enum: ['active', 'deactivated'], description: 'Filter by status' },
        updated_since: { type: 'string', description: 'Filter by last update (ISO 8601)' },
        sort_by: { type: 'string', enum: ['name', 'added_at', 'updated_at'], description: 'Sort field' },
        sort_order: { type: 'string', enum: ['asc', 'desc'], description: 'Sort order (default: asc)' },
        page_size: { type: 'number', description: 'Items per page (max 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },
  {
    name: 'teamleader_company_info',
    description: 'Get details of a specific company by ID.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Company UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_company_create',
    description: 'Create a new company in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Company name (required)' },
        business_type_id: { type: 'string', description: 'Business type UUID' },
        vat_number: { type: 'string', description: 'VAT number' },
        national_identification_number: { type: 'string', description: 'National identification number (e.g., KVK)' },
        emails: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['primary', 'invoicing'], description: 'Email type' }, email: { type: 'string', description: 'Email address' } }, required: ['type', 'email'] }, description: 'Email addresses [{type, email}]' },
        telephones: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['phone', 'mobile', 'fax'], description: 'Phone type' }, number: { type: 'string', description: 'Phone number' } }, required: ['type', 'number'] }, description: 'Phone numbers [{type, number}]' },
        website: { type: 'string', description: 'Website URL' },
        addresses: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['primary', 'invoicing', 'delivery', 'visiting'], description: 'Address type' }, address: { type: 'object', properties: { line_1: { type: 'string' }, postal_code: { type: 'string' }, city: { type: 'string' }, country: { type: 'string', description: 'Country code (e.g., BE, NL)' } }, required: ['line_1', 'postal_code', 'city', 'country'] } }, required: ['type', 'address'] }, description: 'Addresses [{type, address: {line_1, postal_code, city, country}}]' },
        iban: { type: 'string', description: 'IBAN bank account number' },
        bic: { type: 'string', description: 'BIC/SWIFT code' },
        language: { type: 'string', description: 'Language code (e.g., nl, en)' },
        responsible_user_id: { type: 'string', description: 'Responsible user UUID' },
        remarks: { type: 'string', description: 'Remarks (Markdown formatting)' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Tags to add' },
        payment_term: { type: 'object', properties: { type: { type: 'string', enum: ['cash', 'end_of_month', 'after_invoice_date'], description: 'Payment term type' }, days: { type: 'number', description: 'Number of days' } }, required: ['type'], description: 'Payment term {type, days?}' },
        custom_fields: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'Custom field UUID' }, value: { description: 'Value: string, number, boolean (true/false, also "true"/"false") for Yes/No fields, array of strings for multi-select, or {type, id} for linked objects', oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'array', items: { type: 'string' } }, { type: 'object' }] } }, required: ['id', 'value'] }, description: 'Custom field values [{id, value}]. Use teamleader_custom_fields_list to find field IDs.' },
        marketing_mails_consent: { type: 'boolean', description: 'Marketing mail consent' },
        preferred_currency: { type: 'string', description: 'Preferred currency code (e.g., EUR)' },
      },
      required: ['name'],
    },
  },
  {
    name: 'teamleader_company_update',
    description: 'Update an existing company in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Company UUID (required)' },
        name: { type: 'string', description: 'Company name' },
        business_type_id: { type: 'string', description: 'Business type UUID' },
        vat_number: { type: 'string', description: 'VAT number' },
        national_identification_number: { type: 'string', description: 'National identification number (e.g., KVK)' },
        emails: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['primary', 'invoicing'], description: 'Email type' }, email: { type: 'string', description: 'Email address' } }, required: ['type', 'email'] }, description: 'Email addresses [{type, email}]' },
        telephones: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['phone', 'mobile', 'fax'], description: 'Phone type' }, number: { type: 'string', description: 'Phone number' } }, required: ['type', 'number'] }, description: 'Phone numbers [{type, number}]' },
        website: { type: 'string', description: 'Website URL' },
        addresses: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['primary', 'invoicing', 'delivery', 'visiting'], description: 'Address type' }, address: { type: 'object', properties: { line_1: { type: 'string' }, postal_code: { type: 'string' }, city: { type: 'string' }, country: { type: 'string', description: 'Country code (e.g., BE, NL)' } }, required: ['line_1', 'postal_code', 'city', 'country'] } }, required: ['type', 'address'] }, description: 'Addresses [{type, address: {line_1, postal_code, city, country}}]' },
        iban: { type: 'string', description: 'IBAN bank account number' },
        bic: { type: 'string', description: 'BIC/SWIFT code' },
        language: { type: 'string', description: 'Language code (e.g., nl, en)' },
        responsible_user_id: { type: 'string', description: 'Responsible user UUID' },
        remarks: { type: 'string', description: 'Remarks (Markdown formatting)' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Tags (overwrites existing)' },
        payment_term: { type: 'object', properties: { type: { type: 'string', enum: ['cash', 'end_of_month', 'after_invoice_date'], description: 'Payment term type' }, days: { type: 'number', description: 'Number of days' } }, required: ['type'], description: 'Payment term {type, days?}' },
        custom_fields: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'Custom field UUID' }, value: { description: 'Value: string, number, boolean (true/false, also "true"/"false") for Yes/No fields, array of strings for multi-select, or {type, id} for linked objects', oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'array', items: { type: 'string' } }, { type: 'object' }] } }, required: ['id', 'value'] }, description: 'Custom field values [{id, value}]. Use teamleader_custom_fields_list to find field IDs.' },
        marketing_mails_consent: { type: 'boolean', description: 'Marketing mail consent' },
        preferred_currency: { type: 'string', description: 'Preferred currency code (e.g., EUR)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_company_delete',
    description: 'Delete a company from Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Company UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_company_tag',
    description: 'Add tags to a company in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Company UUID (required)' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Tags to add (required)' },
      },
      required: ['id', 'tags'],
    },
  },
  {
    name: 'teamleader_company_untag',
    description: 'Remove tags from a company in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Company UUID (required)' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Tags to remove (required)' },
      },
      required: ['id', 'tags'],
    },
  },

  // ============================================================================
  // DEALS TOOLS
  // ============================================================================
  {
    name: 'teamleader_deals_list',
    description: 'List deals/opportunities from Teamleader Focus. Returns a compact summary with the total number of matches by default (full=true for raw JSON). Can filter by status, customer, phase, or last activity (updated_since). Teamleader only sorts deals on created_at or weighted_value; sorting on updated_at is not supported by the API.',
    inputSchema: {
      type: 'object',
      properties: {
        term: { type: 'string', description: 'Search term. Teamleader searches title, reference and customer name only, NOT the purchase order number: use purchase_order_number for that.' },
        purchase_order_number: { type: 'string', description: 'Find deals whose PO number contains this text (case-insensitive), e.g. WV-2026/0123. Teamleader has no PO filter, so we scan up to 1000 deals matching the other filters; the result says whether the scan was complete.' },
        full: { type: 'boolean', description: 'Return the full Teamleader JSON per deal. Default false: a compact summary of about 5 lines per deal plus the total count.' },
        status: { type: 'array', items: { type: 'string', enum: ['open', 'won', 'lost'] }, description: 'Filter by status' },
        customer_type: { type: 'string', enum: ['contact', 'company'], description: 'Customer type' },
        customer_id: { type: 'string', description: 'Customer UUID' },
        phase_id: { type: 'string', description: 'Filter by deal phase UUID' },
        responsible_user_id: { type: 'string', description: 'Filter by responsible user UUID' },
        updated_since: { type: 'string', description: 'ISO8601 timestamp (e.g. 2026-10-01T00:00:00+00:00). Returns deals with activity at or after this moment (inclusive).' },
        sort_by: { type: 'string', enum: ['created_at', 'weighted_value'], description: 'Sort field (Teamleader supports only these two)' },
        sort_order: { type: 'string', enum: ['asc', 'desc'], description: 'Sort order (default: asc)' },
        page_size: { type: 'number', description: 'Items per page (max 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },
  {
    name: 'teamleader_deal_info',
    description: 'Get details of a specific deal by ID.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Deal UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_deal_create',
    description: 'Create a new deal/opportunity in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Deal title (required)' },
        customer_type: { type: 'string', enum: ['contact', 'company'], description: 'Customer type (required)' },
        customer_id: { type: 'string', description: 'Customer UUID (required)' },
        contact_person_id: { type: 'string', description: 'Contact UUID of the contact person at the company (only when customer_type is company). Use teamleader_contacts_list to find it.' },
        summary: { type: 'string', description: 'Deal summary' },
        source_id: { type: 'string', description: 'Deal source UUID' },
        department_id: { type: 'string', description: 'Department UUID' },
        estimated_value: { type: 'number', description: 'Estimated value' },
        estimated_probability: { type: 'number', description: 'Probability (0-1)' },
        estimated_closing_date: { type: 'string', description: 'Expected close date (YYYY-MM-DD)' },
        phase_id: { type: 'string', description: 'Initial deal phase UUID' },
        responsible_user_id: { type: 'string', description: 'Responsible user UUID' },
        purchase_order_number: { type: 'string', description: 'Purchase order number (PO number), e.g. a quote number like WV-2026/0123' },
        custom_fields: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'Custom field UUID' }, value: { description: 'Value: string, number, boolean (true/false, also "true"/"false") for Yes/No fields, array of strings for multi-select, or {type, id} for linked objects', oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'array', items: { type: 'string' } }, { type: 'object' }] } }, required: ['id', 'value'] }, description: 'Custom field values [{id, value}]. Use teamleader_custom_fields_list to find field IDs.' },
        currency: { type: 'object', properties: { code: { type: 'string', description: 'Currency code (e.g., EUR)' }, exchange_rate: { type: 'number' } }, required: ['code', 'exchange_rate'], description: 'Currency settings' },
      },
      required: ['title', 'customer_type', 'customer_id'],
    },
  },
  {
    name: 'teamleader_deal_update',
    description: 'Update an existing deal in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Deal UUID (required)' },
        customer_type: { type: 'string', enum: ['contact', 'company'], description: 'New customer type (send together with customer_id)' },
        customer_id: { type: 'string', description: 'New customer UUID (send together with customer_type)' },
        contact_person_id: { type: 'string', description: 'Contact UUID of the contact person at the company. Without customer_type/customer_id the current customer of the deal is kept.' },
        title: { type: 'string', description: 'Deal title' },
        summary: { type: 'string', description: 'Deal summary' },
        source_id: { type: 'string', description: 'Deal source UUID' },
        department_id: { type: 'string', description: 'Department UUID' },
        responsible_user_id: { type: 'string', description: 'Responsible user UUID' },
        estimated_value: { type: 'number', description: 'Estimated value' },
        estimated_probability: { type: 'number', description: 'Probability (0-1)' },
        estimated_closing_date: { type: 'string', description: 'Expected close date (YYYY-MM-DD)' },
        purchase_order_number: { type: 'string', description: 'Purchase order number (PO number), e.g. a quote number like WV-2026/0123' },
        custom_fields: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'Custom field UUID' }, value: { description: 'Value: string, number, boolean (true/false, also "true"/"false") for Yes/No fields, array of strings for multi-select, or {type, id} for linked objects', oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'array', items: { type: 'string' } }, { type: 'object' }] } }, required: ['id', 'value'] }, description: 'Custom field values to change [{id, value}]. Only send the fields you change: the other custom fields of the deal are kept (we merge with the current values). Use teamleader_custom_fields_list to find field IDs.' },
        currency: { type: 'object', properties: { code: { type: 'string', description: 'Currency code (e.g., EUR)' }, exchange_rate: { type: 'number' } }, required: ['code', 'exchange_rate'], description: 'Currency settings' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_deal_move',
    description: 'Move a deal to a different phase.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Deal UUID' },
        phase_id: { type: 'string', description: 'Target phase UUID' },
      },
      required: ['id', 'phase_id'],
    },
  },
  {
    name: 'teamleader_deal_win',
    description: 'Mark a deal as won.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Deal UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_deal_lose',
    description: 'Mark a deal as lost.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Deal UUID' },
        reason_id: { type: 'string', description: 'Lost reason UUID' },
        extra_info: { type: 'string', description: 'Additional explanation' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_deal_delete',
    description: 'Delete a deal from Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Deal UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_deal_phases_list',
    description: 'List all deal phases/pipeline stages from Teamleader Focus. Phase names are NOT unique across pipelines: the same name (e.g. "Nieuw", "Gefinaliseerd") can exist in several pipelines with different UUIDs. Use teamleader_deal_pipelines_list to resolve which pipeline a phase belongs to.',
    inputSchema: {
      type: 'object',
      properties: {
        deal_pipeline_id: { type: 'string', description: 'Filter by pipeline UUID' },
      },
    },
  },
  {
    name: 'teamleader_deal_pipelines_list',
    description: 'List all deal pipelines from Teamleader Focus, resolving the pipeline UUID returned on a deal (deal.pipeline.id) to a readable name. IMPORTANT: phase names are NOT unique across pipelines - the same phase name (e.g. "Nieuw", "Offerte verzonden", "HOLD", "Gefinaliseerd", "Geweigerd") exists in multiple pipelines with different UUIDs. Always filter or group reporting on pipeline.id, never on phase name, otherwise numbers silently mix an archived pipeline with an active one. Each pipeline also lists its own phase UUIDs, and meta.default holds the UUID of the default pipeline.',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Filter by pipeline UUIDs' },
        page_size: { type: 'number', description: 'Items per page (max 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },
  {
    name: 'teamleader_deal_sources_list',
    description: 'List deal sources (the source_id of a deal).',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Filter by UUIDs' },
        term: { type: 'string', description: 'Search in the name' },
        page_size: { type: 'number', description: 'Items per page (default 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },
  {
    name: 'teamleader_activity_types_list',
    description: 'List activity types for calendar events.',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Filter by UUIDs' },
        page_size: { type: 'number', description: 'Items per page (default 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },
  {
    name: 'teamleader_call_outcomes_list',
    description: 'List call outcomes (used when completing a call).',
    inputSchema: {
      type: 'object',
      properties: {
        page_size: { type: 'number', description: 'Items per page (default 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },
  {
    name: 'teamleader_work_types_list',
    description: 'List work types (work_type_id on tasks and time tracking).',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Filter by UUIDs' },
        term: { type: 'string', description: 'Search in the name' },
        page_size: { type: 'number', description: 'Items per page (default 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },
  {
    name: 'teamleader_deal_lost_reasons_list',
    description: 'List all lost reasons for deals in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },

  // ============================================================================
  // INVOICES TOOLS
  // ============================================================================
  {
    name: 'teamleader_invoices_list',
    description: 'List invoices from Teamleader Focus. Can filter by status, customer, or date. Returns max 100 per page.',
    inputSchema: {
      type: 'object',
      properties: {
        term: { type: 'string', description: 'Search term' },
        status: { type: 'array', items: { type: 'string', enum: ['draft', 'outstanding', 'matched'] }, description: 'Filter by status' },
        invoice_date_after: { type: 'string', description: 'Filter by date (YYYY-MM-DD)' },
        invoice_date_before: { type: 'string', description: 'Filter by date (YYYY-MM-DD)' },
        customer_type: { type: 'string', enum: ['contact', 'company'] },
        customer_id: { type: 'string', description: 'Customer UUID' },
        page_size: { type: 'number', description: 'Items per page (max 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },
  {
    name: 'teamleader_invoice_info',
    description: 'Get details of a specific invoice by ID. The response has no customer link: use teamleader_cloud_url with type invoice for the public link the customer opens.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Invoice UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_invoice_draft',
    description: 'Create a new draft invoice in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        customer_type: { type: 'string', enum: ['contact', 'company'], description: 'Customer type' },
        customer_id: { type: 'string', description: 'Customer UUID' },
        department_id: { type: 'string', description: 'Department UUID' },
        payment_term_type: { type: 'string', enum: ['cash', 'end_of_month', 'after_invoice_date'] },
        payment_term_days: { type: 'number', description: 'Days for payment term' },
        invoice_date: { type: 'string', description: 'Invoice date (YYYY-MM-DD)' },
        grouped_lines: { type: 'array', items: { type: 'object', properties: { section: { type: 'object', properties: { title: { type: 'string' } }, description: 'Section header' }, line_items: { type: 'array', items: { type: 'object', properties: { quantity: { type: 'number' }, description: { type: 'string' }, extended_description: { type: 'string' }, unit_price: { type: 'object', properties: { amount: { type: 'number' }, tax: { type: 'string', enum: ['excluding', 'including'] } }, required: ['amount'] }, tax_rate_id: { type: 'string' }, discount: { type: 'object', properties: { value: { type: 'number', minimum: 0, maximum: 100, description: 'Percentage between 0 and 100' }, type: { type: 'string', enum: ['percentage'] } }, required: ['type', 'value'], description: 'Line discount, percentage only (0 to 100). Teamleader has no fixed-amount discount: for a fixed amount off, lower unit_price or add a separate line with a negative unit_price.' }, product_id: { type: 'string' } }, required: ['quantity', 'description', 'unit_price', 'tax_rate_id'] } } }, required: ['line_items'] }, description: 'Invoice line items' },
        note: { type: 'string', description: 'Invoice note' },
        purchase_order_number: { type: 'string', description: 'Purchase order number (PO number)' },
        for_attention_of_name: { type: 'string', description: 'Name of the person to address the invoice to' },
        for_attention_of_contact_id: { type: 'string', description: 'Contact UUID for attention of (alternative to name)' },
        delivery_date: { type: 'string', description: 'Delivery date (YYYY-MM-DD)' },
        discounts: { type: 'array', items: { type: 'object', properties: { description: { type: 'string' }, type: { type: 'string', enum: ['percentage'] }, value: { type: 'number', minimum: 0, maximum: 100, description: 'Percentage between 0 and 100' } }, required: ['type', 'value'] }, description: 'Invoice-level discounts, percentage only (0 to 100). Teamleader does not support a fixed-amount discount on an invoice: for a fixed amount off, add a line with a negative unit_price.' },
        project_id: { type: 'string', description: 'Link to project UUID' },
        document_template_id: { type: 'string', description: 'Document template UUID for PDF layout' },
        custom_fields: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'Custom field UUID' }, value: { description: 'Value: string, number, boolean true/false for Yes/No fields (send a real boolean: the strings "true"/"false" are passed to Teamleader unchanged and are not converted), array of strings for multi-select, or {type, id} for linked objects', oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'array', items: { type: 'string' } }, { type: 'object' }] } }, required: ['id', 'value'] }, description: 'Custom field values [{id, value}]' },
        currency: { type: 'object', properties: { code: { type: 'string', description: 'Currency code (e.g., EUR)' }, exchange_rate: { type: 'number' } }, description: 'Currency settings' },
      },
      required: ['customer_type', 'customer_id', 'department_id', 'payment_term_type', 'grouped_lines'],
    },
  },
  {
    name: 'teamleader_invoice_send',
    description: 'Send an invoice via email.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Invoice UUID' },
        subject: { type: 'string', description: 'Email subject' },
        body: { type: 'string', description: 'Email body' },
        to: { type: 'array', items: { type: 'string' }, description: 'Recipient email addresses' },
      },
      required: ['id', 'subject', 'body', 'to'],
    },
  },
  {
    name: 'teamleader_invoice_book',
    description: 'Book a draft invoice (finalize it).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Invoice UUID' },
        on: { type: 'string', description: 'Booking date (YYYY-MM-DD)' },
      },
      required: ['id', 'on'],
    },
  },
  {
    name: 'teamleader_invoice_delete',
    description: 'Delete a draft invoice or the last booked invoice.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Invoice UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_invoice_register_payment',
    description: 'Register a payment for an invoice.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Invoice UUID' },
        amount: { type: 'number', description: 'Payment amount' },
        currency: { type: 'string', description: 'Currency code (e.g., EUR)' },
        paid_at: { type: 'string', description: 'Payment date (ISO 8601)' },
      },
      required: ['id', 'amount', 'paid_at'],
    },
  },
  {
    name: 'teamleader_invoice_download',
    description: 'Get a download URL for an invoice PDF.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Invoice UUID' },
        format: { type: 'string', enum: ['pdf'], description: 'Download format (default: pdf)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_invoice_update',
    description: 'Update a draft invoice in Teamleader Focus. Can modify invoicee, line items, payment term, dates, notes, and more. Only works on draft invoices.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Invoice UUID (required)' },
        customer_type: { type: 'string', enum: ['contact', 'company'], description: 'Customer type' },
        customer_id: { type: 'string', description: 'Customer UUID' },
        for_attention_of_name: { type: 'string', description: 'For attention of (name)' },
        for_attention_of_contact_id: { type: 'string', description: 'For attention of (contact UUID)' },
        payment_term_type: { type: 'string', enum: ['cash', 'end_of_month', 'after_invoice_date'], description: 'Payment term type' },
        payment_term_days: { type: 'number', description: 'Payment term days' },
        purchase_order_number: { type: 'string', nullable: true, description: 'Purchase order number' },
        grouped_lines: {
          type: 'array',
          description: 'Line item groups (replaces all existing lines)',
          items: {
            type: 'object',
            properties: {
              section: { type: 'object', properties: { title: { type: 'string' } } },
              line_items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    quantity: { type: 'number' },
                    description: { type: 'string' },
                    extended_description: { type: 'string' },
                    unit_price: { type: 'object', properties: { amount: { type: 'number' }, tax: { type: 'string', enum: ['excluding', 'including'] } }, required: ['amount'] },
                    tax_rate_id: { type: 'string', description: 'Tax rate UUID' },
                    product_id: { type: 'string', description: 'Product UUID' },
                    discount: { type: 'object', properties: { value: { type: 'number', minimum: 0, maximum: 100, description: 'Percentage between 0 and 100' }, type: { type: 'string', enum: ['percentage'] } }, required: ['type', 'value'], description: 'Line discount, percentage only (0 to 100). Teamleader has no fixed-amount discount: for a fixed amount off, lower unit_price or add a separate line with a negative unit_price.' },
                  },
                  required: ['quantity', 'description', 'unit_price', 'tax_rate_id'],
                },
              },
            },
            required: ['line_items'],
          },
        },
        invoice_date: { type: 'string', description: 'Invoice date (YYYY-MM-DD)' },
        note: { type: 'string', nullable: true, description: 'Note' },
        delivery_date: { type: 'string', nullable: true, description: 'Delivery date (YYYY-MM-DD)' },
        discounts: { type: 'array', items: { type: 'object', properties: { description: { type: 'string' }, type: { type: 'string', enum: ['percentage'] }, value: { type: 'number', minimum: 0, maximum: 100, description: 'Percentage between 0 and 100' } }, required: ['type', 'value'] }, description: 'Invoice-level discounts, percentage only (0 to 100). Teamleader does not support a fixed-amount discount on an invoice: for a fixed amount off, add a line with a negative unit_price.' },
        document_template_id: { type: 'string', description: 'Document template UUID for PDF layout' },
        custom_fields: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'Custom field UUID' }, value: { description: 'Value: string, number, boolean true/false for Yes/No fields (send a real boolean: the strings "true"/"false" are passed to Teamleader unchanged and are not converted), array of strings for multi-select, or {type, id} for linked objects', oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'array', items: { type: 'string' } }, { type: 'object' }] } }, required: ['id', 'value'] }, description: 'Custom field values [{id, value}]. Teamleader replaces the whole set of custom fields on the invoice: send every custom field you want to keep, not only the one you change. Use teamleader_custom_fields_list to find field IDs.' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_invoice_copy',
    description: 'Copy an existing invoice as a new draft in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Invoice UUID to copy' },
      },
      required: ['id'],
    },
  },

  // ============================================================================
  // QUOTATIONS TOOLS
  // ============================================================================
  {
    name: 'teamleader_quotations_list',
    description: 'List quotations from Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Filter by UUIDs' },
      },
    },
  },
  {
    name: 'teamleader_quotation_info',
    description: 'Get details of a specific quotation by ID. The response has no customer link: use teamleader_cloud_url with type quotation for the CloudSign link the customer opens to view and sign.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Quotation UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_quotation_create',
    description: 'Create a new quotation in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        deal_id: { type: 'string', description: 'Deal UUID (required)' },
        name: { type: 'string', description: 'Quotation name/title. No emoji.' },
        grouped_lines: { type: 'array', items: { type: 'object', properties: { section: { type: 'object', properties: { title: { type: 'string' } }, description: 'Section header' }, line_items: { type: 'array', items: { type: 'object', properties: { quantity: { type: 'number' }, description: { type: 'string' }, extended_description: { type: 'string' }, unit_price: { type: 'object', properties: { amount: { type: 'number' }, tax: { type: 'string', enum: ['excluding', 'including'] } }, required: ['amount'] }, tax_rate_id: { type: 'string' }, discount: { type: 'object', properties: { value: { type: 'number', minimum: 0, maximum: 100, description: 'Percentage between 0 and 100' }, type: { type: 'string', enum: ['percentage'] } }, required: ['type', 'value'], description: 'Line discount, percentage only (0 to 100). Teamleader has no fixed-amount discount: for a fixed amount off, lower unit_price or add a separate line with a negative unit_price.' }, product_id: { type: 'string' } }, required: ['quantity', 'description', 'unit_price', 'tax_rate_id'] } } }, required: ['line_items'] }, description: 'Quotation line items' },
        text: { type: 'string', description: 'Quotation text (Markdown)' },
        document_template_id: { type: 'string', description: 'Document template UUID for PDF layout' },
        expiry: { type: 'object', properties: { expires_after: { type: ['string', 'null'], format: 'date', description: 'Expiry date in YYYY-MM-DD format (e.g. "2026-11-29"), or null for no expiry date. Not a duration: compute the date yourself.' }, action_after_expiry: { type: 'string', enum: ['lock', 'none'], description: 'What Teamleader does once the expiry date has passed: lock the quotation, or none' } }, required: ['action_after_expiry'], description: 'Expiry settings. Only available if the Teamleader account has access to quotation expiry.' },
        currency: { type: 'object', properties: { code: { type: 'string', description: 'Currency code (e.g., EUR)' }, exchange_rate: { type: 'number', description: 'Required unless code is EUR (EUR defaults to 1)' } }, description: 'Currency settings. Leave out to use the account currency.' },
        discounts: { type: 'array', items: { type: 'object', properties: { description: { type: 'string' }, type: { type: 'string', enum: ['percentage'] }, value: { type: 'number', minimum: 0, maximum: 100, description: 'Percentage between 0 and 100' } }, required: ['type', 'value'] }, description: 'Quotation-level discounts, percentage only (0 to 100). Teamleader does not support a fixed-amount discount on a quotation: for a fixed amount off, add a line with a negative unit_price.' },
      },
      required: ['deal_id'],
    },
  },
  {
    name: 'teamleader_quotation_update',
    description: 'Update an existing quotation in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Quotation UUID (required)' },
        name: { type: 'string', description: 'Quotation name/title. No emoji.' },
        grouped_lines: { type: 'array', items: { type: 'object', properties: { section: { type: 'object', properties: { title: { type: 'string' } }, description: 'Section header' }, line_items: { type: 'array', items: { type: 'object', properties: { quantity: { type: 'number' }, description: { type: 'string' }, extended_description: { type: 'string' }, unit_price: { type: 'object', properties: { amount: { type: 'number' }, tax: { type: 'string', enum: ['excluding', 'including'] } }, required: ['amount'] }, tax_rate_id: { type: 'string' }, discount: { type: 'object', properties: { value: { type: 'number', minimum: 0, maximum: 100, description: 'Percentage between 0 and 100' }, type: { type: 'string', enum: ['percentage'] } }, required: ['type', 'value'], description: 'Line discount, percentage only (0 to 100). Teamleader has no fixed-amount discount: for a fixed amount off, lower unit_price or add a separate line with a negative unit_price.' }, product_id: { type: 'string' } }, required: ['quantity', 'description', 'unit_price', 'tax_rate_id'] } } }, required: ['line_items'] }, description: 'Quotation line items' },
        text: { type: 'string', description: 'Quotation text (Markdown)' },
        document_template_id: { type: 'string', description: 'Document template UUID for PDF layout' },
        expiry: { type: 'object', properties: { expires_after: { type: ['string', 'null'], format: 'date', description: 'Expiry date in YYYY-MM-DD format (e.g. "2026-11-29"), or null for no expiry date. Not a duration: compute the date yourself.' }, action_after_expiry: { type: 'string', enum: ['lock', 'none'], description: 'What Teamleader does once the expiry date has passed: lock the quotation, or none' } }, required: ['action_after_expiry'], description: 'Expiry settings. Only available if the Teamleader account has access to quotation expiry.' },
        currency: { type: 'object', properties: { code: { type: 'string', description: 'Currency code (e.g., EUR)' }, exchange_rate: { type: 'number', description: 'Required unless code is EUR (EUR defaults to 1)' } }, description: 'Currency settings. Leave out to use the account currency.' },
        discounts: { type: 'array', items: { type: 'object', properties: { description: { type: 'string' }, type: { type: 'string', enum: ['percentage'] }, value: { type: 'number', minimum: 0, maximum: 100, description: 'Percentage between 0 and 100' } }, required: ['type', 'value'] }, description: 'Quotation-level discounts, percentage only (0 to 100). Teamleader does not support a fixed-amount discount on a quotation: for a fixed amount off, add a line with a negative unit_price.' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_quotation_send',
    description: 'Send a quotation via email.',
    inputSchema: {
      type: 'object',
      properties: {
        quotation_ids: { type: 'array', items: { type: 'string' }, description: 'Quotation UUIDs to send' },
        subject: { type: 'string', description: 'Email subject' },
        content: { type: 'string', description: 'Email content (use #LINK for cloudsign URL)' },
        to: { type: 'array', items: { type: 'string' }, description: 'Recipient email addresses' },
        language: { type: 'string', description: 'Language code' },
      },
      required: ['quotation_ids', 'subject', 'content', 'to', 'language'],
    },
  },
  {
    name: 'teamleader_quotation_accept',
    description: 'Mark a quotation as accepted.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Quotation UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_quotation_delete',
    description: 'Delete a quotation.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Quotation UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_quotation_download',
    description: 'Get a download link for a quotation PDF.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Quotation UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_cloud_url',
    description: 'Get the public customer link (Teamleader cloud platform) for an invoice, quotation or ticket. For a quotation this is the CloudSign link where the customer views and signs it. This is not the backoffice web_url of invoices_list, which only works for logged-in Teamleader users. One CloudSign link can show all online quotations of the same deal. A quotation must be available on CloudSign (shared or sent online), otherwise Teamleader returns an error.',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['invoice', 'quotation', 'ticket'], description: 'Entity type' },
        id: { type: 'string', description: 'Invoice, quotation or ticket UUID' },
      },
      required: ['type', 'id'],
    },
  },
  
  // ============================================================================
  // PRODUCTS TOOLS
  // ============================================================================
  {
    name: 'teamleader_products_list',
    description: 'List products from Teamleader Focus. Supports pagination.',
    inputSchema: {
      type: 'object',
      properties: {
        term: { type: 'string', description: 'Search term (name, code)' },
        updated_since: { type: 'string', description: 'Filter by last update (ISO 8601)' },
        page_size: { type: 'number', description: 'Items per page (max 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },
  {
    name: 'teamleader_product_info',
    description: 'Get details of a specific product by ID.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Product UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_product_create',
    description: 'Create a new product in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Product name (required)' },
        description: { type: 'string', description: 'Product description (Markdown)' },
        code: { type: 'string', description: 'Product code/SKU' },
        selling_price: { type: 'number', description: 'Selling price' },
        purchase_price: { type: 'number', description: 'Purchase price' },
        currency: { type: 'string', description: 'Currency code (default: EUR)' },
        department_id: { type: 'string', description: 'Department UUID' },
        product_category_id: { type: 'string', description: 'Product category UUID' },
        tax_rate_id: { type: 'string', description: 'Tax rate UUID' },
        unit_of_measure_id: { type: 'string', description: 'Unit of measure UUID' },
        stock: { type: 'object', properties: { amount: { type: 'number', description: 'Stock amount' }, unit: { type: 'object', properties: { type: { type: 'string' }, id: { type: 'string' } } } }, description: 'Stock settings' },
        configuration: { type: 'object', properties: { stock_management_enabled: { type: 'boolean' } }, description: 'Product configuration' },
        custom_fields: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'Custom field UUID' }, value: { description: 'Value: string, number, boolean (true/false, also "true"/"false") for Yes/No fields, array of strings for multi-select, or {type, id} for linked objects', oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'array', items: { type: 'string' } }, { type: 'object' }] } }, required: ['id', 'value'] }, description: 'Custom field values [{id, value}]. Use teamleader_custom_fields_list to find field IDs.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'teamleader_product_update',
    description: 'Update an existing product in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Product UUID (required)' },
        name: { type: 'string', description: 'Product name' },
        description: { type: 'string', description: 'Product description' },
        code: { type: 'string', description: 'Product code/SKU' },
        selling_price: { type: 'number', description: 'Selling price' },
        purchase_price: { type: 'number', description: 'Purchase price' },
        currency: { type: 'string', description: 'Currency code (default: EUR)' },
        department_id: { type: 'string', description: 'Department UUID' },
        product_category_id: { type: 'string', description: 'Product category UUID' },
        tax_rate_id: { type: 'string', description: 'Tax rate UUID' },
        unit_of_measure_id: { type: 'string', description: 'Unit of measure UUID' },
        stock: { type: 'object', properties: { amount: { type: 'number', description: 'Stock amount' }, unit: { type: 'object', properties: { type: { type: 'string' }, id: { type: 'string' } } } }, description: 'Stock settings' },
        configuration: { type: 'object', properties: { stock_management_enabled: { type: 'boolean' } }, description: 'Product configuration' },
        custom_fields: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'Custom field UUID' }, value: { description: 'Value: string, number, boolean (true/false, also "true"/"false") for Yes/No fields, array of strings for multi-select, or {type, id} for linked objects', oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'array', items: { type: 'string' } }, { type: 'object' }] } }, required: ['id', 'value'] }, description: 'Custom field values [{id, value}]. Use teamleader_custom_fields_list to find field IDs.' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_product_delete',
    description: 'Delete a product from Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Product UUID' },
      },
      required: ['id'],
    },
  },

  // ============================================================================
  // TAX RATES TOOLS
  // ============================================================================
  {
    name: 'teamleader_tax_rates_list',
    description: 'List available tax rates from Teamleader Focus. Useful for getting tax_rate_id values needed when creating invoices, quotations, or products. Supports pagination.',
    inputSchema: {
      type: 'object',
      properties: {
        department_id: { type: 'string', description: 'Filter by department UUID' },
        page_size: { type: 'number', description: 'Items per page (max 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },

  // ============================================================================
  // EXPENSES TOOLS
  // ============================================================================
  {
    name: 'teamleader_expenses_list',
    description: 'List expenses from Teamleader Focus. Can filter by source type (incoming invoice, credit note, receipt), review status, bookkeeping status, payment status, supplier, department, document date, and paid date. Supports pagination and sorting.',
    inputSchema: {
      type: 'object',
      properties: {
        term: { type: 'string', description: 'Search by document number and supplier name (case-insensitive)' },
        source_types: { type: 'array', items: { type: 'string', enum: ['incomingInvoice', 'incomingCreditNote', 'receipt'] }, description: 'Filter by source types' },
        review_statuses: { type: 'array', items: { type: 'string', enum: ['pending', 'approved', 'refused'] }, description: 'Filter by review statuses' },
        bookkeeping_statuses: { type: 'array', items: { type: 'string', enum: ['sent', 'not_sent'] }, description: 'Filter by bookkeeping statuses' },
        payment_statuses: { type: 'array', items: { type: 'string', enum: ['paid', 'unpaid'] }, description: 'Filter by payment statuses' },
        department_ids: { type: 'array', items: { type: 'string' }, description: 'Filter by department UUIDs' },
        supplier_type: { type: 'string', enum: ['company', 'contact'], description: 'Supplier type (use with supplier_id)' },
        supplier_id: { type: 'string', description: 'Supplier UUID (use with supplier_type)' },
        document_date_operator: { type: 'string', enum: ['is_empty', 'is_not_empty', 'equals', 'not_equals', 'before', 'after', 'between'], description: 'Document date filter operator' },
        document_date_value: { type: 'string', description: 'Document date value (YYYY-MM-DD)' },
        document_date_start: { type: 'string', description: 'Document date range start (YYYY-MM-DD, for between operator)' },
        document_date_end: { type: 'string', description: 'Document date range end (YYYY-MM-DD, for between operator)' },
        paid_at_operator: { type: 'string', enum: ['is_empty', 'is_not_empty', 'equals', 'not_equals', 'before', 'after', 'between'], description: 'Paid date filter operator' },
        paid_at_value: { type: 'string', description: 'Paid date value (YYYY-MM-DD)' },
        paid_at_start: { type: 'string', description: 'Paid date range start (YYYY-MM-DD, for between operator)' },
        paid_at_end: { type: 'string', description: 'Paid date range end (YYYY-MM-DD, for between operator)' },
        sort_field: { type: 'string', enum: ['document_date'], description: 'Sort field' },
        sort_order: { type: 'string', enum: ['asc', 'desc'], description: 'Sort order (default: asc)' },
        page_size: { type: 'number', description: 'Items per page (max 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },

  // ============================================================================
  // TIME TRACKING TOOLS
  // ============================================================================
  {
    name: 'teamleader_timetracking_list',
    description: 'List time tracking entries from Teamleader Focus. Supports sorting and pagination.',
    inputSchema: {
      type: 'object',
      properties: {
        user_id: { type: 'string', description: 'Filter by user UUID' },
        started_after: { type: 'string', description: 'Filter by start date (ISO 8601)' },
        started_before: { type: 'string', description: 'Filter by start date (ISO 8601)' },
        subject_type: { type: 'string', enum: ['company', 'contact', 'event', 'todo', 'milestone', 'ticket'], description: 'Subject type' },
        subject_id: { type: 'string', description: 'Subject UUID' },
        sort_by: { type: 'string', enum: [...timetracking.TIME_TRACKING_SORT_FIELDS], description: 'Sort field. Teamleader only sorts time entries by starts_on (the start date).' },
        sort_order: { type: 'string', enum: ['asc', 'desc'], description: 'Sort order (default: asc)' },
        page_size: { type: 'number', description: 'Items per page (max 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },
  {
    name: 'teamleader_timetracking_info',
    description: 'Get details of a specific time tracking entry by ID.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Time tracking UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_timetracking_add',
    description: 'Add a new time tracking entry in Teamleader Focus. To link the entry to a project, use a subject: legacy projects use milestone/todo/event, new (nextgen) projects use nextgenTask. Note: invoiceable only takes effect when the entry is linked to a billable subject; without a subject Teamleader stores the entry as non-billable.',
    inputSchema: {
      type: 'object',
      properties: {
        started_at: { type: 'string', description: 'Start datetime (ISO 8601). Give it with ended_at or duration' },
        ended_at: { type: 'string', description: 'End datetime (ISO 8601). Leave out when you give duration' },
        duration: { type: 'number', description: 'Duration in seconds (alternative to ended_at)' },
        description: { type: 'string', description: 'Work description' },
        work_type_id: { type: 'string', description: 'Work type UUID' },
        user_id: { type: 'string', description: 'User UUID (defaults to authenticated user)' },
        started_on: { type: 'string', description: 'Date (YYYY-MM-DD) — used with duration instead of started_at' },
        subject_type: { type: 'string', enum: ['company', 'contact', 'event', 'milestone', 'nextgenTask', 'ticket', 'todo'], description: 'Link to subject type. Use todo for legacy project tasks, nextgenTask for new-project task UUIDs (from teamleader_project_tasks_list)' },
        subject_id: { type: 'string', description: 'Subject UUID' },
        invoiceable: { type: 'boolean', description: 'Is this billable? (default: true; only applied when linked to a billable subject)' },
      },
    },
  },
  {
    name: 'teamleader_timetracking_update',
    description: 'Update an existing time tracking entry. Note: the API does not accept nextgenTask as subject here — to relink an entry to a new-project task, delete and re-add it. invoiceable only takes effect when the entry is linked to a billable subject.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Time tracking UUID (required)' },
        started_on: { type: 'string', description: 'Start date (YYYY-MM-DD), used with duration instead of started_at' },
        started_at: { type: 'string', description: 'Start datetime (ISO 8601). When changing the time send a full pair: started_at + ended_at, started_at + duration, or started_on + duration' },
        ended_at: { type: 'string', description: 'End datetime (ISO 8601), needs started_at' },
        duration: { type: 'number', description: 'Duration in seconds, with started_at or started_on' },
        description: { type: 'string', description: 'Work description' },
        work_type_id: { type: 'string', description: 'Work type UUID' },
        subject_type: { type: 'string', enum: ['company', 'contact', 'event', 'todo', 'milestone', 'ticket'], description: 'Link to subject type (todo = legacy project task)' },
        subject_id: { type: 'string', description: 'Subject UUID' },
        invoiceable: { type: 'boolean', description: 'Is this billable? (only applied when linked to a billable subject)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_timetracking_delete',
    description: 'Delete a time tracking entry.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Time tracking UUID' },
      },
      required: ['id'],
    },
  },

  // ============================================================================
  // TIMER TOOLS
  // ============================================================================
  {
    name: 'teamleader_timer_current',
    description: 'Get the current running timer for the authenticated user.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'teamleader_timer_start',
    description: 'Start a new timer in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        work_type_id: { type: 'string', description: 'Work type UUID' },
        description: { type: 'string', description: 'Timer description' },
        subject_type: { type: 'string', enum: ['company', 'contact', 'event', 'todo', 'milestone', 'ticket'], description: 'Subject type to link to' },
        subject_id: { type: 'string', description: 'Subject UUID to link to' },
        invoiceable: { type: 'boolean', description: 'Whether the time is invoiceable' },
      },
    },
  },
  {
    name: 'teamleader_timer_update',
    description: 'Update a running timer in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Timer UUID (required)' },
        work_type_id: { type: 'string', description: 'Work type UUID' },
        description: { type: 'string', description: 'Timer description' },
        subject_type: { type: 'string', enum: ['company', 'contact', 'event', 'todo', 'milestone', 'ticket'], description: 'Subject type' },
        subject_id: { type: 'string', description: 'Subject UUID' },
        invoiceable: { type: 'boolean', description: 'Whether the time is invoiceable' },
        started_at: { type: 'string', description: 'Override start time (ISO 8601)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_timer_stop',
    description: 'Stop a running timer and save the time entry.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Timer UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_timer_resume',
    description: 'Resume a stopped timer.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Timer UUID' },
      },
      required: ['id'],
    },
  },

  // ============================================================================
  // EMAIL TRACKING TOOLS
  // ============================================================================
  {
    name: 'teamleader_email_track',
    description:
      'Log (track) an email that was already sent through another channel (Outlook, Gmail, etc.) into Teamleader Focus, linked to a contact, company, deal, quotation, invoice or project. IMPORTANT: this does NOT send the email; Teamleader Focus has no outbound email API. Teamleader stores a title and HTML content only; from, to, cc and sent_at are written as a header line at the top of the content.',
    inputSchema: {
      type: 'object',
      properties: {
        subject: { type: 'string', description: 'Email subject line (stored as the title)' },
        body: { type: 'string', description: 'Email body (HTML supported)' },
        from: { type: 'string', description: 'Sender email address (optional)' },
        to: { type: 'array', items: { type: 'string' }, description: 'Recipient email addresses (optional)' },
        cc: { type: 'array', items: { type: 'string' }, description: 'CC email addresses (optional)' },
        bcc: { type: 'array', items: { type: 'string' }, description: 'BCC email addresses (optional)' },
        sent_at: { type: 'string', description: 'When the email was sent (ISO 8601, optional)' },
        attachments: { type: 'array', items: { type: 'string' }, description: 'Teamleader file UUIDs already attached to the same entity (optional)' },
        subject_type: { type: 'string', enum: ['contact', 'company', 'deal', 'invoice', 'creditNote', 'subscription', 'product', 'quotation', 'nextgenProject'], description: 'Entity type to link to' },
        subject_id: { type: 'string', description: 'Entity UUID to link to' },
      },
      required: ['body', 'subject_type', 'subject_id'],
    },
  },
  {
    name: 'teamleader_emails_list',
    description: 'List tracked emails from Teamleader Focus. REQUIRED: Both subject_type and subject_id must be provided to filter by linked entity.',
    inputSchema: {
      type: 'object',
      properties: {
        subject_type: { type: 'string', enum: ['contact', 'company', 'deal', 'nextgenProject'], description: 'Filter by entity type (REQUIRED)' },
        subject_id: { type: 'string', description: 'Filter by entity UUID (REQUIRED)' },
      },
      required: ['subject_type', 'subject_id'],
    },
  },
  
  // ============================================================================
  // PROJECTS V2 TOOLS (New Projects Module)
  // ============================================================================
  {
    name: 'teamleader_projects_list',
    description: 'List projects from Teamleader Focus (new projects module). Can filter by status, customer (customer_type + customer_id, or customers), deal or quotation, or search with term.',
    inputSchema: {
      type: 'object',
      properties: {
        customer_type: { type: 'string', enum: ['company', 'contact'], description: 'Customer type, used with customer_id' },
        customer_id: { type: 'string', description: 'Customer UUID (company or contact), used with customer_type' },
        customers: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['company', 'contact'] }, id: { type: 'string' } }, required: ['type', 'id'] }, description: 'Filter by several customers' },
        ids: { type: 'array', items: { type: 'string' }, description: 'Filter by project UUIDs' },
        status: { type: 'string', enum: ['open', 'planned', 'running', 'overdue', 'over_budget', 'closed'], description: 'Filter by status' },
        term: { type: 'string', description: 'Search term (project number, title, customer, assignee, owner names)' },
        deal_ids: { type: 'array', items: { type: 'string' }, description: 'Filter by linked deal UUIDs' },
        quotation_ids: { type: 'array', items: { type: 'string' }, description: 'Filter by linked quotation UUIDs' },
      },
    },
  },
  {
    name: 'teamleader_project_info',
    description: 'Get details of a specific project by ID.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Project UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_project_create',
    description: 'Create a new project in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Project title (required)' },
        description: { type: 'string', description: 'Project description' },
        billing_method: { type: 'string', enum: ['time_and_materials', 'fixed_price', 'non_billable'], description: 'Billing method' },
        start_date: { type: 'string', description: 'Start date (YYYY-MM-DD)' },
        end_date: { type: 'string', description: 'End date (YYYY-MM-DD)' },
        external_budget: { type: 'object', properties: { amount: { type: 'number' }, currency: { type: 'string' } }, description: 'Budget' },
        internal_budget: { type: 'object', properties: { amount: { type: 'number' }, currency: { type: 'string' } }, description: 'Cost budget' },
        fixed_price: { type: 'object', properties: { amount: { type: 'number' }, currency: { type: 'string' } }, description: 'Fixed price (for fixed_price billing method)' },
        time_budget: { type: 'object', properties: { value: { type: 'number' }, unit: { type: 'string' } }, description: 'Time budget in seconds' },
        company_entity_id: { type: 'string', description: 'Department UUID' },
        owner_ids: { type: 'array', items: { type: 'string' }, description: 'Project owner user UUIDs' },
        customer_ids: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['contact', 'company'] }, id: { type: 'string' } }, required: ['type', 'id'] }, description: 'Customer links [{type, id}]' },
        color: { type: 'string', enum: ['#00B2B2', '#008A8C', '#992600', '#ED9E00', '#D157D3', '#A400B2', '#0071F2', '#004DA6', '#64788F', '#C0C0C4', '#82828C', '#1A1C20'], description: 'Project color' },
        purchase_order_number: { type: 'string', description: 'Purchase order number' },
      },
      required: ['title'],
    },
  },
  {
    name: 'teamleader_project_update',
    description: 'Update an existing project in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Project UUID (required)' },
        title: { type: 'string', description: 'Project title' },
        description: { type: 'string', description: 'Project description' },
        billing_method: { type: 'string', enum: ['time_and_materials', 'fixed_price', 'non_billable'] },
        start_date: { type: 'string', description: 'Start date (YYYY-MM-DD)' },
        end_date: { type: 'string', description: 'End date (YYYY-MM-DD)' },
        time_budget: { type: 'object', properties: { value: { type: 'number' }, unit: { type: 'string' } }, description: 'Time budget in seconds' },
        external_budget: { type: 'object', properties: { amount: { type: 'number' }, currency: { type: 'string' } }, description: 'Budget' },
        internal_budget: { type: 'object', properties: { amount: { type: 'number' }, currency: { type: 'string' } }, description: 'Cost budget' },
        fixed_price: { type: 'object', properties: { amount: { type: 'number' }, currency: { type: 'string' } }, description: 'Fixed price' },
        purchase_order_number: { type: 'string', description: 'Purchase order number' },
        company_entity_id: { type: 'string', description: 'Department UUID' },
        color: { type: 'string', enum: ['#00B2B2', '#008A8C', '#992600', '#ED9E00', '#D157D3', '#A400B2', '#0071F2', '#004DA6', '#64788F', '#C0C0C4', '#82828C', '#1A1C20'], description: 'Project color' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_project_close',
    description: 'Close a project.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Project UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_project_reopen',
    description: 'Reopen a closed project.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Project UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_project_tasks_list',
    description: 'List tasks from a project in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Filter by task UUIDs' },
        project_id: { type: 'string', description: 'Filter by project UUID' },
      },
    },
  },
  {
    name: 'teamleader_project_task_info',
    description: 'Get details of a task in a new (nextgen) project by ID. Takes task IDs from teamleader_project_tasks_list or a time entry subject of type nextgenTask. For regular tasks (time entry subject of type todo, teamleader_tasks_list) use teamleader_task_info.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Project task UUID (new projects)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_project_task_create',
    description: 'Create a new task in a project.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'Project UUID (required)' },
        title: { type: 'string', description: 'Task title (required)' },
        description: { type: 'string', description: 'Task description' },
        group_id: { type: 'string', description: 'Project group UUID' },
        work_type_id: { type: 'string', description: 'Work type UUID' },
        billing_method: { type: 'string', enum: ['user_rate', 'work_type_rate', 'custom_rate', 'fixed_price', 'parent_fixed_price', 'non_billable'] },
        start_date: { type: 'string', description: 'Start date (YYYY-MM-DD)' },
        end_date: { type: 'string', description: 'End date (YYYY-MM-DD)' },
        time_estimated: { type: 'object', properties: { value: { type: 'number' } }, description: 'Estimated time in seconds' },
        assignee_ids: {
          type: 'array',
          items: {
            anyOf: [
              { type: 'string' },
              { type: 'object', properties: { type: { type: 'string', enum: ['user', 'team'] }, id: { type: 'string' } }, required: ['type', 'id'] },
            ],
          },
          description: 'Assignees: user UUIDs, or {type: "user"|"team", id} objects to assign a team',
        },
      },
      required: ['project_id', 'title'],
    },
  },
  {
    name: 'teamleader_project_task_update',
    description: 'Update an existing project task.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Task UUID (required)' },
        title: { type: 'string', description: 'Task title' },
        description: { type: 'string', description: 'Task description' },
        status: { type: 'string', enum: ['to_do', 'in_progress', 'on_hold', 'done'], description: 'Task status' },
        start_date: { type: 'string', description: 'Start date (YYYY-MM-DD)' },
        end_date: { type: 'string', description: 'End date (YYYY-MM-DD)' },
      },
      required: ['id'],
    },
  },

  // ============================================================================
  // SUBSCRIPTIONS TOOLS
  // ============================================================================
  {
    name: 'teamleader_subscriptions_list',
    description: 'List subscriptions from Teamleader Focus. Can filter by status (active/deactivated), customer, department, or search term. Supports pagination and sorting.',
    inputSchema: {
      type: 'object',
      properties: {
        term: { type: 'string', description: 'Search term' },
        status: { type: 'array', items: { type: 'string', enum: ['active', 'deactivated'] }, description: 'Filter by status' },
        department_id: { type: 'string', description: 'Filter by department UUID' },
        customer_type: { type: 'string', enum: ['contact', 'company'], description: 'Customer type' },
        customer_id: { type: 'string', description: 'Customer UUID' },
        updated_since: { type: 'string', description: 'Only return subscriptions updated after this date' },
        page_size: { type: 'number', description: 'Results per page (default: 20)' },
        page_number: { type: 'number', description: 'Page number (default: 1)' },
        sort_by: { type: 'string', description: 'Field to sort by' },
        sort_order: { type: 'string', enum: ['asc', 'desc'], description: 'Sort order (default: asc)' },
      },
    },
  },
  {
    name: 'teamleader_subscription_info',
    description: 'Get detailed information about a specific subscription.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Subscription UUID (required)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_subscription_create',
    description: 'Create a new subscription in Teamleader Focus for recurring invoicing.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Subscription title (required)' },
        invoicee: { type: 'object', description: 'Customer details: {customer: {type, id}, for_attention_of?} (required)' },
        department_id: { type: 'string', description: 'Department UUID (required)' },
        payment_term: { type: 'object', description: 'Payment term: {type: cash|end_of_month|after_invoice_date, days?} (required)' },
        grouped_lines: { type: 'array', items: { type: 'object', properties: { section: { type: 'object', properties: { title: { type: 'string' } }, description: 'Section header' }, line_items: { type: 'array', items: { type: 'object', properties: { quantity: { type: 'number' }, description: { type: 'string' }, extended_description: { type: 'string' }, unit_price: { type: 'object', properties: { amount: { type: 'number' }, tax: { type: 'string', enum: ['excluding', 'including'] } }, required: ['amount'] }, tax_rate_id: { type: 'string' }, discount: { type: 'object', properties: { value: { type: 'number', minimum: 0, maximum: 100, description: 'Percentage between 0 and 100' }, type: { type: 'string', enum: ['percentage'] } }, required: ['type', 'value'], description: 'Line discount, percentage only (0 to 100). Teamleader has no fixed-amount discount: for a fixed amount off, lower unit_price or add a separate line with a negative unit_price.' }, product_id: { type: 'string' } }, required: ['quantity', 'description', 'unit_price', 'tax_rate_id'] } } }, required: ['line_items'] }, description: 'Line items grouped by section (required)' },
        starts_on: { type: 'string', description: 'Start date YYYY-MM-DD (required)' },
        billing_cycle: { type: 'object', description: 'Billing cycle (required by Teamleader): {periodicity: {unit: week|month|year, period: number}, days_in_advance: 0|7|14|21|28}. Allowed period per unit — week: 1/2/4, month: 1/2/3/4/6, year: 1/2/3. If omitted, derived from repeat_after.' },
        repeat_after: { type: 'object', description: 'Legacy repeat interval: {amount, unit: week|month|year}. Used to derive billing_cycle when billing_cycle is not given (daily not supported).' },
        invoice_generation: { type: 'object', description: 'Invoice generation: {action: draft|book|book_and_send, sending_methods?, payment_method?}. Defaults to {action: "draft"}.' },
        currency: { type: 'object', description: 'Currency: {code, exchange_rate?}' },
        note: { type: 'string', description: 'Note' },
        next_renewal_date: { type: 'string', description: 'Next renewal date YYYY-MM-DD' },
        send_automatically: { type: 'boolean', description: 'Auto-send invoices' },
        document_template_id: { type: 'string', description: 'Document template UUID' },
      },
      required: ['title', 'invoicee', 'department_id', 'payment_term', 'grouped_lines', 'starts_on'],
    },
  },
  {
    name: 'teamleader_subscription_update',
    description: 'Update an existing subscription.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Subscription UUID (required)' },
        title: { type: 'string', description: 'Subscription title' },
        invoicee: { type: 'object', description: 'Customer details' },
        department_id: { type: 'string', description: 'Department UUID' },
        payment_term: { type: 'object', description: 'Payment term' },
        grouped_lines: { type: 'array', items: { type: 'object', properties: { section: { type: 'object', properties: { title: { type: 'string' } }, description: 'Section header' }, line_items: { type: 'array', items: { type: 'object', properties: { quantity: { type: 'number' }, description: { type: 'string' }, extended_description: { type: 'string' }, unit_price: { type: 'object', properties: { amount: { type: 'number' }, tax: { type: 'string', enum: ['excluding', 'including'] } }, required: ['amount'] }, tax_rate_id: { type: 'string' }, discount: { type: 'object', properties: { value: { type: 'number', minimum: 0, maximum: 100, description: 'Percentage between 0 and 100' }, type: { type: 'string', enum: ['percentage'] } }, required: ['type', 'value'], description: 'Line discount, percentage only (0 to 100). Teamleader has no fixed-amount discount: for a fixed amount off, lower unit_price or add a separate line with a negative unit_price.' }, product_id: { type: 'string' } }, required: ['quantity', 'description', 'unit_price', 'tax_rate_id'] } } }, required: ['line_items'] }, description: 'Line items' },
        billing_cycle: { type: 'object', description: 'Billing cycle: {periodicity: {unit: week|month|year, period}, days_in_advance: 0|7|14|21|28}. Can only be changed before invoices exist.' },
        repeat_after: { type: 'object', description: 'Legacy repeat interval; derives billing_cycle when billing_cycle is not given.' },
        invoice_generation: { type: 'object', description: 'Invoice generation: {action: draft|book|book_and_send, ...}.' },
        currency: { type: 'object', description: 'Currency' },
        note: { type: 'string', description: 'Note' },
        next_renewal_date: { type: 'string', description: 'Next renewal date YYYY-MM-DD' },
        send_automatically: { type: 'boolean', description: 'Auto-send invoices' },
        document_template_id: { type: 'string', description: 'Document template UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_subscription_deactivate',
    description: 'Deactivate a subscription. It will no longer generate invoices.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Subscription UUID (required)' },
      },
      required: ['id'],
    },
  },

  // ============================================================================
  // CREDIT NOTES TOOLS
  // ============================================================================
  {
    name: 'teamleader_credit_notes_list',
    description: 'List credit notes from Teamleader Focus. Can filter by status (draft/booked), customer, department, invoice, or search term.',
    inputSchema: {
      type: 'object',
      properties: {
        term: { type: 'string', description: 'Search term' },
        status: { type: 'string', enum: ['draft', 'booked'], description: 'Filter by status' },
        department_id: { type: 'string', description: 'Filter by department UUID' },
        invoice_id: { type: 'string', description: 'Filter by linked invoice UUID' },
        customer_type: { type: 'string', enum: ['contact', 'company'], description: 'Customer type' },
        customer_id: { type: 'string', description: 'Customer UUID' },
        updated_since: { type: 'string', description: 'Only return credit notes updated after this date' },
        page_size: { type: 'number', description: 'Results per page (default: 20)' },
        page_number: { type: 'number', description: 'Page number (default: 1)' },
        sort_by: { type: 'string', description: 'Field to sort by' },
        sort_order: { type: 'string', enum: ['asc', 'desc'], description: 'Sort order (default: asc)' },
      },
    },
  },
  {
    name: 'teamleader_credit_note_info',
    description: 'Get detailed information about a specific credit note.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Credit note UUID (required)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_credit_note_download',
    description: 'Get download URL for a credit note PDF.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Credit note UUID (required)' },
        format: { type: 'string', enum: ['pdf'], description: 'Download format (default: pdf)' },
      },
      required: ['id'],
    },
  },

  // ============================================================================
  // NOTES TOOLS
  // ============================================================================
  {
    name: 'teamleader_notes_list',
    description: 'List internal notes attached to a company, contact, deal, project, meeting, invoice, quotation or another supported subject. Meeting reports are not notes: Teamleader stores them as a PDF file on the customer the report was attached to, so read them with teamleader_files_list and teamleader_file_download.',
    inputSchema: {
      type: 'object',
      properties: {
        subject_type: { type: 'string', enum: [...notes.NOTE_SUBJECT_TYPES], description: 'Subject type (required)' },
        subject_id: { type: 'string', description: 'Subject UUID (required)' },
        page_size: { type: 'number', description: 'Results per page (default: 20)' },
        page_number: { type: 'number', description: 'Page number (default: 1)' },
      },
      required: ['subject_type', 'subject_id'],
    },
  },
  {
    name: 'teamleader_note_create',
    description: 'Create an internal note on a company, contact, deal, project, meeting, invoice, quotation or another supported subject.',
    inputSchema: {
      type: 'object',
      properties: {
        subject_type: { type: 'string', enum: [...notes.NOTE_SUBJECT_TYPES], description: 'Subject type (required)' },
        subject_id: { type: 'string', description: 'Subject UUID (required)' },
        content: { type: 'string', description: 'Note text content (required)' },
        reminder_at: { type: 'string', description: 'Reminder datetime (optional)' },
      },
      required: ['subject_type', 'subject_id', 'content'],
    },
  },
  {
    name: 'teamleader_note_update',
    description: 'Update an existing note.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Note UUID (required)' },
        content: { type: 'string', description: 'Updated note text (required)' },
        reminder_at: { type: 'string', description: 'Reminder datetime, or null to remove' },
      },
      required: ['id', 'content'],
    },
  },

  {
    name: 'teamleader_note_delete',
    description: 'Permanently delete a note.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Note UUID (required)' },
      },
      required: ['id'],
    },
  },

  // ============================================================================
  // FILES TOOLS
  // ============================================================================
  {
    name: 'teamleader_files_list',
    description: 'List files attached to a company, contact, deal, invoice, credit note, product, project, or ticket.',
    inputSchema: {
      type: 'object',
      properties: {
        subject_type: { type: 'string', enum: ['company', 'contact', 'deal', 'invoice', 'creditNote', 'product', 'project', 'nextgenProject', 'ticket'], description: 'Subject type (required)' },
        subject_id: { type: 'string', description: 'Subject UUID (required)' },
        page_size: { type: 'number', description: 'Results per page (default: 20)' },
        page_number: { type: 'number', description: 'Page number (default: 1)' },
      },
      required: ['subject_type', 'subject_id'],
    },
  },
  {
    name: 'teamleader_file_info',
    description: 'Get metadata for a single file (name, mime type, size, folder, uploader).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'File UUID (required)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_file_download',
    description: 'Get a download link for a file. On the hosted server this is a link on teamleadermcp.weichie.app, valid 15 minutes, that streams the file from Teamleader: fetch it with curl (example_curl in the result) so the file never passes through the conversation.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'File UUID (required)' },
      },
      required: ['id'],
    },
  },

  {
    name: 'teamleader_file_upload_link',
    description: 'Get a one-time upload link to attach a file (quotation, signed quotation, plan, site photo) to a deal, company, contact or project. Preferred over teamleader_file_upload for anything but tiny files: send the file with plain curl from your shell (example_curl in the result, PUT or POST, no extra headers), so the bytes never pass through the conversation. The link is on teamleadermcp.weichie.app, valid 10 minutes, works once, max 20 MB (larger files return error file_too_large). Allowed: pdf, png, jpg, jpeg, heic, webp, dwg, dxf, zip, docx, xlsx (content is checked). The upload response returns file_id, subject and name.',
    inputSchema: {
      type: 'object',
      properties: {
        subject_type: { type: 'string', enum: ['deal', 'company', 'contact', 'project'], description: 'Entity type to attach the file to' },
        subject_id: { type: 'string', description: 'Entity UUID to attach the file to' },
        file_name: { type: 'string', description: 'Name to store in Teamleader, including extension, e.g. Plan gelijkvloers.pdf' },
        folder: { type: 'string', description: 'Folder name (optional, defaults to General)' },
      },
      required: ['subject_type', 'subject_id', 'file_name'],
    },
  },
  {
    name: 'teamleader_file_upload',
    description: 'Upload a file (e.g. a quotation PDF) and attach it to a deal, contact, company, invoice, credit note, project or ticket. Pass the file content base64 encoded (max 10 MB).',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'File name including extension, e.g. Offerte 2026-042.pdf' },
        subject_type: { type: 'string', enum: ['company', 'contact', 'deal', 'invoice', 'creditNote', 'nextgenProject', 'ticket'], description: 'Entity type to attach the file to' },
        subject_id: { type: 'string', description: 'Entity UUID to attach the file to' },
        folder: { type: 'string', description: 'Folder name (optional, defaults to General)' },
        content_base64: { type: 'string', description: 'File content, base64 encoded' },
      },
      required: ['name', 'subject_type', 'subject_id', 'content_base64'],
    },
  },
  {
    name: 'teamleader_file_delete',
    description: 'Permanently delete one file by its id. This cannot be undone: the file is removed from Teamleader for every user. Takes a single file id, no bulk delete. Use teamleader_files_list or teamleader_file_info first to confirm you have the right file.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID of the file to delete (required)' },
      },
      required: ['id'],
    },
  },
  // ============================================================================
  // USERS, TEAMS & DEPARTMENTS TOOLS
  // ============================================================================
  {
    name: 'teamleader_users_list',
    description: 'List users in Teamleader Focus. Can filter by status (active/deactivated) or search term.',
    inputSchema: {
      type: 'object',
      properties: {
        term: { type: 'string', description: 'Search term' },
        status: { type: 'string', enum: ['active', 'deactivated'], description: 'Filter by status (a single value; an array is accepted too)' },
        page_size: { type: 'number', description: 'Results per page (default: 20)' },
        page_number: { type: 'number', description: 'Page number (default: 1)' },
      },
    },
  },
  {
    name: 'teamleader_user_info',
    description: 'Get detailed information about a specific user.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'User UUID (required)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_user_me',
    description: 'Get the currently authenticated user.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'teamleader_teams_list',
    description: 'List all teams in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'teamleader_departments_list',
    description: 'List all departments in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },

  // ============================================================================
  // CALLS TOOLS
  // ============================================================================
  {
    name: 'teamleader_calls_list',
    description:
      'List scheduled and completed calls. Filter by related company (Teamleader only supports company as a "relates_to" filter, NOT contact or deal), by date range, or by call outcome. Each call in the response includes the linked deal as a separate `deal` field. To find calls linked to a specific deal, list calls for the deal\'s company and then filter the results client-side by `deal.id`.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'string', description: 'UUID of a related company. Only "company" is supported as a relates_to filter by the API.' },
        scheduled_after: { type: 'string', description: 'ISO date — only calls scheduled on or after this date' },
        scheduled_before: { type: 'string', description: 'ISO date — only calls scheduled on or before this date' },
        call_outcome_id: { type: 'string', description: 'Filter completed calls by outcome UUID' },
        page_size: { type: 'number', description: 'Results per page (default: 20, max: 100)' },
        page_number: { type: 'number', description: 'Page number (default: 1)' },
      },
    },
  },
  {
    name: 'teamleader_call_info',
    description: 'Get detailed information about a specific call.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Call UUID (required)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_call_create',
    description:
      'Schedule (add) a new call in Teamleader. The call is linked to a participant customer (contact OR company — NOT a deal directly), and optionally linked to a deal via the `deal_id` field. An assignee user is REQUIRED.',
    inputSchema: {
      type: 'object',
      properties: {
        customer_type: { type: 'string', enum: ['contact', 'company'], description: 'Type of the participant customer (required)' },
        customer_id: { type: 'string', description: 'UUID of the participant customer (required)' },
        assignee_id: { type: 'string', description: 'User UUID the call is assigned to (required)' },
        due_at: { type: 'string', description: 'ISO datetime when the call is scheduled, e.g. 2026-05-04T10:00:00+02:00 (required)' },
        description: { type: 'string', description: 'Call description (optional)' },
        deal_id: { type: 'string', description: 'Optional UUID of a deal to link the call to' },
      },
      required: ['customer_type', 'customer_id', 'assignee_id', 'due_at'],
    },
  },
  {
    name: 'teamleader_call_update',
    description: 'Update a scheduled call. All fields are optional except id. Pass deal_id: null to unlink the deal.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Call UUID (required)' },
        description: { type: 'string' },
        customer_type: { type: 'string', enum: ['contact', 'company'] },
        customer_id: { type: 'string' },
        assignee_id: { type: 'string', description: 'User UUID' },
        due_at: { type: 'string', description: 'ISO datetime' },
        deal_id: { type: ['string', 'null'], description: 'UUID, or null to unlink' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_call_complete',
    description:
      'Mark a call as complete, optionally with an outcome. To remove a call altogether, use teamleader_call_delete.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Call UUID (required)' },
        call_outcome_id: { type: 'string', description: 'Outcome UUID (fetch via callOutcomes if needed)' },
        outcome_summary: { type: 'string', description: 'Free-text summary of the outcome' },
      },
      required: ['id'],
    },
  },

  {
    name: 'teamleader_call_delete',
    description: 'Permanently delete a call. Use teamleader_call_complete instead when the call took place.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Call UUID (required)' },
      },
      required: ['id'],
    },
  },

  // ============================================================================
  // MEETINGS TOOLS
  // ============================================================================
  {
    name: 'teamleader_meetings_list',
    description:
      'List meetings (customer meetings with attendees, a project or milestone link and a report). Not the same as calendar events: use teamleader_events_list for the plain agenda. Filter by ids, employee, date range, milestone, nextgen project group, search term or recurrence. Sorted by scheduled_at.',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Meeting UUIDs' },
        employee_id: { type: 'string', description: 'User UUID: only meetings this user attends' },
        start_date: { type: 'string', description: 'YYYY-MM-DD: meetings from this date' },
        end_date: { type: 'string', description: 'YYYY-MM-DD: meetings until this date' },
        milestone_id: { type: 'string', description: 'Milestone UUID (legacy projects). Cannot be combined with group_id' },
        group_id: { type: 'string', description: 'Nextgen project group UUID. Cannot be combined with milestone_id' },
        term: { type: 'string', description: 'Search term' },
        recurrence_id: { type: 'string', description: 'Recurrence UUID: all occurrences of a recurring meeting' },
        sort_order: { type: 'string', enum: ['asc', 'desc'], description: 'Sort on scheduled_at (default: asc)' },
        include_tracked_time: { type: 'boolean', description: 'Include tracked_time per meeting' },
        page_size: { type: 'number', description: 'Results per page (default: 20)' },
        page_number: { type: 'number', description: 'Page number (default: 1)' },
      },
    },
  },
  {
    name: 'teamleader_meeting_info',
    description: 'Get detailed information about a specific meeting.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Meeting UUID (required)' },
        include_tracked_time: { type: 'boolean', description: 'Include tracked_time' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_meeting_schedule',
    description:
      'Schedule a new meeting in Teamleader. At least one attendee must be a user. Link it to a customer (contact or company), and optionally to a deal, a project (with an optional group inside that project) or a legacy milestone. project_id and milestone_id are mutually exclusive.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Meeting title (required)' },
        starts_at: { type: 'string', description: 'Start datetime, ISO 8601, e.g. 2026-12-04T10:00:00+01:00 (required)' },
        ends_at: { type: 'string', description: 'End datetime, ISO 8601 (required)' },
        attendees: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['user', 'contact'] }, id: { type: 'string', description: 'User or contact UUID' } }, required: ['type', 'id'] }, description: 'Attendees (required). At least one must be a user' },
        description: { type: 'string', description: 'Meeting description (optional)' },
        customer_type: { type: 'string', enum: ['contact', 'company'], description: 'Customer type (optional, with customer_id)' },
        customer_id: { type: 'string', description: 'Customer UUID (optional, with customer_type)' },
        location: { type: 'object', properties: { type: { type: 'string', description: 'Location type, e.g. contact or company when the meeting takes place at a customer address' }, id: { type: 'string', description: 'Contact or company UUID (requires address)' }, address: { type: 'object', properties: { line_1: { type: ['string', 'null'] }, postal_code: { type: ['string', 'null'] }, city: { type: ['string', 'null'] }, country: { type: 'string', description: 'Country code, e.g. BE' }, area_level_two_id: { type: 'string' } }, required: ['line_1', 'postal_code', 'city', 'country'] } }, required: ['type'], description: 'Where the meeting takes place (optional)' },
        project_id: { type: 'string', description: 'Project UUID (optional). Mutually exclusive with milestone_id' },
        group_id: { type: 'string', description: 'Group UUID inside project_id (optional). Requires project_id' },
        milestone_id: { type: 'string', description: 'Legacy milestone UUID (optional). Mutually exclusive with project_id' },
        deal_id: { type: 'string', description: 'Deal UUID (optional)' },
        work_order_id: { type: 'string', description: 'Work order UUID (optional)' },
        custom_fields: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'Custom field definition UUID' }, value: { description: 'Value: string, number, boolean, array of option ids, or { type, id } for a related object' } }, required: ['id', 'value'] }, description: 'Custom field values (optional)' },
      },
      required: ['title', 'starts_at', 'ends_at', 'attendees'],
    },
  },
  {
    name: 'teamleader_meeting_update',
    description:
      'Update a meeting. All fields are optional except id. When attendees are given, the list replaces the current one and must contain at least one user. Pass null (or an empty string) for description, customer_id, project_id, group_id, milestone_id or deal_id to clear it.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Meeting UUID (required)' },
        title: { type: 'string' },
        starts_at: { type: 'string', description: 'ISO 8601 datetime' },
        ends_at: { type: 'string', description: 'ISO 8601 datetime' },
        description: { type: ['string', 'null'] },
        attendees: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['user', 'contact'] }, id: { type: 'string', description: 'User or contact UUID' } }, required: ['type', 'id'] } },
        customer_type: { type: 'string', enum: ['contact', 'company'], description: 'Customer type (with customer_id)' },
        customer_id: { type: ['string', 'null'], description: 'Customer UUID, or null to remove the customer' },
        location: { type: 'object', properties: { type: { type: 'string', description: 'Location type, e.g. contact or company when the meeting takes place at a customer address' }, id: { type: 'string', description: 'Contact or company UUID (requires address)' }, address: { type: 'object', properties: { line_1: { type: ['string', 'null'] }, postal_code: { type: ['string', 'null'] }, city: { type: ['string', 'null'] }, country: { type: 'string', description: 'Country code, e.g. BE' }, area_level_two_id: { type: 'string' } }, required: ['line_1', 'postal_code', 'city', 'country'] } }, required: ['type'], description: 'Where the meeting takes place (optional)' },
        project_id: { type: ['string', 'null'], description: 'Project UUID, or null. Mutually exclusive with milestone_id' },
        group_id: { type: ['string', 'null'], description: 'Group UUID inside project_id, or null. Requires project_id' },
        milestone_id: { type: ['string', 'null'], description: 'Legacy milestone UUID, or null' },
        deal_id: { type: ['string', 'null'], description: 'Deal UUID, or null to unlink' },
        custom_fields: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'Custom field definition UUID' }, value: { description: 'Value: string, number, boolean, array of option ids, or { type, id } for a related object' } }, required: ['id', 'value'] }, description: 'Custom field values (optional)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_meeting_complete',
    description: 'Mark a meeting as complete.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Meeting UUID (required)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_meeting_delete',
    description: 'Permanently delete a meeting.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Meeting UUID (required)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_meeting_create_report',
    description:
      'Create a report for a meeting and attach it to a contact, company or deal. The report holds a summary and optional custom field values. Teamleader cannot edit a report afterwards: it stores it as a PDF in the "Afspraakverslagen" folder of the record it is attached to. To correct a report, use teamleader_meeting_report_update (it creates a new report and deletes the old PDF). For anything that must stay editable, use teamleader_note_create with subject_type meeting instead. The response includes the file_id and file_name of the generated PDF when it was found; read the report back with teamleader_meeting_report_info. Reading a report back through the API is only reliable shortly after creation: later the PDF download may come back empty while the report stays visible in Teamleader. To keep the text retrievable, also store it as a note on the meeting (teamleader_note_create with subject_type meeting).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Meeting UUID (required)' },
        attach_to_type: { type: 'string', enum: ['contact', 'company', 'deal'], description: 'Where the report is attached (required)' },
        attach_to_id: { type: 'string', description: 'UUID of the contact, company or deal (required)' },
        summary: { type: 'string', description: 'Report summary (optional)' },
        custom_fields: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'Custom field definition UUID' }, value: { description: 'Value: string, number, boolean, array of option ids, or { type, id } for a related object' } }, required: ['id', 'value'] }, description: 'Custom field values (optional)' },
      },
      required: ['id', 'attach_to_type', 'attach_to_id'],
    },
  },

  {
    name: 'teamleader_meeting_report_update',
    description:
      'Replace a meeting report with corrected content. Teamleader cannot edit a report, so this creates a NEW report on the same meeting and, only after the new PDF exists and is readable, deletes the previous report PDF. The previous PDF is gone for good, and for every update a line "file added" stays in the activity timeline of the customer (Teamleader keeps it even after the old PDF is deleted). Always ask the user for explicit confirmation before calling this tool. For small changes or additions, prefer teamleader_note_create with subject_type meeting. The previous PDF is the last report this server stored for the meeting, or pass previous_report_id or previous_file_id (from teamleader_meeting_report_info); it must be a report PDF on the same contact, company or deal. The previous PDF is checked by its metadata only, so this also works when its download has become empty. summary is the full new report text, not a diff. Reading a report back through the API is only reliable shortly after creation: later the PDF download may come back empty while the report stays visible in Teamleader. To keep the text retrievable, also store it as a note on the meeting (teamleader_note_create with subject_type meeting).',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Meeting UUID (required)' },
        attach_to_type: { type: 'string', enum: ['contact', 'company', 'deal'], description: 'Record the report is attached to, same as the previous report (required)' },
        attach_to_id: { type: 'string', description: 'UUID of that contact, company or deal (required)' },
        summary: { type: 'string', description: 'Full corrected report text' },
        custom_fields: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'Custom field definition UUID' }, value: { description: 'Value: string, number, boolean, array of option ids, or { type, id } for a related object' } }, required: ['id', 'value'] }, description: 'Custom field values (optional)' },
        previous_report_id: { type: 'string', description: 'Report id of the report to replace (optional)' },
        previous_file_id: { type: 'string', description: 'File id of the PDF to replace (optional, wins over previous_report_id)' },
      },
      required: ['id', 'attach_to_type', 'attach_to_id'],
    },
  },

  {
    name: 'teamleader_meeting_report_info',
    description:
      'Read back a meeting report (read-only). Teamleader has no endpoint for reports, so this finds the PDF Teamleader generated and returns its text plus file_id and file_name. Pass report_id (the id teamleader_meeting_create_report returned; works for reports created through this server), or meeting_id (searches the PDF by the meeting date on the meeting customer, or on subject_type + subject_id when given), or subject_type + subject_id + date (YYYY-MM-DD) for older reports. Reading a report back through the API is only reliable shortly after creation: later the PDF download may come back empty while the report stays visible in Teamleader. To keep the text retrievable, also store it as a note on the meeting (teamleader_note_create with subject_type meeting). When the download is empty, this returns download_empty: true with a message instead of text.',
    inputSchema: {
      type: 'object',
      properties: {
        report_id: { type: 'string', description: 'meetingReport UUID returned by teamleader_meeting_create_report' },
        meeting_id: { type: 'string', description: 'Meeting UUID; the report date is taken from the meeting' },
        subject_type: { type: 'string', enum: ['contact', 'company', 'deal'], description: 'Record the report was attached to' },
        subject_id: { type: 'string', description: 'UUID of that contact, company or deal' },
        date: { type: 'string', description: 'Report date YYYY-MM-DD (as in the PDF name), when there is no meeting_id' },
      },
    },
  },

  // ============================================================================
  // TAGS TOOLS
  // ============================================================================
  {
    name: 'teamleader_tags_list',
    description: 'List all tags in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        page_size: { type: 'number', description: 'Results per page (default: 20)' },
        page_number: { type: 'number', description: 'Page number (default: 1)' },
      },
    },
  },

  // ============================================================================
  // CUSTOM FIELDS TOOLS
  // ============================================================================
  {
    name: 'teamleader_custom_fields_list',
    description: 'List custom field definitions. Filter by context (entity type they belong to).',
    inputSchema: {
      type: 'object',
      properties: {
        context: { type: 'string', enum: ['contact', 'company', 'deal', 'project', 'milestone', 'product', 'invoice', 'subscription', 'creditNote', 'ticket'], description: 'Entity type to list custom fields for' },
        page_size: { type: 'number', description: 'Results per page (default: 20)' },
        page_number: { type: 'number', description: 'Page number (default: 1)' },
      },
    },
  },
  {
    name: 'teamleader_custom_field_info',
    description: 'Get detailed information about a specific custom field definition.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Custom field definition UUID (required)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_custom_field_create',
    description: 'Create a new custom field definition in Teamleader Focus.',
    inputSchema: {
      type: 'object',
      properties: {
        context: { type: 'string', enum: ['contact', 'company', 'deal', 'project', 'milestone', 'product', 'invoice', 'subscription', 'creditNote', 'ticket'], description: 'Entity type this custom field belongs to' },
        label: { type: 'string', description: 'Label for the custom field' },
        type: { type: 'string', enum: ['single_line', 'multi_line', 'single_select', 'multi_select', 'date', 'money', 'number', 'boolean', 'url', 'email', 'integer'], description: 'Data type of the custom field' },
        required: { type: 'boolean', description: 'Whether the field is required (default: false)' },
        configuration: { type: 'object', properties: { options: { type: 'array', items: { type: 'string' }, description: 'Options for single_select or multi_select fields' } }, description: 'Configuration (e.g. options for select fields)' },
      },
      required: ['context', 'label', 'type'],
    },
  },

  // ============================================================================
  // TASKS TOOLS (standalone)
  // ============================================================================
  {
    name: 'teamleader_tasks_list',
    description: 'List standalone tasks. Can filter by assignee, customer, completion, or due date range. Teamleader tasks are either open or completed; there is no other status.',
    inputSchema: {
      type: 'object',
      properties: {
        term: { type: 'string', description: 'Searches for a term in the task description' },
        assignee_id: { type: 'string', description: 'Tasks assigned to this user UUID (or to one of their teams)' },
        customer_type: { type: 'string', enum: ['contact', 'company'], description: 'Customer type' },
        customer_id: { type: 'string', description: 'Customer UUID' },
        completed: { type: 'boolean', description: 'true = only completed tasks, false = only open tasks' },
        status: { type: 'string', enum: ['to_do', 'done'], description: 'Alias for completed: to_do = open, done = completed' },
        due_from: { type: 'string', description: 'Tasks due on or after this date (YYYY-MM-DD)' },
        due_by: { type: 'string', description: 'Tasks due on or before this date (YYYY-MM-DD)' },
        page_size: { type: 'number', description: 'Results per page (default: 20)' },
        page_number: { type: 'number', description: 'Page number (default: 1)' },
        sort_by: { type: 'string', enum: ['created_at', 'due_on'], description: 'Field to sort by' },
        sort_order: { type: 'string', enum: ['asc', 'desc'], description: 'Sort order (default: asc)' },
      },
    },
  },
  {
    name: 'teamleader_task_info',
    description: 'Get detailed information about a specific standalone task. Also takes the subject ID of a time entry with subject type todo.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Task UUID (required)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_task_create',
    description: 'Create a new standalone task. A task can be linked to a customer (contact or company) and, in addition, to a deal, project, milestone or ticket.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Task title (required)' },
        description: { type: 'string', description: 'Task description' },
        due_on: { type: 'string', description: 'Due date (YYYY-MM-DD)' },
        assignee_type: { type: 'string', enum: ['user', 'team'], description: 'Assignee type' },
        assignee_id: { type: 'string', description: 'Assignee user or team UUID' },
        customer_type: { type: 'string', enum: ['contact', 'company'], description: 'Customer type' },
        customer_id: { type: 'string', description: 'Customer UUID' },
        deal_id: { type: 'string', description: 'Deal UUID to link the task to' },
        project_id: { type: 'string', description: 'Project UUID (new projects module) to link the task to' },
        milestone_id: { type: 'string', description: 'Milestone UUID (legacy projects module) to link the task to' },
        ticket_id: { type: 'string', description: 'Ticket UUID to link the task to' },
        work_type_id: { type: 'string', description: 'Work type UUID' },
        estimated_duration_minutes: { type: 'number', description: 'Estimated duration in minutes' },
      },
      required: ['title'],
    },
  },
  {
    name: 'teamleader_task_update',
    description: 'Update a standalone task.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Task UUID (required)' },
        title: { type: 'string', description: 'Task title' },
        description: { type: 'string', description: 'Task description' },
        due_on: { type: 'string', description: 'Due date (YYYY-MM-DD)' },
        assignee_type: { type: 'string', enum: ['user', 'team'], description: 'Assignee type' },
        assignee_id: { type: 'string', description: 'Assignee user or team UUID' },
        customer_type: { type: 'string', enum: ['contact', 'company'], description: 'Customer type' },
        customer_id: { type: 'string', description: 'Customer UUID' },
        deal_id: { type: 'string', description: 'Deal UUID to link the task to (or move it to another deal)' },
        project_id: { type: 'string', description: 'Project UUID (new projects module)' },
        milestone_id: { type: 'string', description: 'Milestone UUID (legacy projects module)' },
        ticket_id: { type: 'string', description: 'Ticket UUID' },
        work_type_id: { type: 'string', description: 'Work type UUID (see teamleader_work_types_list)' },
        estimated_duration_minutes: { type: 'number', description: 'Estimated duration in minutes' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_task_complete',
    description: 'Mark a standalone task as complete.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Task UUID (required)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_task_reopen',
    description: 'Reopen a completed standalone task.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Task UUID (required)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'teamleader_task_delete',
    description: 'Delete a standalone task.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Task UUID (required)' },
      },
      required: ['id'],
    },
  },
  // ============================================================================
  // PLANNING (read-only)
  // ============================================================================
  {
    name: 'teamleader_plannable_items_list',
    description: 'List plannable items (tasks, meetings, calls, days off) with total, planned and unplanned minutes. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Plannable item UUIDs' },
        types: { type: 'array', items: { type: 'string', enum: ['closingDay', 'dayOffType', 'meeting', 'task', 'call', 'externalEvent'] }, description: 'Source types' },
        term: { type: 'string', description: 'Search term' },
        start_date: { type: 'string', description: 'YYYY-MM-DD' },
        end_date: { type: 'string', description: 'YYYY-MM-DD' },
        project_ids: { type: 'array', items: { type: 'string' }, description: 'Project UUIDs' },
        assignees: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['user', 'team'] }, id: { type: 'string' } }, required: ['type', 'id'] }, description: 'Users or teams, e.g. [{"type":"user","id":"<uuid>"}]' },
        work_type_ids: { type: 'array', items: { type: 'string' }, description: 'Work type UUIDs' },
        completion_statuses: { type: 'array', items: { type: 'string', enum: ['to_do', 'done'] } },
        planned_time_statuses: { type: 'array', items: { type: 'string', enum: ['unplanned', 'partially_planned', 'fully_planned', 'overbooked'] } },
        page_size: { type: 'number', description: 'Items per page (default 20, max 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },
  {
    name: 'teamleader_reservations_list',
    description: 'List reservations (planned time blocks in the Teamleader planning) with date, duration, assignee and plannable item. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        start_date: { type: 'string', description: 'YYYY-MM-DD' },
        end_date: { type: 'string', description: 'YYYY-MM-DD' },
        assignees: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['user', 'team'] }, id: { type: 'string' } }, required: ['type', 'id'] }, description: 'Users or teams, e.g. [{"type":"user","id":"<uuid>"}]' },
        plannable_item_ids: { type: 'array', items: { type: 'string' }, description: 'Plannable item UUIDs' },
        project_ids: { type: 'array', items: { type: 'string' }, description: 'Project UUIDs' },
        work_type_ids: { type: 'array', items: { type: 'string' }, description: 'Work type UUIDs' },
        source_types: { type: 'array', items: { type: 'string', enum: ['call', 'closingDay', 'dayOffType', 'externalEvent', 'meeting', 'task'] } },
        term: { type: 'string', description: 'Search term' },
        page_size: { type: 'number', description: 'Items per page (default 20, max 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },
  {
    name: 'teamleader_user_availability',
    description: 'Available versus planned time per user for a period. mode=total (default) gives one row per user, mode=daily one row per user per day (max 100 days). Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        start_date: { type: 'string', description: 'YYYY-MM-DD (required)' },
        end_date: { type: 'string', description: 'YYYY-MM-DD (required)' },
        mode: { type: 'string', enum: ['total', 'daily'], description: 'Default total' },
        full: FULL_PROPERTY,
        assignees: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['user', 'team'] }, id: { type: 'string' } }, required: ['type', 'id'] }, description: 'Users or teams, e.g. [{"type":"user","id":"<uuid>"}]' },
        page_size: { type: 'number', description: 'Items per page (default 20, max 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
      required: ['start_date', 'end_date'],
    },
  },
  {
    name: 'teamleader_user_days_off_list',
    description: 'List the days off of one user (start, end, leave type, approval status). Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        user_id: { type: 'string', description: 'User UUID (required)' },
        starts_after: { type: 'string', description: 'Start of the period (YYYY-MM-DD)' },
        ends_before: { type: 'string', description: 'End of the period (YYYY-MM-DD)' },
        page_size: { type: 'number', description: 'Items per page (default 20, max 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
      required: ['user_id'],
    },
  },
  {
    name: 'teamleader_closing_days_list',
    description: 'List the closing days of the account. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        date_after: { type: 'string', description: 'Only closing days on or after this date (YYYY-MM-DD)' },
        date_before: { type: 'string', description: 'Only closing days on or before this date (YYYY-MM-DD)' },
        page_size: { type: 'number', description: 'Items per page (default 20, max 100)', minimum: 1, maximum: 100 },
        page_number: { type: 'number', description: 'Page number (starts at 1)', minimum: 1 },
      },
    },
  },
  {
    name: 'teamleader_day_off_types_list',
    description: 'List the day off types of the account (id and name), for reading days off. Read-only.',
    inputSchema: { type: 'object', properties: {} },
  },
];

// Every list tool takes full=true for the raw JSON; the default is a compact summary.
for (const tool of TOOLS as Array<{ name: string; inputSchema: { properties?: Record<string, unknown> } }>) {
  if (isListTool(tool.name) && tool.inputSchema.properties && !tool.inputSchema.properties.full) {
    tool.inputSchema.properties.full = FULL_PROPERTY;
  }
}

/**
 * Token refresh callback type
 * Returns the new access token after refresh
 */
type TokenRefreshCallback = () => Promise<string>;

/**
 * Per-request scope context. When omitted, the server is in legacy mode
 * (full access — used by stdio CLI and by `UUID_DEPRECATION_PHASE=none`).
 *
 * - `scopes`: OAuth scope strings (`tl:<group>.<mode>`). When set, tools/list
 *   is filtered to entries the token may call, and tools/call rejects calls
 *   that fall outside the permitted scope set.
 * - `toolAllowlist`: optional per-token whitelist of tool names. null = no
 *   per-tool restriction beyond scope.
 * - `deprecationPhase`: applies only to the legacy UUID endpoint.
 *     - 'none'         — unchanged behaviour, write tools work
 *     - 'readonly'     — write tools return an MCP error pointing at migrate
 *     - 'migrate-only' — tools/list shrinks to a single `teamleader_migrate`
 * - `migrateUrl`: surfaced in deprecation error messages so the LLM can
 *   relay it to the user.
 * - `deprecationDates`: optional ISO dates (YYYY-MM-DD) for the readonly and
 *   shutdown milestones. Only used to phrase the messages — the active phase
 *   is always driven by `deprecationPhase`. Omit them and the messages simply
 *   drop the date, so a shifted planning can never leak a stale one.
 */
export interface ScopeContext {
  scopes?: readonly string[];
  toolAllowlist?: readonly string[] | null;
  deprecationPhase?: 'none' | 'readonly' | 'migrate-only';
  migrateUrl?: string;
  deprecationDates?: { readonly?: string; shutdown?: string };
  /**
   * The person this connection acts as, when it uses their own Teamleader
   * token. Named in a refusal so the message says whose rights fell short.
   * null = calling with the company-wide token.
   */
  actor?: { email: string | null } | null;
  /**
   * Issues secret file links on our own domain (hosted server only). Absent
   * in the stdio CLI, where file_download falls back to Teamleader's own URL.
   */
  fileLinks?: FileLinkIssuer;
  /**
   * Remembers which PDF Teamleader generated for a meeting report (hosted
   * server only). Absent in the stdio CLI: reading back then searches by name.
   */
  meetingReports?: meetingReports.MeetingReportStore;
  /**
   * Teamleader SQL add-on. Present only when the tenant has the add-on
   * active; the SQL tools are listed and callable only then.
   */
  sqlAddon?: SqlAddon;
  /** Called once per tools/call, as soon as the handler starts on it. */
  onToolStart?: (requestId: string | number) => void;
  /** Called once per tools/call, as soon as the handler has an outcome. */
  onToolOutcome?: (outcome: ToolOutcome) => void;
}

export interface ToolOutcome extends AuditOutcome {
  toolName: string;
  requestId: string | number;
  responseMs: number;
}

function buildMigrateTool(shutdownDate?: string) {
  const when = shutdownDate ? ` as of ${shutdownDate}` : '';
  return {
    name: 'teamleader_migrate',
    description:
      `This Teamleader MCP endpoint has been deprecated${when}. Migrate to OAuth to keep using the server: call this tool or visit the migration URL.`,
    inputSchema: { type: 'object', properties: {} },
  };
}

export function createServer(
  client: TeamleaderClient,
  onTokenRefresh?: TokenRefreshCallback,
  context: ScopeContext = {},
): Server {
  const server = new Server(
    {
      name: 'teamleader-mcp',
      title: 'Teamleader Focus',
      version: '2.4.3',
      websiteUrl: 'https://github.com/Weichie-com/teamleader-mcp',
      icons: [
        {
          src: 'https://focus.teamleader.eu/favicon.ico',
          mimeType: 'image/x-icon',
        },
      ],
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  /**
   * Execute an API call with automatic retry on 401 (token expired)
   */
  async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      // If we get a 401 and can refresh, try once more
      if (
        error instanceof TeamleaderApiError &&
        error.status === 401 &&
        onTokenRefresh
      ) {
        console.error('[Server] Got 401, attempting token refresh...');
        const newToken = await onTokenRefresh();
        client.setAccessToken(newToken);
        console.error('[Server] Token refreshed, retrying request...');
        return await fn();
      }

      // A 403 is Teamleader applying its own permissions — the only place a
      // right is ever observed, since there is no API to ask in advance.
      // Retrying cannot help, so say whose rights fell short and who can
      // change it, instead of relaying a bare API error.
      if (error instanceof TeamleaderApiError && error.status === 403) {
        const refusal = new McpError(ErrorCode.InvalidRequest, `Teamleader 403: ${permissionMessage(error)}`);
        // Lets the audit log record it as tl_403 rather than as a protocol error.
        (refusal as McpError & { teamleaderStatus?: number }).teamleaderStatus = 403;
        throw refusal;
      }

      throw error;
    }
  }

  /** Whether this connection's scopes and allowlist let it call the given tool. */
  function mayCall(toolName: string): boolean {
    if (context.scopes === undefined) return true;
    if (context.toolAllowlist && !context.toolAllowlist.includes(toolName)) return false;
    return permits(context.scopes, toolName).ok;
  }

  /**
   * Phrase a Teamleader refusal as a rights problem rather than a broken
   * integration — that distinction is the whole support ticket.
   */
  function permissionMessage(error: TeamleaderApiError): string {
    const who = context.actor?.email
      ? `Teamleader refused this request for ${context.actor.email}.`
      : 'Teamleader refused this request.';
    const detail = error.message && error.message !== 'Unknown API error' ? ` ${error.message}.` : '';

    return (
      `${who}${detail} That account does not have access to this part of Teamleader. ` +
      'A Teamleader administrator can grant it. The MCP connection itself is fine and other ' +
      'tools still work, so there is no point in retrying this one.'
    );
  }

  const appUrl = process.env.APP_URL ?? 'https://teamleadermcp.weichie.app';
  const migrateUrl = context.migrateUrl ?? `${appUrl}/migrate`;

  // List available tools — filtered by scopes / allowlist / deprecation phase.
  async function buildToolList(): Promise<Array<{ name: string; description: string; inputSchema: unknown }>> {
    // Hard deprecation: only the migrate helper is exposed.
    if (context.deprecationPhase === 'migrate-only') {
      return [buildMigrateTool(context.deprecationDates?.shutdown)];
    }

    let tools = TOOLS as Array<{ name: string; description: string; inputSchema: unknown }>;
    // Listed only while the add-on is active and this person may use SQL;
    // checked on every tools/list, never remembered from the session start.
    if (context.sqlAddon && (await sqlAccessDecision(context.sqlAddon)) === 'ok') {
      tools = [...tools, ...SQL_TOOLS];
    }

    // Scope-based filtering (only when a scope set was provided).
    if (context.scopes !== undefined) {
      tools = filterToolsByScopes(tools, context.scopes, context.toolAllowlist ?? null);
    } else if (context.toolAllowlist) {
      tools = tools.filter((t) => context.toolAllowlist!.includes(t.name));
    }

    // Read-only window: keep write tools listed but flag them so the LLM
    // surfaces the migration prompt up-front instead of after a failed call.
    if (context.deprecationPhase === 'readonly') {
      tools = tools.map((t) => {
        if (toolMode(t.name) === 'write') {
          return {
            ...t,
            description:
              `⚠️ DEPRECATED on this connection: this write tool is disabled until you migrate to OAuth. Migrate at ${migrateUrl} to keep write access. — ${t.description}`,
          };
        }
        return t;
      });
    }

    // Steer counts and aggregates to SQL, only when SQL is really offered.
    if (tools.some((t) => t.name === 'teamleader_sql')) {
      tools = tools.map((t) =>
        SQL_MIRRORED_LIST_TOOLS.has(t.name) ? { ...t, description: `${t.description} ${SQL_LIST_HINT}` } : t
      );
    }

    return tools;
  }

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: await buildToolList() }));

  // Server instructions carry the SQL routing rule, decided per session at
  // initialize with the same checks as tools/list (add-on, access, scopes).
  const sdkInitialize = (server as unknown as { _oninitialize: (r: InitializeRequest) => Promise<InitializeResult> })._oninitialize.bind(server);
  server.setRequestHandler(InitializeRequestSchema, async (request) => {
    const sqlOffered = context.sqlAddon !== undefined && (await buildToolList()).some((t) => t.name === 'teamleader_sql');
    (server as unknown as { _instructions?: string })._instructions = sqlOffered ? SQL_INSTRUCTIONS : undefined;
    return sdkInitialize(request);
  });

  // Handle tool calls — gate on scopes + deprecation phase.
  const handleToolCall = async (request: { params: { name: string; arguments?: Record<string, unknown> } }) => {
    const { name } = request.params;
    let args = request.params.arguments;

    // Migrate-only phase: every call returns the migration helper response.
    if (context.deprecationPhase === 'migrate-only') {
      return {
        content: [
          {
            type: 'text',
            text: `This Teamleader MCP endpoint has been deprecated. Migrate to OAuth at ${migrateUrl} to continue using the server.`,
          },
        ],
        isError: true,
      };
    }

    // Read-only phase: refuse write calls but pass reads through.
    if (context.deprecationPhase === 'readonly' && toolMode(name) === 'write') {
      return {
        content: [
          {
            type: 'text',
            text: `Write access on this legacy MCP endpoint is disabled${context.deprecationDates?.readonly ? ` since ${context.deprecationDates.readonly}` : ''}. Migrate to OAuth at ${migrateUrl} to keep write access. Read tools still work on this connection.`,
          },
        ],
        isError: true,
      };
    }

    // OAuth context — verify scope + allowlist.
    if (context.scopes !== undefined) {
      if (context.toolAllowlist && !context.toolAllowlist.includes(name)) {
        return {
          content: [{ type: 'text', text: `Tool "${name}" is not in this credential's tool allowlist.` }],
          isError: true,
        };
      }
      const decision = permits(context.scopes, name);
      if (!decision.ok) {
        const detail =
          decision.reason === 'unknown_tool'
            ? `Tool "${name}" is not recognised.`
            : `Tool "${name}" requires scope "${decision.needed}" which this token does not have.`;
        return { content: [{ type: 'text', text: detail }], isError: true };
      }
    }

    // SQL add-on tools never touch the Teamleader API, only the tenant's mirror.
    if ((SQL_TOOL_NAMES as readonly string[]).includes(name)) {
      const decision = await sqlAccessDecision(context.sqlAddon);
      if (!context.sqlAddon || decision === 'inactive') {
        return {
          content: [{ type: 'text', text: `Tool "${name}" is not available: the SQL add-on is not active for this account.` }],
          isError: true,
        };
      }
      if (decision === 'denied') {
        auditDenied(context.sqlAddon, args);
        return { content: [{ type: 'text', text: SQL_NO_ACCESS_MESSAGE }], isError: true };
      }
      return name === 'teamleader_sql'
        ? runSqlTool(context.sqlAddon, args)
        : runSqlSchemaTool(context.sqlAddon);
    }

    // Wrap entire tool execution for automatic retry on 401
    // List tools: ask Teamleader for the total, and give compact text unless full=true.
    const listTool = isListTool(name);
    const toolDef = (TOOLS as Array<{ name: string; inputSchema: { properties?: Record<string, unknown> } }>).find((t) => t.name === name);
    if (listTool) {
      args = normalizeListArgs(name, toolDef?.inputSchema.properties, args);
    }
    const wantFull = listTool && args?.full === true;
    if (listTool && args && 'full' in args && name !== 'teamleader_deals_list') {
      const { full: _full, ...rest } = args;
      args = rest;
    }

    const executeTool = async (client: TeamleaderClient) => {
      switch (name) {
        // =====================================================================
        // CALENDAR TOOLS
        // =====================================================================
        case 'teamleader_events_list': {
          const { page_size, page_number, ...rest } = args as Record<string, unknown>;
          const filter = rest as calendar.EventsListFilter;
          const page = (page_size || page_number) ? { size: page_size as number || 20, number: page_number as number || 1 } : undefined;
          const result = await calendar.listEvents(client, filter, page);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_event_info': {
          const { id } = args as { id: string };
          const result = await calendar.getEventInfo(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_event_create': {
          const input = args as calendar.EventCreateInput;
          const result = await calendar.createEvent(client, input);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_event_update': {
          const { id, ...input } = args as { id: string } & Partial<calendar.EventCreateInput>;
          await calendar.updateEvent(client, id, input);
          return { content: [{ type: 'text', text: 'Event updated successfully' }] };
        }
        case 'teamleader_event_cancel': {
          const { id } = args as { id: string };
          await calendar.cancelEvent(client, id);
          return { content: [{ type: 'text', text: 'Event cancelled successfully' }] };
        }

        // =====================================================================
        // CONTACTS TOOLS
        // =====================================================================
        case 'teamleader_contacts_list': {
          const { sort_by, sort_order, page_size, page_number, ...rest } = args as Record<string, unknown>;
          const filter = rest as contacts.ContactsListFilter;
          const page = (page_size || page_number) ? { size: page_size as number || 20, number: page_number as number || 1 } : undefined;
          const sort = sort_by ? [{ field: sort_by as 'added_at' | 'name' | 'updated_at', order: (sort_order as 'asc' | 'desc') || 'asc' }] : undefined;
          const result = await contacts.listContacts(client, filter, page, sort);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_contact_info': {
          const { id } = args as { id: string };
          const result = await contacts.getContactInfo(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_contact_create': {
          const input = args as Parameters<typeof contacts.createContact>[1];
          const result = await contacts.createContact(client, input);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_contact_update': {
          const { id, ...input } = args as { id: string } & Record<string, unknown>;
          await contacts.updateContact(client, id, input);
          return { content: [{ type: 'text', text: 'Contact updated successfully' }] };
        }
        case 'teamleader_contact_tag': {
          const { id, tags } = args as { id: string; tags: string[] };
          await contacts.tagContact(client, id, tags);
          return { content: [{ type: 'text', text: 'Tags added to contact successfully' }] };
        }
        case 'teamleader_contact_untag': {
          const { id, tags } = args as { id: string; tags: string[] };
          await contacts.untagContact(client, id, tags);
          return { content: [{ type: 'text', text: 'Tags removed from contact successfully' }] };
        }
        case 'teamleader_contact_delete': {
          const { id } = args as { id: string };
          await contacts.deleteContact(client, id);
          return { content: [{ type: 'text', text: 'Contact deleted successfully' }] };
        }
        case 'teamleader_contact_link_to_company': {
          const { contact_id, company_id, position, is_primary } = args as {
            contact_id: string;
            company_id: string;
            position?: string;
            is_primary?: boolean;
          };
          await contacts.linkContactToCompany(client, contact_id, company_id, { position, is_primary });
          return { content: [{ type: 'text', text: 'Contact linked to company successfully' }] };
        }

        // =====================================================================
        // COMPANIES TOOLS
        // =====================================================================
        case 'teamleader_companies_list': {
          const { sort_by, sort_order, page_size, page_number, name, ...rest } = args as Record<string, unknown>;
          // companies.list has no name filter; term searches the name (official API spec)
          if (name !== undefined && rest.term === undefined) rest.term = name;
          const filter = rest as companies.CompaniesListFilter;
          const page = (page_size || page_number) ? { size: page_size as number || 20, number: page_number as number || 1 } : undefined;
          const sort = sort_by ? [{ field: sort_by as 'name' | 'added_at' | 'updated_at', order: (sort_order as 'asc' | 'desc') || 'asc' }] : undefined;
          const result = await companies.listCompanies(client, filter, page, sort);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_company_info': {
          const { id } = args as { id: string };
          const result = await companies.getCompanyInfo(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_company_create': {
          const input = args as companies.CompanyCreateInput;
          const result = await companies.createCompany(client, input);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_company_update': {
          const input = args as companies.CompanyUpdateInput;
          await companies.updateCompany(client, input);
          return { content: [{ type: 'text', text: 'Company updated successfully' }] };
        }
        case 'teamleader_company_delete': {
          const { id } = args as { id: string };
          await companies.deleteCompany(client, id);
          return { content: [{ type: 'text', text: 'Company deleted successfully' }] };
        }
        case 'teamleader_company_tag': {
          const { id, tags } = args as { id: string; tags: string[] };
          await companies.tagCompany(client, id, tags);
          return { content: [{ type: 'text', text: 'Tags added to company successfully' }] };
        }
        case 'teamleader_company_untag': {
          const { id, tags } = args as { id: string; tags: string[] };
          await companies.untagCompany(client, id, tags);
          return { content: [{ type: 'text', text: 'Tags removed from company successfully' }] };
        }

        // =====================================================================
        // DEALS TOOLS
        // =====================================================================
        case 'teamleader_deals_list': {
          const { customer_type, customer_id, sort_by, sort_order, page_size, page_number, purchase_order_number, full, ...rest } = args as Record<string, unknown>;
          const filter: deals.DealsListFilter = { ...rest };
          if (customer_type && customer_id) {
            filter.customer = { type: customer_type as 'contact' | 'company', id: customer_id as string };
          }
          const page = (page_size || page_number) ? { size: page_size as number || 20, number: page_number as number || 1 } : undefined;
          if (sort_by && !deals.DEAL_SORT_FIELDS.includes(sort_by as deals.DealSortField)) {
            throw new Error(`Unsupported sort field "${String(sort_by)}" for deals. Teamleader only sorts deals on: ${deals.DEAL_SORT_FIELDS.join(', ')}. Use updated_since to get recently changed deals.`);
          }
          const sort = sort_by ? [{ field: sort_by as deals.DealSortField, order: (sort_order as 'asc' | 'desc') || 'asc' }] : undefined;
          if (typeof purchase_order_number === 'string' && purchase_order_number.trim() !== '') {
            const found = await deals.findDealsByPurchaseOrder(client, purchase_order_number, filter, sort);
            const note = found.scan.complete
              ? `PO match on all matching deals (${found.scan.pages} page(s) scanned).`
              : `PO match on the first ${found.scan.pages * 100} deals only; narrow the filters (status, customer, updated_since) to scan the rest.`;
            return { content: [{ type: 'text', text: full ? JSON.stringify({ ...found, note }, null, 2) : `${note}\n${deals.compactDeals(found)}` }] };
          }
          const result = await deals.listDeals(client, filter, page, sort);
          return { content: [{ type: 'text', text: full ? JSON.stringify(result, null, 2) : deals.compactDeals(result) }] };
        }
        case 'teamleader_deal_info': {
          const { id } = args as { id: string };
          const result = await deals.getDealInfo(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_deal_create': {
          const { customer_type, customer_id, contact_person_id, estimated_value, ...rest } = args as Record<string, unknown>;
          const input: deals.DealCreateInput = {
            ...rest as Omit<deals.DealCreateInput, 'lead' | 'estimated_value'>,
            lead: {
              customer: { type: customer_type as 'contact' | 'company', id: customer_id as string },
              ...(contact_person_id ? { contact_person_id: contact_person_id as string } : {}),
            },
          };
          if (estimated_value) {
            input.estimated_value = { amount: estimated_value as number, currency: 'EUR' };
          }
          const result = await deals.createDeal(client, input);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_deal_update': {
          const { customer_type, customer_id, contact_person_id, estimated_value, ...rest } = args as Record<string, unknown>;
          const input: deals.DealUpdateInput = { ...rest as deals.DealUpdateInput };
          const lead = await deals.resolveDealLead(client, input.id, {
            customer_type: customer_type as 'contact' | 'company' | undefined,
            customer_id: customer_id as string | undefined,
            contact_person_id: contact_person_id as string | undefined,
          });
          if (lead) input.lead = lead;
          if (estimated_value) {
            input.estimated_value = { amount: estimated_value as number, currency: 'EUR' };
          }
          await deals.updateDeal(client, input);
          return { content: [{ type: 'text', text: 'Deal updated successfully' }] };
        }
        case 'teamleader_deal_move': {
          const { id, phase_id } = args as { id: string; phase_id: string };
          await deals.moveDeal(client, id, phase_id);
          return { content: [{ type: 'text', text: 'Deal moved successfully' }] };
        }
        case 'teamleader_deal_win': {
          const { id } = args as { id: string };
          await deals.winDeal(client, id);
          return { content: [{ type: 'text', text: 'Deal marked as won' }] };
        }
        case 'teamleader_deal_lose': {
          const { id, reason_id, extra_info } = args as { id: string; reason_id?: string; extra_info?: string };
          await deals.loseDeal(client, id, reason_id, extra_info);
          return { content: [{ type: 'text', text: 'Deal marked as lost' }] };
        }
        case 'teamleader_deal_delete': {
          const { id } = args as { id: string };
          await deals.deleteDeal(client, id);
          return { content: [{ type: 'text', text: 'Deal deleted successfully' }] };
        }
        case 'teamleader_deal_phases_list': {
          const { deal_pipeline_id } = args as { deal_pipeline_id?: string };
          const filter = deal_pipeline_id ? { deal_pipeline_id } : undefined;
          const result = await deals.listDealPhases(client, filter);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_deal_pipelines_list': {
          const { ids, page_size, page_number } = args as { ids?: string[]; page_size?: number; page_number?: number };
          const filter = ids ? { ids } : undefined;
          const page = (page_size || page_number) ? { size: page_size, number: page_number } : undefined;
          const result = await deals.listDealPipelines(client, filter, page);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_deal_sources_list':
        case 'teamleader_activity_types_list':
        case 'teamleader_call_outcomes_list':
        case 'teamleader_work_types_list': {
          const result = await lookups.listLookup(client, name, args as Parameters<typeof lookups.listLookup>[2]);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_deal_lost_reasons_list': {
          const result = await deals.listLostReasons(client);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }

        // =====================================================================
        // INVOICES TOOLS
        // =====================================================================
        case 'teamleader_invoices_list': {
          const { customer_type, customer_id, page_size, page_number, ...rest } = args as Record<string, unknown>;
          const filter: invoices.InvoicesListFilter = { ...rest };
          
          // Fix: Convert string status to array if needed
          if (filter.status && typeof filter.status === 'string') {
            filter.status = [filter.status as ('draft' | 'outstanding' | 'matched')];
          }
          
          if (customer_type && customer_id) {
            filter.customer = { type: customer_type as 'contact' | 'company', id: customer_id as string };
          }
          
          // Add pagination if provided
          const page = (page_size || page_number) ? {
            size: page_size as number || 20,
            number: page_number as number || 1
          } : undefined;
          
          const result = await invoices.listInvoices(client, filter, page);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_invoice_info': {
          const { id } = args as { id: string };
          const result = await invoices.getInvoiceInfo(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_invoice_draft': {
          const { customer_type, customer_id, payment_term_type, payment_term_days, for_attention_of_name, for_attention_of_contact_id, ...rest } = args as Record<string, unknown>;
          const invoicee: Record<string, unknown> = {
            customer: { type: customer_type as 'contact' | 'company', id: customer_id as string },
          };
          if (for_attention_of_name) {
            invoicee.for_attention_of = { name: for_attention_of_name as string };
          } else if (for_attention_of_contact_id) {
            invoicee.for_attention_of = { contact_id: for_attention_of_contact_id as string };
          }
          const input: invoices.InvoiceDraftInput = {
            ...rest as Omit<invoices.InvoiceDraftInput, 'invoicee' | 'payment_term'>,
            invoicee: invoicee as invoices.InvoiceDraftInput['invoicee'],
            payment_term: {
              type: payment_term_type as 'cash' | 'end_of_month' | 'after_invoice_date',
              days: payment_term_days as number | undefined,
            },
          };
          const result = await invoices.draftInvoice(client, input);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_invoice_send': {
          const { id, subject, body, to } = args as { id: string; subject: string; body: string; to: string[] };
          await invoices.sendInvoice(client, {
            id,
            content: { subject, body },
            recipients: { to: to.map((email: string) => ({ email })) },
          });
          return { content: [{ type: 'text', text: 'Invoice sent successfully' }] };
        }
        case 'teamleader_invoice_book': {
          const { id, on } = args as { id: string; on: string };
          await invoices.bookInvoice(client, id, on);
          return { content: [{ type: 'text', text: 'Invoice booked successfully' }] };
        }
        case 'teamleader_invoice_delete': {
          const { id } = args as { id: string };
          await invoices.deleteInvoice(client, id);
          return { content: [{ type: 'text', text: 'Invoice deleted successfully' }] };
        }
        case 'teamleader_invoice_register_payment': {
          const { id, amount, currency = 'EUR', paid_at } = args as { id: string; amount: number; currency?: string; paid_at: string };
          await invoices.registerPayment(client, id, { amount, currency }, paid_at);
          return { content: [{ type: 'text', text: 'Payment registered successfully' }] };
        }
        case 'teamleader_invoice_download': {
          const { id, format = 'pdf' } = args as { id: string; format?: 'pdf' };
          const result = await invoices.downloadInvoice(client, id, format);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_invoice_update': {
          const { customer_type, customer_id, for_attention_of_name, for_attention_of_contact_id, payment_term_type, payment_term_days, ...rest } = args as Record<string, unknown>;
          const input: Record<string, unknown> = { id: rest.id };

          if (customer_type && customer_id) {
            const invoicee: Record<string, unknown> = {
              customer: { type: customer_type, id: customer_id },
            };
            if (for_attention_of_name) {
              invoicee.for_attention_of = { name: for_attention_of_name as string };
            } else if (for_attention_of_contact_id) {
              invoicee.for_attention_of = { contact_id: for_attention_of_contact_id as string };
            }
            input.invoicee = invoicee;
          }
          if (payment_term_type) {
            input.payment_term = { type: payment_term_type, days: payment_term_days };
          }
          if (rest.grouped_lines !== undefined) input.grouped_lines = rest.grouped_lines;
          if (rest.purchase_order_number !== undefined) input.purchase_order_number = rest.purchase_order_number;
          if (rest.invoice_date !== undefined) input.invoice_date = rest.invoice_date;
          if (rest.note !== undefined) input.note = rest.note;
          if (rest.delivery_date !== undefined) input.delivery_date = rest.delivery_date;
          if (rest.discounts !== undefined) input.discounts = rest.discounts;
          if (rest.custom_fields !== undefined) input.custom_fields = rest.custom_fields;
          if (rest.document_template_id !== undefined) input.document_template_id = rest.document_template_id;

          await invoices.updateInvoice(client, input as invoices.InvoiceUpdateInput);
          return { content: [{ type: 'text', text: 'Invoice updated successfully' }] };
        }
        case 'teamleader_invoice_copy': {
          const { id } = args as { id: string };
          const result = await invoices.copyInvoice(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }

        // =====================================================================
        // QUOTATIONS TOOLS
        // =====================================================================
        case 'teamleader_quotations_list': {
          const filter = args as quotations.QuotationsListFilter;
          const result = await quotations.listQuotations(client, filter);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_quotation_info': {
          const { id } = args as { id: string };
          const result = await quotations.getQuotationInfo(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_quotation_create': {
          const input = args as quotations.QuotationCreateInput;
          const result = await quotations.createQuotation(client, input);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_quotation_update': {
          const { id, ...updateInput } = args as { id: string } & Partial<Omit<quotations.QuotationCreateInput, 'deal_id'>>;
          await quotations.updateQuotation(client, id, updateInput);
          return { content: [{ type: 'text', text: 'Quotation updated successfully' }] };
        }
        case 'teamleader_quotation_send': {
          const { quotation_ids, subject, content, to, language } = args as {
            quotation_ids: string[];
            subject: string;
            content: string;
            to: string[];
            language: string;
          };
          await quotations.sendQuotation(client, {
            quotations: quotation_ids,
            subject,
            content,
            recipients: { to: to.map((email: string) => ({ email_address: email })) },
            language,
          });
          return { content: [{ type: 'text', text: 'Quotation sent successfully' }] };
        }
        case 'teamleader_quotation_accept': {
          const { id } = args as { id: string };
          await quotations.acceptQuotation(client, id);
          return { content: [{ type: 'text', text: 'Quotation accepted' }] };
        }
        case 'teamleader_quotation_delete': {
          const { id } = args as { id: string };
          await quotations.deleteQuotation(client, id);
          return { content: [{ type: 'text', text: 'Quotation deleted' }] };
        }
        case 'teamleader_quotation_download': {
          const { id } = args as { id: string };
          const result = await quotations.downloadQuotation(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_cloud_url': {
          const result = await cloudPlatforms.getCloudUrl(client, args);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        
        // =====================================================================
        // PRODUCTS TOOLS
        // =====================================================================
        case 'teamleader_products_list': {
          const { page_size, page_number, ...rest } = args as Record<string, unknown>;
          const filter = rest as products.ProductsListFilter;
          const page = (page_size || page_number) ? { size: page_size as number || 20, number: page_number as number || 1 } : undefined;
          const result = await products.listProducts(client, filter, page);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_product_info': {
          const { id } = args as { id: string };
          const result = await products.getProductInfo(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_product_create': {
          const { selling_price, purchase_price, currency, ...rest } = args as Record<string, unknown>;
          const curr = (currency as string) || 'EUR';
          const input: products.ProductCreateInput = { ...rest as Omit<products.ProductCreateInput, 'selling_price' | 'purchase_price'> };
          if (selling_price) {
            input.selling_price = { amount: selling_price as number, currency: curr };
          }
          if (purchase_price) {
            input.purchase_price = { amount: purchase_price as number, currency: curr };
          }
          const result = await products.createProduct(client, input);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_product_update': {
          const { selling_price, purchase_price, currency, ...rest } = args as Record<string, unknown>;
          const curr = (currency as string) || 'EUR';
          const input: products.ProductUpdateInput = { ...rest as products.ProductUpdateInput };
          if (selling_price !== undefined) {
            input.selling_price = selling_price ? { amount: selling_price as number, currency: curr } : null;
          }
          if (purchase_price !== undefined) {
            input.purchase_price = purchase_price ? { amount: purchase_price as number, currency: curr } : null;
          }
          await products.updateProduct(client, input);
          return { content: [{ type: 'text', text: 'Product updated successfully' }] };
        }
        case 'teamleader_product_delete': {
          const { id } = args as { id: string };
          await products.deleteProduct(client, id);
          return { content: [{ type: 'text', text: 'Product deleted successfully' }] };
        }

        // =====================================================================
        // TAX RATES TOOLS
        // =====================================================================
        case 'teamleader_tax_rates_list': {
          const { page_size, page_number, ...rest } = args as Record<string, unknown>;
          const filter = rest as taxRates.TaxRatesListFilter;
          const page = (page_size || page_number) ? { size: page_size as number || 20, number: page_number as number || 1 } : undefined;
          const result = await taxRates.listTaxRates(client, filter, page);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }

        // =====================================================================
        // EXPENSES TOOLS
        // =====================================================================
        case 'teamleader_expenses_list': {
          const {
            supplier_type, supplier_id,
            document_date_operator, document_date_value, document_date_start, document_date_end,
            paid_at_operator, paid_at_value, paid_at_start, paid_at_end,
            sort_field, sort_order,
            page_size, page_number,
            ...rest
          } = args as Record<string, unknown>;
          const filter: expenses.ExpensesListFilter = { ...rest };
          if (supplier_type && supplier_id) {
            filter.supplier = { type: supplier_type as 'company' | 'contact', id: supplier_id as string };
          }
          if (document_date_operator) {
            filter.document_date = {
              operator: document_date_operator as 'is_empty' | 'is_not_empty' | 'equals' | 'not_equals' | 'before' | 'after' | 'between',
              value: document_date_value as string,
              start: document_date_start as string,
              end: document_date_end as string,
            };
          }
          if (paid_at_operator) {
            filter.paid_at = {
              operator: paid_at_operator as 'is_empty' | 'is_not_empty' | 'equals' | 'not_equals' | 'before' | 'after' | 'between',
              value: paid_at_value as string,
              start: paid_at_start as string,
              end: paid_at_end as string,
            };
          }
          const page = (page_size || page_number) ? { size: page_size as number || 20, number: page_number as number || 1 } : undefined;
          const sort = sort_field ? [{ field: sort_field as string, order: (sort_order as 'asc' | 'desc') || 'asc' }] : undefined;
          const result = await expenses.listExpenses(client, filter, page, sort);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }

        // =====================================================================
        // TIME TRACKING TOOLS
        // =====================================================================
        case 'teamleader_timetracking_list': {
          const { subject_type, subject_id, sort_by, sort_order, page_size, page_number, ...rest } = args as Record<string, unknown>;
          const filter: timetracking.TimeTrackingListFilter = { ...rest };
          if (subject_type && subject_id) {
            filter.subject = { type: subject_type as timetracking.SubjectType, id: subject_id as string };
          }
          const page = (page_size || page_number) ? { size: page_size as number || 20, number: page_number as number || 1 } : undefined;
          const sort = timetracking.buildTimeTrackingSort(sort_by, sort_order);
          const result = await timetracking.listTimeTracking(client, filter, page, sort);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_timetracking_info': {
          const { id } = args as { id: string };
          const result = await timetracking.getTimeTrackingInfo(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_timetracking_add': {
          const { subject_type, subject_id, ...rest } = args as Record<string, unknown>;
          const input: timetracking.TimeTrackingAddInput = { ...rest as Omit<timetracking.TimeTrackingAddInput, 'subject'> };
          if (subject_type && subject_id) {
            input.subject = { type: subject_type as timetracking.AddSubjectType, id: subject_id as string };
          }
          const result = await timetracking.addTimeTracking(client, input);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_timetracking_update': {
          const { subject_type, subject_id, ...rest } = args as Record<string, unknown>;
          const input: timetracking.TimeTrackingUpdateInput = { ...rest as timetracking.TimeTrackingUpdateInput };
          if (subject_type && subject_id) {
            input.subject = { type: subject_type as timetracking.SubjectType, id: subject_id as string };
          }
          await timetracking.updateTimeTracking(client, input);
          return { content: [{ type: 'text', text: 'Time tracking updated successfully' }] };
        }
        case 'teamleader_timetracking_delete': {
          const { id } = args as { id: string };
          await timetracking.deleteTimeTracking(client, id);
          return { content: [{ type: 'text', text: 'Time tracking deleted successfully' }] };
        }

        // =====================================================================
        // TIMER TOOLS
        // =====================================================================
        case 'teamleader_timer_current': {
          const result = await timetracking.getCurrentTimer(client);
          if (result.data === null || result.data === undefined) {
            return { content: [{ type: 'text', text: JSON.stringify({ data: null, message: 'No timer is running' }, null, 2) }] };
          }
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_timer_start': {
          const { work_type_id, description, subject_type, subject_id, invoiceable } = args as {
            work_type_id?: string;
            description?: string;
            subject_type?: timetracking.SubjectType;
            subject_id?: string;
            invoiceable?: boolean;
          };
          const subject = subject_type && subject_id ? { type: subject_type, id: subject_id } : undefined;
          const result = await timetracking.startTimer(client, work_type_id, description, subject, invoiceable);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_timer_update': {
          const { id, subject_type, subject_id, ...rest } = args as {
            id: string;
            work_type_id?: string;
            description?: string;
            subject_type?: timetracking.SubjectType;
            subject_id?: string;
            invoiceable?: boolean;
            started_at?: string;
          };
          const updates: Record<string, unknown> = { ...rest };
          if (subject_type && subject_id) {
            updates.subject = { type: subject_type, id: subject_id };
          }
          await timetracking.updateTimer(client, id, updates);
          return { content: [{ type: 'text', text: 'Timer updated successfully' }] };
        }
        case 'teamleader_timer_stop': {
          const { id } = args as { id: string };
          await timetracking.stopTimer(client, id);
          return { content: [{ type: 'text', text: 'Timer stopped successfully' }] };
        }
        case 'teamleader_timer_resume': {
          const { id } = args as { id: string };
          await timetracking.resumeTimer(client, id);
          return { content: [{ type: 'text', text: 'Timer resumed successfully' }] };
        }

        // =====================================================================
        // EMAIL TRACKING TOOLS
        // =====================================================================
        case 'teamleader_email_track': {
          const input = args as email.EmailTrackingCreateInput;
          const result = await email.trackEmail(client, input);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_emails_list': {
          const filter = args as email.EmailTrackingFilter;
          if (!filter?.subject_type || !filter?.subject_id) {
            throw new McpError(ErrorCode.InvalidParams, 'Validation error: subject_type and subject_id are both required');
          }
          const result = await email.listTrackedEmails(client, filter);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        
        // =====================================================================
        // PROJECTS V2 TOOLS (New Projects Module)
        // =====================================================================
        case 'teamleader_projects_list': {
          const { customer_type, customer_id, ...rest } = args as Record<string, unknown>;
          const filter = rest as projectsV2.ProjectsListFilter;
          if (customer_id !== undefined || customer_type !== undefined) {
            if (!customer_id || !customer_type) {
              throw new McpError(ErrorCode.InvalidParams, 'Validation error: customer_type and customer_id go together: give both, for example customer_type "company" with the company UUID');
            }
            const customer = { type: customer_type as 'company' | 'contact', id: customer_id as string };
            filter.customers = [...(filter.customers ?? []), customer];
          }
          const result = await projectsV2.projectsList(client, filter);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_project_info': {
          const { id } = args as { id: string };
          const result = await projectsV2.projectsInfo(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_project_create': {
          const input = args as Parameters<typeof projectsV2.projectsCreate>[1];
          const result = await projectsV2.projectsCreate(client, input);
          return { content: [{ type: 'text', text: JSON.stringify({ id: result }, null, 2) }] };
        }
        case 'teamleader_project_update': {
          const input = args as Parameters<typeof projectsV2.projectsUpdate>[1];
          await projectsV2.projectsUpdate(client, input);
          return { content: [{ type: 'text', text: 'Project updated successfully' }] };
        }
        case 'teamleader_project_close': {
          const { id } = args as { id: string };
          await projectsV2.projectsClose(client, id);
          return { content: [{ type: 'text', text: 'Project closed successfully' }] };
        }
        case 'teamleader_project_reopen': {
          const { id } = args as { id: string };
          await projectsV2.projectsReopen(client, id);
          return { content: [{ type: 'text', text: 'Project reopened successfully' }] };
        }
        case 'teamleader_project_tasks_list': {
          const filter = args as projectsV2.TasksListFilter;
          const result = await projectsV2.tasksList(client, filter);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_project_task_info': {
          const { id } = args as { id: string };
          try {
            const result = await projectsV2.tasksInfo(client, id);
            return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
          } catch (error) {
            if (!(error instanceof TeamleaderApiError) || error.status !== 404) throw error;
          }
          // Models often pass the ID of a regular task (time entry subject "todo",
          // teamleader_tasks_list) here. Answer it from tasks.info when this
          // connection may call teamleader_task_info, instead of failing.
          if (mayCall('teamleader_task_info')) {
            try {
              const task = await tasks.getTaskInfo(client, id);
              return { content: [{ type: 'text', text: JSON.stringify({ ...task, note: PROJECT_TASK_FALLBACK_NOTE }, null, 2) }] };
            } catch (error) {
              const notFound = error instanceof z.ZodError || (error instanceof TeamleaderApiError && error.status === 404);
              if (!notFound) throw error;
            }
          }
          throw new TeamleaderApiError(PROJECT_TASK_NOT_FOUND, 404, []);
        }
        case 'teamleader_project_task_create': {
          const input = args as Parameters<typeof projectsV2.tasksCreate>[1];
          const result = await projectsV2.tasksCreate(client, input);
          return { content: [{ type: 'text', text: JSON.stringify({ id: result }, null, 2) }] };
        }
        case 'teamleader_project_task_update': {
          const input = args as Parameters<typeof projectsV2.tasksUpdate>[1];
          await projectsV2.tasksUpdate(client, input);
          return { content: [{ type: 'text', text: 'Task updated successfully' }] };
        }
        
        // =====================================================================
        // SUBSCRIPTIONS TOOLS
        // =====================================================================
        case 'teamleader_subscriptions_list': {
          const { sort_by, sort_order, page_size, page_number, customer_type, customer_id, ...rest } = args as Record<string, unknown>;
          const filter: Record<string, unknown> = { ...rest };
          if (customer_type && customer_id) {
            filter.customer = { type: customer_type, id: customer_id };
          }
          const page = (page_size || page_number) ? { size: page_size as number || 20, number: page_number as number || 1 } : undefined;
          const sort = sort_by ? [{ field: sort_by as string, order: (sort_order as 'asc' | 'desc') || 'asc' }] : undefined;
          const result = await subscriptions.listSubscriptions(client, filter as subscriptions.SubscriptionsListFilter, page, sort);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_subscription_info': {
          const { id } = args as { id: string };
          const result = await subscriptions.getSubscriptionInfo(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_subscription_create': {
          const input = args as subscriptions.SubscriptionCreateInput;
          const result = await subscriptions.createSubscription(client, input);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_subscription_update': {
          const input = args as subscriptions.SubscriptionUpdateInput;
          await subscriptions.updateSubscription(client, input);
          return { content: [{ type: 'text', text: 'Subscription updated successfully' }] };
        }
        case 'teamleader_subscription_deactivate': {
          const { id } = args as { id: string };
          await subscriptions.deactivateSubscription(client, id);
          return { content: [{ type: 'text', text: 'Subscription deactivated successfully' }] };
        }

        // =====================================================================
        // CREDIT NOTES TOOLS
        // =====================================================================
        case 'teamleader_credit_notes_list': {
          const { sort_by, sort_order, page_size, page_number, customer_type, customer_id, ...rest } = args as Record<string, unknown>;
          const filter: Record<string, unknown> = { ...rest };
          if (customer_type && customer_id) {
            filter.customer = { type: customer_type, id: customer_id };
          }
          const page = (page_size || page_number) ? { size: page_size as number || 20, number: page_number as number || 1 } : undefined;
          const sort = sort_by ? [{ field: sort_by as string, order: (sort_order as 'asc' | 'desc') || 'asc' }] : undefined;
          const result = await creditNotes.listCreditNotes(client, filter as creditNotes.CreditNotesListFilter, page, sort);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_credit_note_info': {
          const { id } = args as { id: string };
          const result = await creditNotes.getCreditNoteInfo(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_credit_note_download': {
          const { id, format } = args as { id: string; format?: 'pdf' };
          const result = await creditNotes.downloadCreditNote(client, id, format);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }

        // =====================================================================
        // NOTES TOOLS
        // =====================================================================
        case 'teamleader_notes_list': {
          const { subject_type, subject_id, page_size, page_number } = args as {
            subject_type: string;
            subject_id: string;
            page_size?: number;
            page_number?: number;
          };
          const filter = { subject: { type: subject_type as notes.NoteSubjectType, id: subject_id } };
          const page = (page_size || page_number) ? { size: page_size || 20, number: page_number || 1 } : undefined;
          const result = await notes.listNotes(client, filter, page);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_note_create': {
          const { subject_type, subject_id, content, reminder_at } = args as {
            subject_type: string;
            subject_id: string;
            content: string;
            reminder_at?: string;
          };
          const input = {
            subject: { type: subject_type as notes.NoteSubjectType, id: subject_id },
            content,
            reminder_at,
          };
          const result = await notes.createNote(client, input);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_note_update': {
          const input = args as notes.NoteUpdateInput;
          await notes.updateNote(client, input);
          return { content: [{ type: 'text', text: 'Note updated successfully' }] };
        }
        case 'teamleader_note_delete': {
          const { id } = args as { id: string };
          await notes.deleteNote(client, id);
          return { content: [{ type: 'text', text: 'Note deleted successfully' }] };
        }

        // =====================================================================
        // FILES TOOLS
        // =====================================================================
        case 'teamleader_files_list': {
          const { subject_type, subject_id, page_size, page_number } = args as {
            subject_type: files.FilesListFilter['subject']['type'];
            subject_id: string;
            page_size?: number;
            page_number?: number;
          };
          const filter = { subject: { type: subject_type, id: subject_id } };
          const page = (page_size || page_number) ? { size: page_size || 20, number: page_number || 1 } : undefined;
          const result = await files.listFiles(client, filter, page);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_file_info': {
          const { id } = args as { id: string };
          const result = await files.fileInfo(client, { id });
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_file_upload': {
          const result = await files.uploadFile(client, args as files.FileUploadInput);
          return { content: [{ type: 'text', text: JSON.stringify({ uploaded: true, ...result }, null, 2) }] };
        }
        case 'teamleader_file_delete': {
          const { id } = args as { id: string };
          const result = await files.deleteFile(client, { id });
          return { content: [{ type: 'text', text: JSON.stringify({ deleted: true, ...result }, null, 2) }] };
        }
        case 'teamleader_file_download': {
          const { id } = args as { id: string };
          if (!context.fileLinks) {
            const result = await files.downloadFile(client, { id });
            return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
          }
          // files.info first: proves this connection may see the file before a link exists.
          const info = await files.fileInfo(client, { id });
          const result = await buildDownloadLink(context.fileLinks, { ...info.data, id });
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_file_upload_link': {
          if (!context.fileLinks) {
            throw new Error('Upload links are only available on the hosted server (teamleadermcp.weichie.app). Use teamleader_file_upload here.');
          }
          const result = await buildUploadLink(context.fileLinks, args);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }

        // =====================================================================
        // USERS, TEAMS & DEPARTMENTS TOOLS
        // =====================================================================
        case 'teamleader_users_list': {
          const { page_size, page_number, ...rest } = args as Record<string, unknown>;
          const filter = rest as users.UsersListFilter;
          const page = (page_size || page_number) ? { size: page_size as number || 20, number: page_number as number || 1 } : undefined;
          const result = await users.listUsers(client, filter, page);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_user_info': {
          const { id } = args as { id: string };
          const result = await users.getUserInfo(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_user_me': {
          const result = await users.getCurrentUser(client);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_teams_list': {
          const result = await users.listTeams(client);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_departments_list': {
          const result = await users.listDepartments(client);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }

        // =====================================================================
        // CALLS TOOLS
        // =====================================================================
        case 'teamleader_calls_list': {
          const {
            company_id,
            scheduled_after,
            scheduled_before,
            call_outcome_id,
            page_size,
            page_number,
          } = args as {
            company_id?: string;
            scheduled_after?: string;
            scheduled_before?: string;
            call_outcome_id?: string;
            page_size?: number;
            page_number?: number;
          };
          const filter: calls.CallsListFilter = {};
          if (company_id) filter.relates_to = { type: 'company', id: company_id };
          if (scheduled_after) filter.scheduled_after = scheduled_after;
          if (scheduled_before) filter.scheduled_before = scheduled_before;
          if (call_outcome_id) filter.call_outcome_id = call_outcome_id;
          const page = page_size || page_number ? { size: page_size || 20, number: page_number || 1 } : undefined;
          const result = await calls.listCalls(client, filter, page);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_call_info': {
          const { id } = args as { id: string };
          const result = await calls.getCallInfo(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_call_create': {
          const { customer_type, customer_id, assignee_id, due_at, description, deal_id } = args as {
            customer_type: 'contact' | 'company';
            customer_id: string;
            assignee_id: string;
            due_at: string;
            description?: string;
            deal_id?: string;
          };
          const input: calls.CallCreateInput = {
            participant: { customer: { type: customer_type, id: customer_id } },
            assignee: { type: 'user', id: assignee_id },
            due_at,
            ...(description !== undefined ? { description } : {}),
            ...(deal_id ? { deal_id } : {}),
          };
          const result = await calls.createCall(client, input);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_call_update': {
          const { id, customer_type, customer_id, assignee_id, due_at, description, deal_id } = args as {
            id: string;
            customer_type?: 'contact' | 'company';
            customer_id?: string;
            assignee_id?: string;
            due_at?: string;
            description?: string;
            deal_id?: string | null;
          };
          const input: calls.CallUpdateInput = { id };
          if (description !== undefined) input.description = description;
          if (customer_type && customer_id) input.participant = { customer: { type: customer_type, id: customer_id } };
          if (assignee_id) input.assignee = { type: 'user', id: assignee_id };
          if (due_at) input.due_at = due_at;
          if (deal_id !== undefined) input.deal_id = deal_id;
          await calls.updateCall(client, input);
          return { content: [{ type: 'text', text: 'Call updated successfully' }] };
        }
        case 'teamleader_call_complete': {
          const { id, call_outcome_id, outcome_summary } = args as {
            id: string;
            call_outcome_id?: string;
            outcome_summary?: string;
          };
          const input: calls.CallCompleteInput = { id };
          if (call_outcome_id) input.call_outcome_id = call_outcome_id;
          if (outcome_summary) input.outcome_summary = outcome_summary;
          await calls.completeCall(client, input);
          return { content: [{ type: 'text', text: 'Call marked as complete' }] };
        }

        case 'teamleader_call_delete': {
          const { id } = args as { id: string };
          await calls.deleteCall(client, id);
          return { content: [{ type: 'text', text: 'Call deleted successfully' }] };
        }

        // =====================================================================
        // MEETINGS TOOLS
        // =====================================================================
        case 'teamleader_meetings_list': {
          const { sort_order, include_tracked_time, page_size, page_number, ...rest } = args as meetings.MeetingsListFilter & {
            sort_order?: 'asc' | 'desc';
            include_tracked_time?: boolean;
            page_size?: number;
            page_number?: number;
          };
          const filter = Object.fromEntries(
            Object.entries(rest).filter(([, v]) => v !== undefined && v !== null && v !== ''),
          ) as meetings.MeetingsListFilter;
          const options: meetings.MeetingsListOptions = {};
          if (page_size || page_number) options.page = { size: page_size || 20, number: page_number || 1 };
          if (sort_order) options.sort = [{ field: 'scheduled_at', order: sort_order }];
          if (include_tracked_time) options.include_tracked_time = true;
          const result = await meetings.listMeetings(client, filter, options);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_meeting_info': {
          const { id, include_tracked_time } = args as { id: string; include_tracked_time?: boolean };
          const result = await meetings.getMeetingInfo(client, id, !!include_tracked_time);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_meeting_schedule': {
          const { customer_type: rawType, customer_id: rawId, ...rest } = args as Omit<meetings.MeetingScheduleInput, 'customer'> & {
            customer_type?: 'contact' | 'company' | '';
            customer_id?: string;
          };
          const customer_type = rawType?.trim() ? rawType : undefined;
          const customer_id = rawId?.trim() ? rawId : undefined;
          if (!!customer_type !== !!customer_id) {
            throw new Error('customer_type and customer_id must be given together');
          }
          const input: meetings.MeetingScheduleInput = {
            ...rest,
            ...(customer_type && customer_id ? { customer: { type: customer_type, id: customer_id } } : {}),
          };
          const result = await meetings.scheduleMeeting(client, input);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_meeting_update': {
          const { customer_type: rawType, customer_id: rawId, ...rest } = args as Omit<meetings.MeetingUpdateInput, 'customer'> & {
            customer_type?: 'contact' | 'company' | '';
            customer_id?: string | null;
          };
          const customer_type = rawType?.trim() ? rawType : undefined;
          // A blank customer_id means "no customer", like null.
          const customer_id = typeof rawId === 'string' && rawId.trim() === '' ? null : rawId;
          const input: meetings.MeetingUpdateInput = { ...rest };
          if (customer_id === null) {
            input.customer = null;
          } else if (customer_type || customer_id) {
            if (!customer_type || !customer_id) {
              throw new Error('customer_type and customer_id must be given together (or customer_id: null to remove the customer)');
            }
            input.customer = { type: customer_type, id: customer_id };
          }
          await meetings.updateMeeting(client, input);
          return { content: [{ type: 'text', text: 'Meeting updated successfully' }] };
        }
        case 'teamleader_meeting_complete': {
          const { id } = args as { id: string };
          await meetings.completeMeeting(client, id);
          return { content: [{ type: 'text', text: 'Meeting marked as complete' }] };
        }
        case 'teamleader_meeting_delete': {
          const { id } = args as { id: string };
          await meetings.deleteMeeting(client, id);
          return { content: [{ type: 'text', text: 'Meeting deleted successfully' }] };
        }
        case 'teamleader_meeting_create_report': {
          const { id, attach_to_type, attach_to_id, summary, custom_fields } = args as {
            id: string;
            attach_to_type: 'contact' | 'company' | 'deal';
            attach_to_id: string;
            summary?: string;
            custom_fields?: meetings.MeetingCreateReportInput['custom_fields'];
          };
          const input: meetings.MeetingCreateReportInput = {
            id,
            attach_to: { type: attach_to_type, id: attach_to_id },
            ...(summary !== undefined ? { summary } : {}),
            ...(custom_fields ? { custom_fields } : {}),
          };
          const startedAt = new Date();
          const result = await meetings.createMeetingReport(client, input);
          const lookup = await meetingReports.findNewReportPdf(client, input.attach_to, startedAt);
          const reportId = (result as { data?: { id?: string } }).data?.id;
          if (lookup.file && reportId && context.meetingReports) {
            try {
              await context.meetingReports.save({
                reportId,
                meetingId: id,
                subjectType: attach_to_type,
                subjectId: attach_to_id,
                fileId: lookup.file.id,
                fileName: lookup.file.name,
              });
            } catch {
              // The report exists either way; reading back falls back to a name search.
            }
          }
          const pdf = lookup.file
            ? { file_id: lookup.file.id, file_name: lookup.file.name }
            : { file_id: null, file_note: `Report created, but the PDF did not show up in the files of this ${attach_to_type} within a few seconds. Teamleader may still be generating it; teamleader_meeting_report_info with meeting_id finds it later.` };
          return { content: [{ type: 'text', text: JSON.stringify({ ...result, ...pdf }, null, 2) }] };
        }
        case 'teamleader_meeting_report_update': {
          const { id, attach_to_type, attach_to_id, summary, custom_fields, previous_report_id, previous_file_id } = args as Record<string, any>;
          const result = await meetingReports.updateMeetingReport(
            client,
            {
              id,
              attach_to: { type: attach_to_type, id: attach_to_id },
              ...(summary !== undefined ? { summary } : {}),
              ...(custom_fields ? { custom_fields } : {}),
              ...(previous_report_id ? { previous_report_id } : {}),
              ...(previous_file_id ? { previous_file_id } : {}),
            },
            {
              createReport: (input) => meetings.createMeetingReport(client, input as meetings.MeetingCreateReportInput) as Promise<{ data?: { id?: string } }>,
              store: context.meetingReports,
            },
          );
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_meeting_report_info': {
          const result = await meetingReports.meetingReportInfo(client, args, context.meetingReports);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }

        // =====================================================================
        // TAGS TOOLS
        // =====================================================================
        case 'teamleader_tags_list': {
          const { page_size, page_number } = args as { page_size?: number; page_number?: number };
          const page = (page_size || page_number) ? { size: page_size || 20, number: page_number || 1 } : undefined;
          const result = await tags.listTags(client, page);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }

        // =====================================================================
        // CUSTOM FIELDS TOOLS
        // =====================================================================
        case 'teamleader_custom_fields_list': {
          const { page_size, page_number, ...rest } = args as Record<string, unknown>;
          const filter = rest as customFields.CustomFieldsListFilter;
          const page = (page_size || page_number) ? { size: page_size as number || 20, number: page_number as number || 1 } : undefined;
          const result = await customFields.listCustomFields(client, filter, page);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_custom_field_info': {
          const { id } = args as { id: string };
          const result = await customFields.getCustomFieldInfo(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_custom_field_create': {
          const input = args as customFields.CustomFieldCreateInput;
          const result = await customFields.createCustomField(client, input);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }

        // =====================================================================
        // TASKS TOOLS (standalone)
        // =====================================================================
        case 'teamleader_tasks_list': {
          const { filter, page, sort } = tasks.buildTasksListArgs(args as Record<string, unknown>);
          const result = await tasks.listTasks(client, filter, page, sort);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_task_info': {
          const { id } = args as { id: string };
          const result = await tasks.getTaskInfo(client, id);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_task_create': {
          const { assignee_type, assignee_id, customer_type, customer_id, estimated_duration_minutes, ...rest } = args as Record<string, unknown>;
          const input: Record<string, unknown> = { ...rest };
          if (estimated_duration_minutes !== undefined) {
            input.estimated_duration = { unit: 'min', value: estimated_duration_minutes };
          }
          if (assignee_type && assignee_id) {
            input.assignee = { type: assignee_type, id: assignee_id };
          }
          if (customer_type && customer_id) {
            input.customer = { type: customer_type, id: customer_id };
          }
          const result = await tasks.createTask(client, input as tasks.TaskCreateInput);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_task_update': {
          const { assignee_type, assignee_id, customer_type, customer_id, estimated_duration_minutes, ...rest } = args as Record<string, unknown>;
          const input: Record<string, unknown> = { ...rest };
          if (estimated_duration_minutes !== undefined) {
            input.estimated_duration = { unit: 'min', value: estimated_duration_minutes };
          }
          if (assignee_type && assignee_id) {
            input.assignee = { type: assignee_type, id: assignee_id };
          }
          if (customer_type && customer_id) {
            input.customer = { type: customer_type, id: customer_id };
          }
          await tasks.updateTask(client, input as tasks.TaskUpdateInput);
          return { content: [{ type: 'text', text: 'Task updated successfully' }] };
        }
        case 'teamleader_task_complete': {
          const { id } = args as { id: string };
          await tasks.completeTask(client, id);
          return { content: [{ type: 'text', text: 'Task completed successfully' }] };
        }
        case 'teamleader_task_reopen': {
          const { id } = args as { id: string };
          await tasks.reopenTask(client, id);
          return { content: [{ type: 'text', text: 'Task reopened successfully' }] };
        }
        case 'teamleader_task_delete': {
          const { id } = args as { id: string };
          await tasks.deleteTask(client, id);
          return { content: [{ type: 'text', text: 'Task deleted successfully' }] };
        }

        // =====================================================================
        // PLANNING (read-only)
        // =====================================================================
        case 'teamleader_plannable_items_list': {
          const { page_size, page_number, ...filter } = (args ?? {}) as Record<string, any>;
          const result = await planning.listPlannableItems(client, filter, { page_size, page_number });
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_reservations_list': {
          const { page_size, page_number, ...filter } = (args ?? {}) as Record<string, any>;
          const result = await planning.listReservations(client, filter, { page_size, page_number });
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_user_availability': {
          const { start_date, end_date, mode, assignees, page_size, page_number } = (args ?? {}) as Record<string, any>;
          if (!start_date || !end_date) throw new Error('start_date and end_date are required (YYYY-MM-DD).');
          const result = await planning.userAvailability(client, mode === 'daily' ? 'daily' : 'total', { start_date, end_date }, assignees, { page_size, page_number });
          return { content: [{ type: 'text', text: args?.full === true ? JSON.stringify(result, null, 2) : compactList(result) }] };
        }
        case 'teamleader_user_days_off_list': {
          const { user_id, starts_after, ends_before, page_size, page_number } = (args ?? {}) as Record<string, any>;
          if (!user_id) throw new Error('user_id is required.');
          const result = await planning.listUserDaysOff(client, user_id, { starts_after, ends_before }, { page_size, page_number });
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_closing_days_list': {
          const { date_after, date_before, page_size, page_number } = (args ?? {}) as Record<string, any>;
          const result = await planning.listClosingDays(client, { date_after, date_before }, { page_size, page_number });
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'teamleader_day_off_types_list': {
          const result = await planning.listDayOffTypes(client);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        default:
          throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
      }
    };
    
    try {
      // Execute with automatic retry on 401
      const result = await withRetry(() => executeTool(listTool ? paginationClient(client) : client));
      return listTool && !wantFull ? compactToolResult(result as { content: Array<{ type: string; text?: string }> }) : result;
    } catch (error) {
      if (error instanceof z.ZodError) {
        throw new McpError(
          ErrorCode.InvalidParams,
          `Validation error: ${formatZodError(error, { inputSchema: toolDef?.inputSchema })}`
        );
      }
      throw error;
    }
  };

  // The outcome is taken here, when the handler is done, because the HTTP
  // layer cannot read it reliably: in SSE mode the response body is written
  // after transport.handleRequest() has already returned.
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const startedAt = Date.now();
    context.onToolStart?.(extra.requestId);
    const report = (outcome: AuditOutcome) =>
      context.onToolOutcome?.({ toolName: request.params.name, requestId: extra.requestId, responseMs: Date.now() - startedAt, ...outcome });
    try {
      const result = await handleToolCall(request);
      report(classifyToolResult(result));
      return result;
    } catch (error) {
      // A refusal or failure from Teamleader is a tool result the assistant can
      // read and act on, not an internal error of this server.
      if (error instanceof TeamleaderApiError) {
        const text = teamleaderErrorText(error);
        report({ status: 'error', errorCode: `tl_${error.status}`, errorDetail: errorDetail(text) });
        return { content: [{ type: 'text', text }], isError: true };
      }
      const teamleaderStatus = (error as { teamleaderStatus?: number } | null)?.teamleaderStatus;
      const errorCode = teamleaderStatus
        ? `tl_${teamleaderStatus}`
        : `rpc_${error instanceof McpError ? error.code : ErrorCode.InternalError}`;
      report({ status: 'error', errorCode, errorDetail: errorDetail(describeError(error)) });
      throw error;
    }
  });

  return server;
}

export const PROJECT_TASK_FALLBACK_NOTE =
  'This ID is a regular Teamleader task, not a task of a new project. It was looked up with tasks.info; use teamleader_task_info for IDs like this.';

export const PROJECT_TASK_NOT_FOUND =
  'No project task with this ID. teamleader_project_task_info only takes task IDs of new projects (from teamleader_project_tasks_list, or a time entry subject of type nextgenTask). For regular tasks (time entry subject of type todo, teamleader_tasks_list) use teamleader_task_info.';

/** Message of a thrown error for the audit log; the class name says what kind it was. */
function describeError(error: unknown): string {
  if (error instanceof McpError) return error.message;
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

export async function startServer(tokenManager: TokenManager): Promise<void> {
  // Initialize token manager (loads stored tokens if available)
  await tokenManager.initialize();
  
  // Get initial access token
  const initialToken = await tokenManager.getAccessToken();
  const client = new TeamleaderClient({ accessToken: initialToken });
  
  // Create token refresh callback
  const onTokenRefresh = async (): Promise<string> => {
    tokenManager.setExpired(); // Force refresh
    await tokenManager.refresh();
    return tokenManager.getAccessToken();
  };
  
  // Create server with refresh callback (only if refresh is available)
  const server = createServer(
    client, 
    tokenManager.canRefresh() ? onTokenRefresh : undefined
  );
  
  const transport = new StdioServerTransport();
  
  await server.connect(transport);
  console.error('Teamleader MCP server started');
  
  if (tokenManager.canRefresh()) {
    console.error('Automatic token refresh enabled');
  } else {
    console.error('Static token mode (no automatic refresh)');
  }
}
