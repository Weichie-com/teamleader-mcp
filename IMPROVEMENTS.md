# Teamleader MCP - Verbeteringsanalyse

**Datum:** 2026-02-25  
**Live URL:** https://teamleadermcp.weichie.app  
**Status:** 52 tools, multi-tenant met MySQL, OAuth login

---

## 📊 Huidige Staat Samenvatting

### Architectuur
Het project bestaat uit twee repositories:
1. **teamleader-mcp** (TypeScript) - De core MCP server met 52 tools
2. **teamleader-hostedmcp** (Laravel 12 + Filament v5) - Multi-tenant hosted service

### Huidige Tools (52 totaal)

| Module | Tools | Status |
|--------|-------|--------|
| **Calendar** | events_list, event_info, event_create, event_update, event_delete | ✅ Compleet |
| **Contacts** | contacts_list, contact_info, contact_create, contact_update, contact_delete, contact_link_to_company | ✅ Compleet |
| **Companies** | companies_list, company_info, company_create, company_update, company_delete, company_tag, company_untag | ✅ Compleet |
| **Deals** | deals_list, deal_info, deal_create, deal_update, deal_move, deal_win, deal_lose, deal_delete, deal_phases_list, deal_lost_reasons_list | ✅ Compleet |
| **Invoices** | invoices_list, invoice_info, invoice_draft, invoice_send, invoice_book, invoice_delete, invoice_register_payment | ✅ Compleet |
| **Quotations** | quotations_list, quotation_info, quotation_create, quotation_update, quotation_send, quotation_accept, quotation_delete, quotation_download | ✅ Compleet |
| **Products** | products_list, product_info, product_create, product_update, product_delete | ✅ Compleet |
| **Time Tracking** | timetracking_list, timetracking_info, timetracking_add, timetracking_update, timetracking_delete | ✅ Compleet |
| **Timers** | timer_current, timer_start, timer_update, timer_stop, timer_resume, timer_discard | ✅ Compleet |
| **Email** | email_track, emails_list | ✅ Compleet |
| **Projects V2** | projects_list, project_info, project_create, project_update, project_close, project_reopen, project_tasks_list, project_task_info, project_task_create, project_task_update | ✅ Compleet |

### Hosted Service Features
- ✅ OAuth flow met Teamleader
- ✅ Multi-tenant met MySQL
- ✅ API call logging (tool, response_time, success)
- ✅ Plan-based rate limiting (free: 25, pro: 500, business: 2000, agency: unlimited)
- ✅ Automatic token refresh
- ✅ Session management met idle timeout
- ✅ Laravel encryption compatibiliteit
- ✅ Landing page met feature highlights
- ✅ Privacy & Terms pagina's

---

## 🔴 Missende API Coverage

### Hoge Prioriteit (Veel Gebruikt)

| Endpoint | Beschrijving | Impact |
|----------|--------------|--------|
| **users.list / users.info** | Teamleden ophalen | Nodig voor assignees, filters |
| **users.me** | Huidige ingelogde gebruiker | Essentieel voor context |
| **departments.list** | Afdelingen ophalen | Nodig voor invoice/project departement |
| **activityTypes.list** | Activiteit types | Nodig voor calendar events |
| **workTypes.list** | Werk types | Nodig voor timetracking |
| **files.list / files.info** | Bestanden ophalen | Document management |
| **files.upload / files.download** | Bestanden uploaden/downloaden | Veel gevraagd |

### Medium Prioriteit (Nice-to-have)

| Endpoint | Beschrijving |
|----------|--------------|
| **tickets.list / tickets.info** | Support tickets |
| **milestones.list / milestones.info** | Project milestones (legacy) |
| **subscriptions.list / subscriptions.info** | Terugkerende facturatie |
| **creditNotes.list / creditNotes.create** | Credit nota's |
| **paymentTerms.list** | Betalingstermijnen |
| **taxRates.list** | BTW tarieven |
| **businessTypes.list** | Bedrijfstypes |
| **webhooks.register / webhooks.list** | Webhook management |

### Lage Prioriteit (Specifieke Use Cases)

| Endpoint | Beschrijving |
|----------|--------------|
| **projects-v2/groups.list** | Project groepen |
| **projects-v2/materials.list** | Materialen |
| **dealPipelines.list** | Pipeline configuratie |
| **lostReasons.list** | Al geïmplementeerd als deal_lost_reasons_list |
| **customFields.list** | Custom fields metadata |
| **tags.list** | Beschikbare tags |

---

## 🎨 UX/Landing Page Verbeteringen

