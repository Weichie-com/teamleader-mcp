# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.4.3] - 2026-12-02

### Added

- `teamleader_meeting_report_update`: corrects a meeting report. Teamleader
  cannot edit a report, so it creates a new report on the same meeting, checks
  that the new PDF exists and is readable, and only then deletes the previous
  report PDF. The previous PDF must be a report PDF on the same record. A
  "file added" line stays in the customer's activity timeline for every
  update. Marked destructive; scope group `files` write.
- The hosted server points the stored report mapping at the new PDF.

### Changed

- `teamleader_meeting_report_info` says clearly when a report exists but its
  PDF download comes back empty (`download_empty: true` with a message to open
  it in Teamleader), instead of an error.
- The report tools explain that reading a report back through the API is only
  reliable shortly after creation, and suggest also storing the text as a note
  on the meeting.
- `teamleader_meeting_report_update` checks the previous PDF by metadata only,
  so it also replaces reports whose download has become empty.
- `teamleader_meeting_create_report` points to `teamleader_meeting_report_update`
  for corrections.
- `teamleader_meeting_report_info` says clearly when a report PDF is empty
  (0 bytes) instead of "not a PDF".

## [2.4.2] - 2026-12-01

### Added

- `teamleader_meeting_create_report` now looks up the PDF Teamleader generates
  for the report (newest report PDF on the attached contact, company or deal,
  short bounded retry) and returns its `file_id` and `file_name`. When the PDF
  is not found the create still succeeds and the response says so.
- The hosted server remembers report id to PDF file id per tenant (ids and file
  name only, never the report text).
- `teamleader_meeting_report_info` (read-only): reads a report back by report
  id, by meeting id, or by subject plus date for older reports, and returns the
  PDF text with its file id and name. PDF input is size capped (10 MB) and the
  text output is capped at 50,000 characters.

### Changed

- The create report description says a report cannot be edited afterwards and
  points to a note on the meeting for anything that must stay editable.

## [2.4.1] - 2026-12-01

Version numbers follow the hosted app's public changelog from here on.

### Changed

- Notes `subject_type` (`teamleader_notes_list`, `teamleader_note_create`)
  now follows the spec: company, contact, creditNote, deal,
  incomingCreditNote, incomingInvoice, invoice, meeting, nextgenProject,
  product, project, quotation, receipt, subscription.
- `teamleader_notes_list` says meeting reports are not notes and points to
  `teamleader_files_list` / `teamleader_file_download` for the report PDF.

### Removed

- `milestone` and `ticket` as notes subject types. Teamleader rejects both
  with a 400 validation error (checked live on 2026-12-01), so no working
  call is lost.

### Fixed

