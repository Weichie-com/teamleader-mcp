# teamleader-mcp.weichie.app

Hosted MCP-as-a-Service voor Teamleader Focus.

---

## 📦 Repositories

| Repo | Doel |
|------|------|
| `git@bitbucket.org:weichieprojects/teamleader-hostedmcp.git` | Laravel 12 + Filament v5 hosted app |
| `git@bitbucket.org:weichieprojects/teamleader-mcp.git` | Onderliggende MCP server (TypeScript) |

## 🚀 Deployment

- **Platform:** Coolify
- **URL:** https://teamleader-mcp.weichie.app
- **Container:** Dockerfile in repo root
- **Git flow:** main → develop → feature/* branches

## 🏗️ Architecture

### Wat je nodig hebt

**1. Hosted MCP Server (multi-tenant)**
```
User → Claude Desktop config wijst naar:
https://teamleader-mcp.weichie.app/mcp/{user-id}
```

**2. Laravel Filament Dashboard**
- Bedrijven registreren
- OAuth flow starten (Teamleader koppelen)
- Usage analytics (calls per tool, niet de data)
- API key management

**3. Onboarding Flow**
```
1. User bezoekt teamleader-mcp.weichie.app
2. "Connect Teamleader" → OAuth
3. Krijgt MCP config JSON om te copy/pasten in Claude Desktop
4. Klaar!
```

---

## 📜 Legal Requirements

### Privacy Policy (verplicht)
- Welke data verzamelen jullie? → OAuth tokens, usage metrics
- Wat doen jullie NIET? → Data opslaan/lezen (pass-through)
- Hoe lang bewaren? → Tokens tot revoke, logs X dagen
- GDPR rechten (inzage, verwijdering, export)

### Terms of Service
- Gebruiksvoorwaarden
- Aansprakelijkheid (jullie zijn doorgeefluik, niet verantwoordelijk voor Teamleader data)
- Fair use policy

### GDPR/AVG Specifiek
- **Verwerker vs Verantwoordelijke:** Jullie zijn verwerker, klant is verantwoordelijke
- **DPA (Data Processing Agreement):** Template nodig voor enterprise klanten
- **Subverwerkers:** Hosting provider (welke?)

### Teamleader Marketplace
- Als je op hun marketplace wilt: extra review proces
- Eigen domein kan zonder marketplace

---

## 📊 Usage Tracking (wat je WEL mag loggen)

```php
// Filament Resource: ApiCall
[
  'tenant_id' => 'uuid',
  'company_name' => 'ACME Corp', // van OAuth
  'tool' => 'teamleader_contacts_list',
  'timestamp' => now(),
  'response_time_ms' => 234,
  'success' => true,
]
```

**Wat je NIET logt:**
- Request/response bodies
- Contactgegevens, deals, factuurbedragen
- Zoektermen

---

## 🛠️ Tech Stack

```
Laravel 12 + Filament v5
├── Multi-tenant (per company)
├── OAuth token storage (encrypted)
├── MCP endpoint proxy
├── Usage dashboard
└── Stripe/Mollie voor billing (later)

Hosting: Laravel Forge + Hetzner/DO
Domain: teamleader-mcp.weichie.app
```

---

## ⏱️ Quick Win voor Demo

**MVP scope:**
1. Simpele landing page
2. OAuth flow → krijg config JSON
3. Proxy MCP endpoint
4. Basic usage logging

---

---

## 🏆 Official MCP Registry (Claude Desktop Listing)

Om te verschijnen als "Developed by Weichie.com" in Claude Desktop's connector lijst.

### server.json

```json
{
  "$schema": "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
  "name": "com.weichie/teamleader-mcp",
  "title": "Teamleader Focus",
  "description": "Connect Claude to your Teamleader CRM - contacts, deals, invoices, projects & more",
  "version": "1.0.0",
  "remotes": [{
    "type": "streamable-http",
    "url": "https://teamleader-mcp.weichie.app/mcp"
  }]
}
```

### Authenticatie Opties

| Methode | Name format | Verificatie |
|---------|-------------|-------------|
| **Domain (aanbevolen)** | `com.weichie/*` | DNS TXT record of `/.well-known/mcp-registry-auth` op weichie.com |
| GitHub | `io.github.weichie/*` | GitHub OAuth |

### Publishing Flow

```bash
# 1. Install CLI
npm install -g @anthropic-ai/mcp-publisher

# 2. Authenticeer via domain
mcp-publisher login dns

# 3. Publiceer
mcp-publisher publish
```

### Resultaat in Claude Desktop

```
┌─────────────────────────────────────────┐
│ 🔷 Teamleader Focus                     │
│ CRM & invoicing for SMBs                │
│                                         │
│ Developed by Weichie.com 🔗             │
│                                         │
│ Tools: 45+                              │
│ ┌─────────────────────────────────────┐ │
│ │ teamleader_contacts_list            │ │
│ │ teamleader_deals_create             │ │
│ │ teamleader_invoices_list            │ │
│ └─────────────────────────────────────┘ │
└─────────────────────────────────────────┘
```

---

## 💰 Pricing Model

### Strategie: Freemium + Betaalde Tiers

| Tier | Prijs | Wat je krijgt |
|------|-------|---------------|
| **Free** | €0 | 100 calls/maand, "Powered by Weichie" watermark |
| **Pro** | €7/mo | Unlimited calls, geen branding, email support |
| **Agency** | €29/mo | White-label, meerdere TL accounts, priority support |

### Waarom dit model?

- **Free tier = marketing** → Lead generation, exposure
- **€7 = impulse buy** → Lager dan Netflix, makkelijke beslissing
- **100 betalende users = €700/mo MRR** → Past bij €10k MRR doel

### Alternatieve modellen (later evalueren)

**Pay-per-use:**
| Calls/maand | Prijs |
|-------------|-------|
| 0-100 | Gratis |
| 101-1.000 | €0,01/call |
| 1.001+ | €0,005/call |

**Teamleader Marketplace:** Revenue share deal mogelijk?

---

## 🖥️ Filament Admin Panel (Weichie.com Backend)

**URL:** https://teamleader-mcp.weichie.app/admin

**Login:** admin@weichie.com / admin123 (WIJZIG DIT!)

### Wat zien wij (Weichie)?

#### 1. Tenants (Gekoppelde Bedrijven)
| Veld | Beschrijving |
|------|--------------|
| Company Name | Naam uit Teamleader |
| Company ID | Teamleader UUID |
| Token Status | Geldig / Verlopen |
| Is Active | Account actief ja/nee |
| API Calls | Totaal aantal calls |
| Created At | Wanneer gekoppeld |

#### 2. API Calls (Usage Analytics)
| Veld | Beschrijving |
|------|--------------|
| Tenant | Welk bedrijf |
| Tool | `teamleader_contacts_list`, `teamleader_deals_create`, etc. |
| Response Time | ms (performance monitoring) |
| Success | ✅ / ❌ |
| Timestamp | Wanneer |

### Dashboard Inzichten (toe te voegen)

```
📊 Metrics die we kunnen tonen:
├── Total tenants (actief/inactief)
├── API calls vandaag/week/maand
├── Populairste tools (welke features gebruiken mensen?)
├── Error rate (% failed calls)
├── Avg response time
└── Revenue (wanneer billing actief)
```

### Wat we NIET zien (privacy):
- ❌ Inhoud van API calls (contacten, deals, bedragen)
- ❌ Teamleader data van klanten
- ❌ Access/refresh tokens (encrypted, hidden)

---

## TODO

**Legal & Compliance:**
- [ ] Privacy Policy opstellen
- [ ] Terms of Service opstellen
- [ ] GDPR/DPA template

**Laravel App (MVP DONE ✅):**
- [x] Laravel 12 project scaffolden
- [x] Filament v5 installeren
- [x] Multi-tenant setup
- [x] OAuth flow implementeren
- [x] Landing page design
- [x] Dockerfile voor Coolify
- [ ] MCP proxy endpoint (calls doorsturen naar teamleader-mcp)
- [ ] Rate limiting implementeren
- [ ] Stripe/Mollie billing integratie

**Deployment:**
- [ ] Coolify setup
- [ ] Environment variables configureren
- [ ] SSL certificaat
- [ ] Productie database (PostgreSQL?)

**MCP Registry:**
- [ ] server.json aanmaken
- [ ] Domain verificatie (DNS of .well-known)
- [ ] mcp-publisher CLI setup
- [ ] Publiceren naar registry

**Nice-to-have:**
- [ ] Dashboard widgets (stats, graphs)
- [ ] Email notifications (token expiring, usage alerts)
- [ ] API docs pagina
- [ ] Changelog/status page
