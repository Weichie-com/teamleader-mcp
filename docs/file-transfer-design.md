# File transfer without base64 in tool input (design, not built)

Status: built on 2026-10-28 (branch feat/file-links, hostedmcp feat/tl-mcp-file-links), not deployed.
What shipped differs from this draft: tool `teamleader_file_upload_link` (no status tool, the upload
response carries file_id, subject and name), limit 50 MB, type allowlist checked on magic bytes,
download links valid 15 minutes, both stored as SHA-256 in `file_links`. See
`src/file-links.ts` and `app/Http/Controllers/FileLinkController.php` in hostedmcp.

## Problem

`teamleader_file_upload` takes the file as base64 in the tool arguments. A 2 MB PDF becomes
about 2.7 MB of tokens-in-context, which is slow, expensive and often cut off by the client.
`teamleader_file_download` returns the Teamleader temporary URL, which expires quickly.

## Upload: short-lived upload ticket

1. New tool `teamleader_file_upload_ticket` (write scope, same tool allowlist rules as file_upload).
   Input: `subject {type, id}`, `name`, optional `folder`, `size_bytes`.
   Laravel creates a row `mcp_upload_tickets`: random 32-byte id (store only its SHA-256),
   tenant id, OAuth subject, subject type and id, file name, max size, `expires_at = now + 10 min`,
   `used_at`. Returns `upload_url = https://teamleadermcp.weichie.app/uploads/<ticket>`.
2. The user (or the client) POSTs the raw bytes to that URL. No bearer needed: the ticket is the
   credential, single use, bound to one tenant and one subject, size-limited, expires in 10 minutes.
   The server streams the body straight to Teamleader: `files.upload` gives a location,
   the bytes are POSTed there, the ticket is marked used and the Teamleader file id is stored.
3. Tool `teamleader_file_upload_status(ticket)` returns the file id once done.

Tenant isolation: the ticket carries tenant and subject; the upload handler loads the tenant's
Teamleader token server-side and never accepts a tenant or subject from the request.
Rate-limit the upload route per ticket and per IP; reject when `Content-Length` > max size.

## Download: proxied link

`teamleader_file_download` returns `https://teamleadermcp.weichie.app/files/<signed>` instead of
the raw Teamleader URL. The signed part is a Laravel `URL::temporarySignedRoute` (60 min) with
tenant id and file id. On a hit the server calls `files.download` with the tenant's token and
streams the bytes (no storage on our side). Revoking the tenant connection makes old links fail.

## Open questions for Yame / Quinn

- Is a ticket-only upload (no bearer on the upload POST) acceptable for ISO 27001? Alternative:
  require the same bearer, which most chat clients cannot send.
- Link lifetime for downloads: 60 min proposed.
- Max upload size: 25 MB proposed (Teamleader limit to be checked).