- `teamleader_meeting_update` sent an empty `description` as `""`, which
  Teamleader rejects with a 400 ("description must be a non-empty string or
  must be null"). An empty or whitespace-only string for `description`,
  `customer_id`, `project_id`, `group_id`, `milestone_id` or `deal_id` now
  clears the field (sent as null).
- `teamleader_meeting_schedule` leaves out empty optional fields
  (`description`, customer, `project_id`, `group_id`, `milestone_id`,
  `deal_id`, `work_order_id`) instead of sending `""`.

## [2.4.0] - 2026-12-01

Checked against `@teamleader/focus-api-specification` 1.251.0 (2026-11-30).

### Added

- Meetings: `teamleader_meetings_list`, `teamleader_meeting_info`,
  `teamleader_meeting_schedule`, `teamleader_meeting_update`,
  `teamleader_meeting_complete`, `teamleader_meeting_delete` and
  `teamleader_meeting_create_report`. Parameters follow the spec: at least one
  user attendee, `project_id` and `milestone_id` are mutually exclusive,
  `group_id` requires `project_id`, a report attaches to a contact, company or
  deal. Scope group `time`, like calendar events.
- `teamleader_call_delete` (`calls.delete`, new in the spec). Scope group
  `notes_calls`.
- `teamleader_note_delete` (`notes.delete`). Scope group `notes_calls`.

### Changed

- `teamleader_call_complete` no longer says calls cannot be deleted.

### Notes

- No new scope groups, so existing OAuth grants keep working. The hosted app
  must add the nine tools to `config/mcp_tools.php` when it bumps this
  submodule, or its scope registry sync test fails.

## [2.0.0] - 2026-09-06

### Added

- **OAuth-authenticated endpoint.** `POST /mcp` accepts an
  `Authorization: Bearer <token>` issued by the hosted app, alongside the
  existing `POST /mcp/{tenant-uuid}`. The token carries the scopes the user
  granted on the consent screen.
- **Scope filtering.** Every tool is tagged with a `{group, mode}` pair, and
  `tools/list` and `tools/call` are filtered to what the token was granted, so
  the model never sees a tool it cannot call. Groups: `crm`, `billing`, `time`,
  `projects`, `notes_calls`, `custom_fields`, `files`, `admin` — `write`
  implies `read`. A connection without a scope set (the legacy endpoint) is
  unfiltered, exactly as before.
- **Calls can run as the authorising user.** `USER_TOKEN_PHASE` decides whose
  Teamleader token a call uses: `capture` (store the personal token, keep
  calling with the company one), `prefer` (personal token when present,
  otherwise the company token, logged as `[user-token-fallback]`) or `require`.
  Teamleader then applies that person's own permissions instead of one shared
  company-wide token.
- **Deprecation phases for the legacy UUID endpoint.** `UUID_DEPRECATION_PHASE`
  is `none` (unchanged), `readonly` (write tools refuse and point at the
  migrate URL) or `migrate-only` (`tools/list` shrinks to a single
  `teamleader_migrate` tool). `UUID_READONLY_DATE` and `UUID_SHUTDOWN_DATE`
  carry the announced dates into those messages; leave one empty and the
  wording drops the date rather than stating a stale one.
- `teamleader_files_list`, `teamleader_file_info` and
  `teamleader_file_download` — file attachments on companies, contacts, deals,
  invoices, credit notes, products, projects and tickets.

### Changed

- The version the server reports on `initialize` now follows the package
  version. It had been pinned at `1.1.0` for five releases.

### Fixed

- `teamleader_project_info` no longer sends includes that the API rejects.
- `teamleader_subscription_create` sends the required `billing_cycle` and
  `invoice_generation`.
- Timetracking subject types match the Teamleader API enums.
- Ten test suites that were red before the OAuth work now pass.

## [1.6.0] - 2026-09-03

### Added

- `teamleader_deal_pipelines_list` — resolves the `pipeline.id` UUID
  returned on a deal to a readable pipeline name via
  `dealPipelines.list`. Supports an optional `ids` filter and
  pagination. The response also carries each pipeline's own phase
  UUIDs and a `meta.default` pointing at the default pipeline, so a
  phase can be mapped back to its pipeline in a single call.

### Changed

- `teamleader_deal_pipelines_list` and `teamleader_deal_phases_list`
  descriptions now warn that phase names are not unique across
  pipelines, and that reporting must filter on `pipeline.id` rather
  than on a phase name.

## [1.5.0] - 2026-05-04

### Fixed

- Aligned `calls` tools with the actual Teamleader Focus API: filter is
  now `relates_to.company` + date range, create calls `calls.add` with
  the real `participant.customer` / `assignee` / `due_at` / `deal_id`
  shape. Resolves timeouts on listing and 404s on create.
- `teamleader_timer_resume` now points at `timeTracking.resume` (was
  pointing at a non-existent `timers.resume`).
- Clarified `teamleader_email_track` description: it logs an
  already-sent email; Teamleader Focus has no outbound mail-send API.

### Removed

Tools that mapped to endpoints Teamleader Focus doesn't expose, so they
returned 404 or hung:

- `teamleader_note_info`, `teamleader_note_delete`
- `teamleader_credit_note_create`
- `teamleader_subscription_delete` (use `teamleader_subscription_deactivate`)
- `teamleader_timer_discard`
- `teamleader_custom_field_update`, `teamleader_custom_field_delete`
- `teamleader_call_delete` (replaced by `teamleader_call_complete`)

### Changed

- `teamleader_event_delete` renamed to `teamleader_event_cancel` and
  now calls `events.cancel` (Focus has no hard-delete for events).

## [1.3.0] - 2026-03-16

### Added
- **Custom Field Definitions** - Full CRUD operations
  - `teamleader_custom_field_create` - Create a new custom field definition (supports all types: single_line, multi_line, single_select, multi_select, date, money, number, boolean, url, email, integer)
  - `teamleader_custom_field_update` - Update label, required status, and configuration of a custom field
  - `teamleader_custom_field_delete` - Delete a custom field definition

## [1.2.0] - 2026-02-15

### Added
- **Invoices** - Additional operations
  - `teamleader_invoice_update` - Update an existing invoice
  - `teamleader_invoice_copy` - Copy an existing invoice

### Fixed
- Reduced trial limit to 25 calls and fixed agency unlimited plan bug
- Return 404 on stale session to force client re-initialization
- Added request debug logging for MCP endpoint

## [1.1.0] - 2026-02-01

### Added
- **Subscriptions** - Full lifecycle management
  - `teamleader_subscriptions_list` - List subscriptions
  - `teamleader_subscription_info` - Get subscription details
  - `teamleader_subscription_create` - Create a subscription
  - `teamleader_subscription_update` - Update a subscription
  - `teamleader_subscription_deactivate` - Deactivate a subscription
  - `teamleader_subscription_delete` - Delete a subscription

- **Credit Notes** - Read and create
  - `teamleader_credit_notes_list` - List credit notes
  - `teamleader_credit_note_info` - Get credit note details
  - `teamleader_credit_note_create` - Create a credit note
  - `teamleader_credit_note_download` - Download credit note PDF

- **Notes** - Internal notes management
  - `teamleader_notes_list` - List notes
  - `teamleader_note_info` - Get note details
  - `teamleader_note_create` - Create a note
  - `teamleader_note_update` - Update a note
  - `teamleader_note_delete` - Delete a note

- **Users** - User and team info
  - `teamleader_users_list` - List users
  - `teamleader_user_info` - Get user details
  - `teamleader_user_me` - Get current user
  - `teamleader_teams_list` - List teams
  - `teamleader_departments_list` - List departments

- **Calls** - Call logging
  - `teamleader_calls_list` - List calls
  - `teamleader_call_info` - Get call details
  - `teamleader_call_create` - Log a call
  - `teamleader_call_update` - Update a call
  - `teamleader_call_delete` - Delete a call

- **Tags** - Tag management
  - `teamleader_tags_list` - List all tags

- **Custom Fields** - Read operations
  - `teamleader_custom_fields_list` - List custom field definitions
  - `teamleader_custom_field_info` - Get custom field details

- **Tasks** - Standalone task management
  - `teamleader_tasks_list` - List tasks
  - `teamleader_task_info` - Get task details
  - `teamleader_task_create` - Create a task
  - `teamleader_task_update` - Update a task
  - `teamleader_task_complete` - Complete a task
  - `teamleader_task_reopen` - Reopen a task
  - `teamleader_task_delete` - Delete a task

- **Expenses** - `teamleader_expenses_list` - List expenses
- **Tax Rates** - `teamleader_tax_rates_list` - List tax rates

### Fixed
- Proactive token refresh before expiry + stale session logging
- Added SSE keepalive pings to prevent session timeouts

## [1.0.0] - 2026-01-31

### Added

#### CRM Module
- **Companies** - Full CRUD operations
  - `teamleader_companies_list` - List companies with filters (name, VAT, tags, status)
  - `teamleader_company_info` - Get company details by ID
  - `teamleader_company_create` - Create a new company
  - `teamleader_company_update` - Update an existing company

- **Contacts** - List and read operations
  - `teamleader_contacts_list` - List contacts with filters
  - `teamleader_contact_info` - Get contact details by ID

#### Deals Module
- **Deals** - Complete pipeline management
  - `teamleader_deals_list` - List deals with filters (status, customer, phase)
  - `teamleader_deal_info` - Get deal details by ID
  - `teamleader_deal_create` - Create a new deal
  - `teamleader_deal_update` - Update an existing deal
  - `teamleader_deal_move` - Move deal to a different phase
  - `teamleader_deal_win` - Mark deal as won
  - `teamleader_deal_lose` - Mark deal as lost with optional reason

#### Invoicing Module
- **Invoices** - Complete invoice lifecycle
  - `teamleader_invoices_list` - List invoices with filters
  - `teamleader_invoice_info` - Get invoice details by ID
  - `teamleader_invoice_draft` - Create a draft invoice
  - `teamleader_invoice_send` - Send invoice via email
  - `teamleader_invoice_book` - Book (finalize) a draft invoice
  - `teamleader_invoice_delete` - Delete an invoice
  - `teamleader_invoice_register_payment` - Register a payment

- **Quotations** - Complete quotation management
  - `teamleader_quotations_list` - List quotations
  - `teamleader_quotation_info` - Get quotation details
  - `teamleader_quotation_create` - Create a new quotation
  - `teamleader_quotation_send` - Send quotation via email
  - `teamleader_quotation_accept` - Mark quotation as accepted
  - `teamleader_quotation_delete` - Delete a quotation
  - `teamleader_quotation_download` - Get PDF download link

#### Products Module
- **Products** - Product catalog management
  - `teamleader_products_list` - List products with filters
  - `teamleader_product_info` - Get product details
  - `teamleader_product_create` - Create a new product
  - `teamleader_product_update` - Update a product

#### Time Tracking Module
- **Time Tracking** - Track billable and non-billable time
  - `teamleader_timetracking_list` - List time entries
  - `teamleader_timetracking_info` - Get time entry details
  - `teamleader_timetracking_add` - Add a time entry
  - `teamleader_timetracking_update` - Update a time entry
  - `teamleader_timetracking_delete` - Delete a time entry

#### Calendar Module
- **Calendar Events** - Event management
  - `teamleader_events_list` - List calendar events
  - `teamleader_event_info` - Get event details
  - `teamleader_event_create` - Create a new event

#### Email Module
- **Email Tracking** - Log emails to CRM entities
  - `teamleader_email_track` - Log an email to an entity
  - `teamleader_emails_list` - List tracked emails

### Technical
- Full TypeScript implementation with strict typing
- Zod schemas for input validation
- 259 unit tests with 100% pass rate
- MCP SDK integration
- OAuth 2.0 authentication support

## [0.1.0] - 2026-01-30

### Added
- Initial project setup
- Basic calendar, contacts, and email tracking tools
- Teamleader API client with authentication
- Test infrastructure with Vitest