### Huidige Landing Page Analyse
De landing page (https://teamleadermcp.weichie.app) is **professioneel en goed ontworpen**:
- ✅ Duidelijke value proposition
- ✅ Feature highlights per module
- ✅ 3-stappen onboarding flow
- ✅ Secure OAuth messaging
- ✅ Mobile responsive

### Verbetervoorstellen

#### 1. **Pricing Section Toevoegen** 🔴 Hoge Prioriteit
```
Momenteel geen zichtbare pricing op de landing page.
Toevoegen:
- Free tier (25 calls/maand) → Lead generation
- Pro €7/mo (500 calls) → Impulse buy
- Business €29/mo (2000 calls) → Power users
- Agency (contact) → White-label
```

#### 2. **Tool Counter / Capabilities Badge** 
```
Huidige: geen tool count vermeld
Suggestie: "52 tools" badge toevoegen in hero section
```

#### 3. **Use Case Examples / Demo Video** 
```
Toevoegen:
- Korte video (30-60 sec) die toont hoe je in Claude vraagt
- Real examples: "Find all open deals for Acme" → result
```

#### 4. **FAQ Section**
```
Veelgestelde vragen:
- Is mijn data veilig? (pass-through, geen opslag)
- Wat kost het? (pricing tiers)
- Werkt het met Claude Desktop? (ja, primaire focus)
- Kan ik het ook lokaal draaien? (npm package)
```

#### 5. **Status/Changelog Page**
```
/status → Uptime monitoring
/changelog → Recent updates, nieuwe tools
```

#### 6. **Documentation Link**
```
/docs pagina bestaat (docs.html) maar is niet gelinkt vanuit nav.
Toevoegen aan header navigatie.
```

---

## 📋 Roadmap Voorstel (Prioriteit)

### 🚀 Phase 1: Quick Wins (1-2 weken)

| Item | Effort | Impact |
|------|--------|--------|
| ~~Add users.list, users.info, users.me~~ | Low | High |
| ~~Add departments.list~~ | Low | Medium |
| ~~Add activityTypes.list~~ | Low | Medium |
| ~~Add workTypes.list~~ | Low | Medium |
| Pricing section op landing page | Low | High |
| Link docs.html in navigatie | Low | Low |

### 🎯 Phase 2: File Support (2-3 weken)

| Item | Effort | Impact |
|------|--------|--------|
| files.list, files.info | Medium | High |
| files.upload | Medium | High |
| files.download (presigned URL) | Medium | High |
| Document preview in Claude? | High | Medium |

### 📈 Phase 3: Extended Coverage (3-4 weken)

| Item | Effort | Impact |
|------|--------|--------|
| tickets.list, tickets.info, tickets.create | Medium | Medium |
| subscriptions.list, subscriptions.info | Medium | Medium |
| creditNotes.list, creditNotes.create | Medium | Low |
| webhooks.register (proactieve notificaties) | High | High |

### 🏢 Phase 4: Enterprise Features (4-6 weken)

| Item | Effort | Impact |
|------|--------|--------|
| Stripe/Mollie billing integratie | High | High |
| MCP Registry publicatie | Medium | High |
| White-label option (Agency tier) | High | Medium |
| Audit logging dashboard | Medium | Low |
| Multi-language support (NL/EN/FR/DE) | Medium | Medium |

### 🔮 Phase 5: Advanced (Lange Termijn)

| Item | Beschrijving |
|------|--------------|
| **AI Insights** | "Analyseer mijn pipeline" → charts genereren |
| **Batch Operations** | Bulk updates via single request |
| **Custom Workflows** | Combine tools in sequences |
| **Zapier/n8n Integration** | MCP als trigger source |

---

## 🔧 Technische Verbeteringen

### Code Quality
1. **README.md tool count is outdated** - Zegt 42 tools maar er zijn er 52
2. **Test coverage** - Nagaan of nieuwe tools (projects-v2) tests hebben
3. **TypeScript strict mode** - Enkele `any` types vervangen

### Performance
1. **Connection pooling** - MySQL pool limit verhogen bij groei
2. **Response caching** - Voor read-only calls (users, departments)
3. **Batch API calls** - Teamleader ondersteunt geen batch, maar interne batching kan helpen

### Security
1. **Rate limiting per IP** - Naast per-tenant
2. **API key rotation** - Refresh tokens periodiek vernieuwen
3. **CORS restrictie** - Nu `*`, kan strenger

---

## 📊 Metrics om te Tracken

### Huidige (via api_calls tabel)
- ✅ Calls per tenant per maand
- ✅ Response times
- ✅ Success rate per tool

### Toe te Voegen
- [ ] Populairste tools (welke worden meest gebruikt?)
- [ ] Peak usage tijden
- [ ] Error categorisatie (auth vs rate limit vs API error)
- [ ] Tenant churn rate
- [ ] Conversion free → paid

---

## 💡 Conclusie & Aanbevelingen

### Top 5 Prioriteiten

1. **Add users/departments/workTypes tools** - Essentieel voor complete workflows
2. **Pricing section op landing page** - Nodig voor conversie
3. **File support** - Veel gevraagde feature
4. **Stripe billing integratie** - Monetisatie activeren
5. **MCP Registry publicatie** - Zichtbaarheid in Claude Desktop

### Wat Goed Gaat
- Solide architectuur (multi-tenant, token refresh, rate limiting)
- Goede API coverage voor core CRM flows
- Professionele landing page
- Privacy/security focus

### Belangrijkste Risico's
- Geen billing = geen revenue
- Missing "users" endpoint kan workflows breken
- Geen publieke listing in Claude Desktop

---

*Gegenereerd door Loena • Laatste update: 2026-02-25*
