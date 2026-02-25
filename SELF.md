# SELF.md - Teamleader MCP

## Wat is dit?

Dit is de **Teamleader MCP Server** - een Model Context Protocol connector die AI assistenten (Claude, Cursor, etc.) laat praten met Teamleader Focus CRM.

**Live:** https://teamleadermcp.weichie.app

## Eigenaar

**Weichie.com BV**
- Yannick Van Meerbeeck (Yame)
- yannick@weichie.com

## Status

✅ **Productie** - Live en in gebruik door externe gebruikers

Teamleader zelf promoot dit intern:
> "Teamleader partner Weichie has build a Teamleader MCP - it's awesome 🤩"
> — Lex Van Nieuwenhuyse, Teamleader (23 feb 2026)

## Architectuur

```
┌─────────────────┐     ┌──────────────────┐     ┌─────────────────┐
│  Claude Desktop │────▶│  Hosted MCP      │────▶│  Teamleader API │
│  (of andere AI) │     │  (weichie.app)   │     │  (focus.tl.eu)  │
└─────────────────┘     └──────────────────┘     └─────────────────┘
                              │
                              ▼
                        ┌──────────────────┐
                        │  OAuth Tokens    │
                        │  (per gebruiker) │
                        └──────────────────┘
```

### Components

| Component | Locatie | Doel |
|-----------|---------|------|
| MCP Server | `src/server.ts` | Hoofdserver, tool handlers |
| Teamleader Client | `src/client/teamleader.ts` | API wrapper |
| OAuth Flow | `src/auth/` | Token management |
| Hosted Service | Coolify | Multi-tenant hosting |

## Tech Stack

- **Runtime:** Node.js 18+
- **Language:** TypeScript
- **Protocol:** MCP (Model Context Protocol)
- **Auth:** OAuth 2.0 (Teamleader)
- **Hosting:** Coolify (Docker)
- **Database:** SQLite (tokens) of in-memory

## Tools (52 totaal)

### Kern modules:
- **Contacts** - list, info
- **Companies** - list, info, create, update
- **Deals** - list, info, create, update, move, win, lose
- **Quotations** - list, info, create, send
- **Invoices** - list, info, draft, book, send
- **Projects** - list, info, create, update, close
- **Tasks/Todos** - list, create, complete
- **Time Tracking** - list, create
- **Calendar/Events** - list, info, create
- **Products** - list, info
- **Users** - list, info, me

## Lokale Development

```bash
# Install
npm install

# Dev mode
npm run dev

# Build
npm run build

# Test
npm test
```

### Environment Variables

```env
TEAMLEADER_CLIENT_ID=xxx
TEAMLEADER_CLIENT_SECRET=xxx
TEAMLEADER_REDIRECT_URI=http://localhost:9876/callback
```

## Deployment

### Hosted Service (Multi-tenant)
- Draait op Coolify: `teamleadermcp.weichie.app`
- Elke gebruiker krijgt eigen MCP URL na OAuth
- Tokens encrypted opgeslagen

### Self-hosted (Single-tenant)
- Zie `CLAUDE_DESKTOP_SETUP.md`
- Gebruiker draait eigen instance

## Files van Belang

| File | Doel |
|------|------|
| `src/server.ts` | MCP server entry point |
| `src/client/teamleader.ts` | Teamleader API client |
| `src/tools/*.ts` | Tool definities per module |
| `HOSTED-SERVICE.md` | Hosted service architectuur |
| `marketplace-entry.md` | Teamleader Marketplace content |
| `public/` | Legal pages (terms, privacy, docs) |

## Marketplace

Bezig met Teamleader Marketplace listing:
- **Status:** Entry in voorbereiding
- **Vereist:** Terms, Privacy, Docs, Icon (512x512)
- **Content:** Zie `marketplace-entry.md`

## Belangrijke Links

- **Live:** https://teamleadermcp.weichie.app
- **Repo:** bitbucket.org/weichieprojects/teamleader-mcp
- **Coolify:** Project "Teamleader MCP" op coolify.weichie.dev
- **Teamleader API Docs:** https://developer.teamleader.eu

## Roadmap

1. ✅ Basis MCP server
2. ✅ Hosted multi-tenant service
3. ✅ OAuth flow
4. ⏳ Teamleader Marketplace listing
5. 🔜 Contact create/update tools
6. 🔜 Webhook support (real-time updates)
7. 🔜 Multi-platform support (OpenAI, Gemini)

## Contactpersoon bij Teamleader

- **Lex Van Nieuwenhuyse** - Deelde MCP intern, positief contact

---

*Laatste update: 24 feb 2026*
