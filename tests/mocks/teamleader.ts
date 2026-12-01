/**
 * Mock responses for Teamleader Focus API
 * Based on official API documentation: https://developer.teamleader.eu/
 */

// ============================================================================
// CONTACTS MOCKS - Updated to match official API structure
// ============================================================================

export const mockContacts = {
  list: {
    data: [
      {
        id: 'contact-uuid-1',
        first_name: 'John',
        last_name: 'Doe',
        status: 'active',
        salutation: 'Mr',
        emails: [
          {
            type: 'primary',
            email: 'john.doe@example.com',
          },
        ],
        telephones: [
          {
            type: 'phone',
            number: '+32 471 12 34 56',
          },
        ],
        website: 'https://johndoe.example.com',
        primary_address: {
          line_1: 'Main Street 123',
          postal_code: '1000',
          city: 'Brussels',
          country: 'BE',
        },
        gender: 'male',
        birthdate: '1985-06-15',
        iban: 'BE12123412341234',
        bic: 'BICBANK',
        national_identification_number: '86792345-L',
        language: 'nl',
        payment_term: {
          type: 'cash',
        },
        invoicing_preferences: {
          electronic_invoicing_address: null,
        },
        tags: ['vip', 'partner'],
        added_at: '2024-01-15T10:30:00+01:00',
        updated_at: '2026-01-20T14:00:00+01:00',
        web_url: 'https://focus.teamleader.eu/contact_detail.php?id=contact-uuid-1',
      },
      {
        id: 'contact-uuid-2',
        first_name: 'Jane',
        last_name: 'Smith',
        status: 'active',
        salutation: 'Ms',
        emails: [
          {
            type: 'primary',
            email: 'jane.smith@example.com',
          },
        ],
        telephones: [],
        website: null,
        primary_address: null,
        gender: 'female',
        birthdate: null,
        iban: null,
        bic: null,
        national_identification_number: null,
        language: 'en',
        payment_term: null,
        invoicing_preferences: {
          electronic_invoicing_address: null,
        },
        tags: [],
        added_at: '2025-03-10T09:00:00+01:00',
        updated_at: '2026-01-25T11:30:00+01:00',
        web_url: 'https://focus.teamleader.eu/contact_detail.php?id=contact-uuid-2',
      },
    ],
    meta: {
      page: {
        size: 20,
        number: 1,
      },
      matches: 2,
    },
  },

  info: {
    data: {
      id: 'contact-uuid-1',
      first_name: 'John',
      last_name: 'Doe',
      status: 'active',
      salutation: 'Mr',
      vat_number: 'BE0899623034',
      emails: [
        {
          type: 'primary',
          email: 'john.doe@example.com',
        },
      ],
      telephones: [
        {
          type: 'phone',
          number: '+32 471 12 34 56',
        },
      ],
      website: 'https://johndoe.example.com',
      addresses: [
        {
          type: 'primary',
          address: {
            line_1: 'Main Street 123',
            postal_code: '1000',
            city: 'Brussels',
            country: 'BE',
          },
        },
      ],
      gender: 'male',
      birthdate: '1985-06-15',
      iban: 'BE12123412341234',
      bic: 'BICBANK',
      national_identification_number: '00051730-A',
      companies: [
        {
          position: 'CEO',
          secondary_position: 'Technical lead',
          division: 'Engineering',
          decision_maker: true,
          company: {
            type: 'company',
            id: 'company-uuid-1',
          },
          is_primary: true,
        },
      ],
      language: 'en',
      payment_term: {
        type: 'cash',
      },
      invoicing_preferences: {
        electronic_invoicing_address: null,
      },
      remarks: 'First contact at expo',
      tags: ['vip', 'partner'],
      custom_fields: [],
      marketing_mails_consent: false,
      added_at: '2024-01-15T10:30:00+01:00',
      updated_at: '2026-01-20T14:00:00+01:00',
      web_url: 'https://focus.teamleader.eu/contact_detail.php?id=contact-uuid-1',
    },
  },
};

// ============================================================================
// EVENTS/CALENDAR MOCKS - Updated to match official API structure
// ============================================================================

export const mockEvents = {
  list: {
    data: [
      {
        id: 'event-uuid-1',
        creator: {
          type: 'user',
          id: 'user-uuid-1',
        },
        task: {
          type: 'task',
          id: 'task-uuid-1',
        },
        activity_type: {
          type: 'activityType',
          id: 'activity-type-uuid-1',
        },
        title: 'Team meeting',
        description: 'Weekly team sync',
        starts_at: '2026-02-01T10:00:00+01:00',
        ends_at: '2026-02-01T11:00:00+01:00',
        location: 'Office',
        attendees: [
          {
            type: 'user',
            id: 'user-uuid-1',
          },
        ],
        links: [
          {
            type: 'contact',
            id: 'contact-uuid-1',
          },
        ],
      },
      {
        id: 'event-uuid-2',
        creator: {
          type: 'user',
          id: 'user-uuid-1',
        },
        task: null,
        activity_type: {
          type: 'activityType',
          id: 'activity-type-uuid-2',
        },
        title: 'Client call',
        description: 'Discuss project',
        starts_at: '2026-02-01T14:00:00+01:00',
        ends_at: '2026-02-01T15:00:00+01:00',
        location: null,
        attendees: [],
        links: [
          {
            type: 'contact',
            id: 'contact-uuid-2',
          },
        ],
      },
    ],
    meta: {
      page: {
        size: 20,
        number: 1,
      },
      matches: 2,
    },
  },

  info: {
    data: {
      id: 'event-uuid-1',
      title: 'Team meeting',
      description: 'Weekly team sync',
      creator: {
        type: 'user',
        id: 'user-uuid-1',
      },
      task: {
        type: 'task',
        id: 'task-uuid-1',
      },
      activity_type: {
        type: 'activityType',
        id: 'activity-type-uuid-1',
      },
      starts_at: '2026-02-01T10:00:00+01:00',
      ends_at: '2026-02-01T11:00:00+01:00',
      location: 'Office',
      attendees: [
        {
          type: 'user',
          id: 'user-uuid-1',
        },
      ],
      links: [
        {
          type: 'contact',
          id: 'contact-uuid-1',
        },
      ],
    },
  },

  create: {
    type: 'event',
    id: 'event-uuid-new',
  },
};

// ============================================================================
// USERS MOCKS
// ============================================================================

// ============================================================================
// INVOICES MOCKS - Based on official API structure
// ============================================================================

export const mockInvoices = {
  list: {
    data: [
      {
        id: 'invoice-uuid-1',
        department: {
          type: 'department',
          id: 'department-uuid-1',
        },
        invoice_number: '2026 / 1',
        invoice_date: '2026-01-15',
        status: 'outstanding',
        due_on: '2026-02-15',
        paid: false,
        paid_at: null,
        sent: true,
        purchase_order_number: '000023',
        payment_reference: '+++084/2613/66074+++',
        invoicee: {
          name: 'Acme Corporation',
          vat_number: 'BE0899623035',
          customer: {
            type: 'company',
            id: 'company-uuid-1',
          },
          for_attention_of: {
            name: 'John Doe',
            contact: {
              type: 'contact',
              id: 'contact-uuid-1',
            },
          },
        },
        total: {
          tax_exclusive: {
            amount: 1000.00,
            currency: 'EUR',
          },
          tax_inclusive: {
            amount: 1210.00,
            currency: 'EUR',
          },
          payable: {
            amount: 1210.00,
            currency: 'EUR',
          },
          taxes: [
            {
              rate: 0.21,
              taxable: {
                amount: 1000.00,
                currency: 'EUR',
              },
              tax: {
                amount: 210.00,
                currency: 'EUR',
              },
            },
          ],
          due: {
            amount: 1210.00,
            currency: 'EUR',
          },
        },
        currency_exchange_rate: {
          from: 'EUR',
          to: 'EUR',
          rate: 1,
        },
        created_at: '2026-01-15T10:00:00+01:00',
        updated_at: '2026-01-15T10:30:00+01:00',
        web_url: 'https://focus.teamleader.eu/invoice_detail.php?id=invoice-uuid-1',
        file: {
          type: 'file',
          id: 'file-uuid-1',
        },
        deal: {
          type: 'deal',
          id: 'deal-uuid-1',
        },
        project: null,
      },
      {
        id: 'invoice-uuid-2',
        department: {
          type: 'department',
          id: 'department-uuid-1',
        },
        invoice_number: '2026 / 2',
        invoice_date: '2026-01-20',
        status: 'matched',
        due_on: '2026-02-20',
        paid: true,
        paid_at: '2026-01-25T14:00:00+01:00',
        sent: true,
        purchase_order_number: null,
        payment_reference: '+++084/2613/66075+++',
        invoicee: {
          name: 'John Doe',
          vat_number: null,
          customer: {
            type: 'contact',
            id: 'contact-uuid-1',
          },
          for_attention_of: null,
        },
        total: {
          tax_exclusive: {
            amount: 500.00,
            currency: 'EUR',
          },
          tax_inclusive: {
            amount: 605.00,
            currency: 'EUR',
          },
          payable: {
            amount: 605.00,
            currency: 'EUR',
          },
          taxes: [
            {
              rate: 0.21,
              taxable: {
                amount: 500.00,
                currency: 'EUR',
              },
              tax: {
                amount: 105.00,
                currency: 'EUR',
              },
            },
          ],
          due: {
            amount: 0.00,
            currency: 'EUR',
          },
        },
        currency_exchange_rate: {
          from: 'EUR',
          to: 'EUR',
          rate: 1,
        },
        created_at: '2026-01-20T09:00:00+01:00',
        updated_at: '2026-01-25T14:00:00+01:00',
        web_url: 'https://focus.teamleader.eu/invoice_detail.php?id=invoice-uuid-2',
        file: null,
        deal: null,
        project: null,
      },
    ],
    meta: {
      page: {
        size: 20,
        number: 1,
      },
      matches: 2,
    },
  },

  info: {
    data: {
      id: 'invoice-uuid-1',
      department: {
        type: 'department',
        id: 'department-uuid-1',
      },
      invoice_number: '2026 / 1',
      invoice_date: '2026-01-15',
      status: 'outstanding',
      due_on: '2026-02-15',
      paid: false,
      paid_at: null,
      sent: true,
      purchase_order_number: '000023',
      invoicee: {
        name: 'Acme Corporation',
        vat_number: 'BE0899623035',
        customer: {
          type: 'company',
          id: 'company-uuid-1',
        },
        for_attention_of: {
          name: 'John Doe',
          contact: {
            type: 'contact',
            id: 'contact-uuid-1',
          },
        },
        email: 'invoices@acme.com',
        national_identification_number: '123',
      },
      discounts: [],
      grouped_lines: [
        {
          section: {
            title: 'Development Services',
          },
          line_items: [
            {
              product: {
                type: 'product',
                id: 'product-uuid-1',
              },
              product_category: null,
              quantity: 10,
              description: 'Web Development Hours',
              extended_description: 'Frontend and backend development work',
              unit: {
                type: 'unitOfMeasure',
                id: 'unit-uuid-hours',
              },
              unit_price: {
                amount: 100.00,
                tax: 'excluding',
              },
              tax: {
                type: 'taxRate',
                id: 'tax-rate-uuid-21',
              },
              discount: null,
              total: {
                tax_exclusive: {
                  amount: 1000.00,
                  currency: 'EUR',
                },
                tax_exclusive_before_discount: {
                  amount: 1000.00,
                  currency: 'EUR',
                },
                tax_inclusive: {
                  amount: 1210.00,
                  currency: 'EUR',
                },
                tax_inclusive_before_discount: {
                  amount: 1210.00,
                  currency: 'EUR',
                },
              },
              withheld_tax: null,
            },
          ],
        },
      ],
      total: {
        tax_exclusive: {
          amount: 1000.00,
          currency: 'EUR',
        },
        tax_exclusive_before_discount: {
          amount: 1000.00,
          currency: 'EUR',
        },
        tax_inclusive: {
          amount: 1210.00,
          currency: 'EUR',
        },
        tax_inclusive_before_discount: {
          amount: 1210.00,
          currency: 'EUR',
        },
        taxes: [
          {
            rate: 0.21,
            taxable: {
              amount: 1000.00,
              currency: 'EUR',
            },
            tax: {
              amount: 210.00,
              currency: 'EUR',
            },
          },
        ],
        withheld_taxes: [],
        payable: {
          amount: 1210.00,
          currency: 'EUR',
        },
        due: {
          amount: 1210.00,
          currency: 'EUR',
        },
      },
      payment_term: {
        type: 'cash',
      },
      payments: [],
      payment_reference: '+++084/2613/66074+++',
      note: 'Thank you for your business',
      currency: 'EUR',
      currency_exchange_rate: {
        from: 'EUR',
        to: 'EUR',
        rate: 1,
      },
      expected_payment_method: null,
      file: {
        type: 'file',
        id: 'file-uuid-1',
      },
      deal: {
        type: 'deal',
        id: 'deal-uuid-1',
      },
      project: null,
      on_hold_since: null,
      custom_fields: [],
      created_at: '2026-01-15T10:00:00+01:00',
      updated_at: '2026-01-15T10:30:00+01:00',
      document_template: {
        type: 'documentTemplate',
        id: 'template-uuid-1',
      },
    },
  },

  draft: {
    type: 'invoice',
    id: 'invoice-uuid-new',
  },
};

// ============================================================================
// QUOTATIONS MOCKS - Based on official API structure
// ============================================================================

export const mockQuotations = {
  list: {
    data: [
      {
        id: 'quotation-uuid-1',
        deal: {
          type: 'deal',
          id: 'deal-uuid-1',
        },
        currency_exchange_rate: {
          from: 'EUR',
          to: 'EUR',
          rate: 1,
        },
        total: {
          tax_exclusive: {
            amount: 5000.00,
            currency: 'EUR',
          },
          tax_inclusive: {
            amount: 6050.00,
            currency: 'EUR',
          },
          taxes: [
            {
              rate: 0.21,
              taxable: {
                amount: 5000.00,
                currency: 'EUR',
              },
              tax: {
                amount: 1050.00,
                currency: 'EUR',
              },
            },
          ],
          purchase_price: null,
        },
        created_at: '2026-01-10T09:00:00+01:00',
        updated_at: '2026-01-10T10:30:00+01:00',
        status: 'open',
        name: 'Website Development Proposal',
      },
      {
        id: 'quotation-uuid-2',
        deal: {
          type: 'deal',
          id: 'deal-uuid-2',
        },
        currency_exchange_rate: {
          from: 'EUR',
          to: 'EUR',
          rate: 1,
        },
        total: {
          tax_exclusive: {
            amount: 2500.00,
            currency: 'EUR',
          },
          tax_inclusive: {
            amount: 3025.00,
            currency: 'EUR',
          },
          taxes: [
            {
              rate: 0.21,
              taxable: {
                amount: 2500.00,
                currency: 'EUR',
              },
              tax: {
                amount: 525.00,
                currency: 'EUR',
              },
            },
          ],
          purchase_price: null,
        },
        created_at: '2026-01-05T11:00:00+01:00',
        updated_at: '2026-01-08T14:00:00+01:00',
        status: 'accepted',
        name: 'Maintenance Contract',
      },
    ],
    meta: {
      page: {
        size: 20,
        number: 1,
      },
      matches: 2,
    },
  },

  info: {
    data: {
      id: 'quotation-uuid-1',
      deal: {
        type: 'deal',
        id: 'deal-uuid-1',
      },
      grouped_lines: [
        {
          section: {
            title: 'Development',
          },
          line_items: [
            {
              product: null,
              quantity: 40,
              description: 'Frontend Development',
              extended_description: 'React-based frontend implementation',
              unit: null,
              unit_price: {
                amount: 100.00,
                tax: 'excluding',
              },
              tax: {
                type: 'taxRate',
                id: 'tax-rate-uuid-21',
              },
              discount: null,
              purchase_price: null,
              total: {
                tax_exclusive: {
                  amount: 4000.00,
                  currency: 'EUR',
                },
                tax_exclusive_before_discount: {
                  amount: 4000.00,
                  currency: 'EUR',
                },
                tax_inclusive: {
                  amount: 4840.00,
                  currency: 'EUR',
                },
                tax_inclusive_before_discount: {
                  amount: 4840.00,
                  currency: 'EUR',
                },
              },
              periodicity: null,
            },
            {
              product: null,
              quantity: 10,
              description: 'Backend Development',
              extended_description: 'Node.js API development',
              unit: null,
              unit_price: {
                amount: 100.00,
                tax: 'excluding',
              },
              tax: {
                type: 'taxRate',
                id: 'tax-rate-uuid-21',
              },
              discount: null,
              purchase_price: null,
              total: {
                tax_exclusive: {
                  amount: 1000.00,
                  currency: 'EUR',
                },
                tax_exclusive_before_discount: {
                  amount: 1000.00,
                  currency: 'EUR',
                },
                tax_inclusive: {
                  amount: 1210.00,
                  currency: 'EUR',
                },
                tax_inclusive_before_discount: {
                  amount: 1210.00,
                  currency: 'EUR',
                },
              },
              periodicity: null,
            },
          ],
        },
      ],
      currency: 'EUR',
      currency_exchange_rate: {
        from: 'EUR',
        to: 'EUR',
        rate: 1,
      },
      total: {
        tax_exclusive: {
          amount: 5000.00,
          currency: 'EUR',
        },
        tax_inclusive: {
          amount: 6050.00,
          currency: 'EUR',
        },
        taxes: [
          {
            rate: 0.21,
            taxable: {
              amount: 5000.00,
              currency: 'EUR',
            },
            tax: {
              amount: 1050.00,
              currency: 'EUR',
            },
          },
        ],
        purchase_price: null,
      },
      discounts: [],
      created_at: '2026-01-10T09:00:00+01:00',
      updated_at: '2026-01-10T10:30:00+01:00',
      status: 'open',
      name: 'Website Development Proposal',
      document_template: {
        type: 'documentTemplate',
        id: 'template-uuid-1',
      },
    },
  },

  create: {
    type: 'quotation',
    id: 'quotation-uuid-new',
  },
};

// ============================================================================
// COMPANIES MOCKS - Based on official API structure
// ============================================================================

export const mockCompanies = {
  list: {
    data: [
      {
        id: 'company-uuid-1',
        name: 'Acme Corporation',
        status: 'active',
        business_type: {
          type: 'businessType',
          id: 'business-type-uuid-1',
        },
        vat_number: 'BE0899623035',
        national_identification_number: '63326426',
        emails: [
          {
            type: 'primary',
            email: 'info@acme.com',
          },
          {
            type: 'invoicing',
            email: 'invoices@acme.com',
          },
        ],
        telephones: [
          {
            type: 'phone',
            number: '+32 2 123 45 67',
          },
        ],
        website: 'https://acme.com',
        primary_address: {
          line_1: 'Main Street 100',
          postal_code: '1000',
          city: 'Brussels',
          country: 'BE',
        },
        iban: 'BE12123412341234',
        bic: 'BICBANK',
        language: 'nl',
        preferred_currency: 'EUR',
        payment_term: {
          type: 'after_invoice_date',
          days: 30,
        },
        invoicing_preferences: {
          electronic_invoicing_address: null,
        },
        responsible_user: {
          type: 'user',
          id: 'user-uuid-1',
        },
        added_at: '2024-01-01T10:00:00+01:00',
        updated_at: '2026-01-20T14:00:00+01:00',
        web_url: 'https://focus.teamleader.eu/company_detail.php?id=company-uuid-1',
        tags: ['partner', 'enterprise'],
      },
      {
        id: 'company-uuid-2',
        name: 'Small Business Inc',
        status: 'active',
        business_type: null,
        vat_number: null,
        national_identification_number: null,
        emails: [
          {
            type: 'primary',
            email: 'contact@smallbiz.com',
          },
        ],
        telephones: [],
        website: null,
        primary_address: null,
        iban: null,
        bic: null,
        language: 'en',
        preferred_currency: null,
        payment_term: null,
        invoicing_preferences: {
          electronic_invoicing_address: null,
        },
        responsible_user: null,
        added_at: '2025-06-01T09:00:00+02:00',
        updated_at: '2026-01-25T11:30:00+01:00',
        web_url: 'https://focus.teamleader.eu/company_detail.php?id=company-uuid-2',
        tags: [],
      },
    ],
    meta: {
      page: {
        size: 20,
        number: 1,
      },
      matches: 2,
    },
  },

  info: {
    data: {
      id: 'company-uuid-1',
      name: 'Acme Corporation',
      status: 'active',
      business_type: {
        type: 'businessType',
        id: 'business-type-uuid-1',
      },
      vat_number: 'BE0899623035',
      national_identification_number: '63326426',
      emails: [
        {
          type: 'primary',
          email: 'info@acme.com',
        },
      ],
      telephones: [
        {
          type: 'phone',
          number: '+32 2 123 45 67',
        },
      ],
      website: 'https://acme.com',
      addresses: [
        {
          type: 'primary',
          address: {
            line_1: 'Main Street 100',
            postal_code: '1000',
            city: 'Brussels',
            country: 'BE',
          },
        },
        {
          type: 'invoicing',
          address: {
            line_1: 'Invoice Street 50',
            postal_code: '1000',
            city: 'Brussels',
            country: 'BE',
          },
        },
      ],
      iban: 'BE12123412341234',
      bic: 'BICBANK',
      language: 'nl',
      preferred_currency: 'EUR',
      payment_term: {
        type: 'after_invoice_date',
        days: 30,
      },
      invoicing_preferences: {
        electronic_invoicing_address: null,
      },
      responsible_user: {
        type: 'user',
        id: 'user-uuid-1',
      },
      remarks: 'Important partner company',
      added_at: '2024-01-01T10:00:00+01:00',
      updated_at: '2026-01-20T14:00:00+01:00',
      web_url: 'https://focus.teamleader.eu/company_detail.php?id=company-uuid-1',
      tags: ['partner', 'enterprise'],
      custom_fields: [],
      marketing_mails_consent: true,
    },
  },

  add: {
    type: 'company',
    id: 'company-uuid-new',
  },
};

// ============================================================================
// DEALS MOCKS - Based on official API structure
// ============================================================================

export const mockDeals = {
  list: {
    data: [
      {
        id: 'deal-uuid-1',
        title: 'Website Redesign Project',
        summary: 'Complete overhaul of the corporate website',
        reference: '2026/1',
        status: 'open',
        lead: {
          customer: {
            type: 'company',
            id: 'company-uuid-1',
          },
          contact_person: {
            type: 'contact',
            id: 'contact-uuid-1',
          },
        },
        department: {
          type: 'department',
          id: 'department-uuid-1',
        },
        estimated_value: {
          amount: 15000.00,
          currency: 'EUR',
        },
        estimated_closing_date: '2026-03-15',
        estimated_probability: 0.75,
        weighted_value: {
          amount: 11250.00,
          currency: 'EUR',
        },
        purchase_order_number: 'PO-2026-001',
        current_phase: {
          type: 'dealPhase',
          id: 'phase-uuid-2',
        },
        responsible_user: {
          type: 'user',
          id: 'user-uuid-1',
        },
        closed_at: null,
        source: {
          type: 'dealSource',
          id: 'source-uuid-1',
        },
        lost_reason: null,
        created_at: '2026-01-10T09:00:00+01:00',
        updated_at: '2026-01-25T14:30:00+01:00',
        web_url: 'https://focus.teamleader.eu/sale_detail.php?id=deal-uuid-1',
        currency_exchange_rate: {
          from: 'EUR',
          to: 'EUR',
          rate: 1,
        },
        pipeline: {
          type: 'dealPipeline',
          id: 'pipeline-uuid-1',
        },
      },
      {
        id: 'deal-uuid-2',
        title: 'Mobile App Development',
        summary: null,
        reference: '2026/2',
        status: 'won',
        lead: {
          customer: {
            type: 'contact',
            id: 'contact-uuid-2',
          },
          contact_person: null,
        },
        department: {
          type: 'department',
          id: 'department-uuid-1',
        },
        estimated_value: {
          amount: 25000.00,
          currency: 'EUR',
        },
        estimated_closing_date: '2026-02-01',
        estimated_probability: 1.0,
        weighted_value: {
          amount: 25000.00,
          currency: 'EUR',
        },
        purchase_order_number: null,
        current_phase: {
          type: 'dealPhase',
          id: 'phase-uuid-4',
        },
        responsible_user: {
          type: 'user',
          id: 'user-uuid-1',
        },
        closed_at: '2026-01-28T16:00:00+01:00',
        source: null,
        lost_reason: null,
        created_at: '2025-12-01T10:00:00+01:00',
        updated_at: '2026-01-28T16:00:00+01:00',
        web_url: 'https://focus.teamleader.eu/sale_detail.php?id=deal-uuid-2',
        currency_exchange_rate: {
          from: 'EUR',
          to: 'EUR',
          rate: 1,
        },
        pipeline: {
          type: 'dealPipeline',
          id: 'pipeline-uuid-1',
        },
      },
    ],
    meta: {
      page: {
        size: 20,
        number: 1,
      },
      matches: 2,
    },
  },

  info: {
    data: {
      id: 'deal-uuid-1',
      title: 'Website Redesign Project',
      summary: 'Complete overhaul of the corporate website',
      reference: '2026/1',
      status: 'open',
      lead: {
        customer: {
          type: 'company',
          id: 'company-uuid-1',
        },
        contact_person: {
          type: 'contact',
          id: 'contact-uuid-1',
        },
      },
      department: {
        type: 'department',
        id: 'department-uuid-1',
      },
      estimated_value: {
        amount: 15000.00,
        currency: 'EUR',
      },
      estimated_closing_date: '2026-03-15',
      estimated_probability: 0.75,
      weighted_value: {
        amount: 11250.00,
        currency: 'EUR',
      },
      purchase_order_number: 'PO-2026-001',
      current_phase: {
        type: 'dealPhase',
        id: 'phase-uuid-2',
      },
      responsible_user: {
        type: 'user',
        id: 'user-uuid-1',
      },
      closed_at: null,
      source: {
        type: 'dealSource',
        id: 'source-uuid-1',
      },
      phase_history: [
        {
          phase: {
            type: 'dealPhase',
            id: 'phase-uuid-1',
          },
          started_at: '2026-01-10T09:00:00+01:00',
          started_by: {
            type: 'user',
            id: 'user-uuid-1',
          },
        },
        {
          phase: {
            type: 'dealPhase',
            id: 'phase-uuid-2',
          },
          started_at: '2026-01-15T11:00:00+01:00',
          started_by: {
            type: 'user',
            id: 'user-uuid-1',
          },
        },
      ],
      quotations: [
        {
          id: 'quotation-uuid-1',
          type: 'quotation',
        },
      ],
      lost_reason: null,
      created_at: '2026-01-10T09:00:00+01:00',
      updated_at: '2026-01-25T14:30:00+01:00',
      web_url: 'https://focus.teamleader.eu/sale_detail.php?id=deal-uuid-1',
      custom_fields: [],
      currency_exchange_rate: {
        from: 'EUR',
        to: 'EUR',
        rate: 1,
      },
      pipeline: {
        type: 'dealPipeline',
        id: 'pipeline-uuid-1',
      },
    },
  },

  create: {
    type: 'deal',
    id: 'deal-uuid-new',
  },
};

export const mockDealPhases = {
  list: {
    data: [
      {
        id: 'phase-uuid-1',
        name: 'New',
        actions: ['create_task'],
        requires_attention_after: {
          amount: 3,
          unit: 'days',
        },
        probability: 0.1,
      },
      {
        id: 'phase-uuid-2',
        name: 'Qualifying',
        actions: ['create_call'],
        requires_attention_after: {
          amount: 7,
          unit: 'days',
        },
        probability: 0.25,
      },
      {
        id: 'phase-uuid-3',
        name: 'Proposal',
        actions: ['create_meeting'],
        requires_attention_after: {
          amount: 14,
          unit: 'days',
        },
        probability: 0.5,
      },
      {
        id: 'phase-uuid-4',
        name: 'Negotiation',
        actions: [],
        requires_attention_after: {
          amount: 7,
          unit: 'days',
        },
        probability: 0.75,
      },
    ],
  },
};

export const mockDealPipelines = {
  list: {
    data: [
      {
        id: 'pipeline-uuid-1',
        name: 'Sales Pipeline',
        status: 'open',
        phases: [
          { type: 'dealPhase', id: 'phase-uuid-1' },
          { type: 'dealPhase', id: 'phase-uuid-2' },
        ],
        created_at: '2023-08-30T11:54:16+00:00',
      },
      {
        id: 'pipeline-uuid-2',
        name: 'Archive Pipeline',
        status: 'open',
        phases: [
          { type: 'dealPhase', id: 'phase-uuid-3' },
        ],
        created_at: '2026-08-27T11:46:47+00:00',
      },
    ],
    meta: {
      default: 'pipeline-uuid-1',
    },
  },
};

export const mockLostReasons = {
  list: {
    data: [
      {
        id: 'lost-reason-uuid-1',
        name: 'Price too high',
      },
      {
        id: 'lost-reason-uuid-2',
        name: 'Chose competitor',
      },
      {
        id: 'lost-reason-uuid-3',
        name: 'Project cancelled',
      },
    ],
  },
};

// ============================================================================
// PRODUCTS MOCKS - Based on official API structure
// ============================================================================

export const mockProducts = {
  list: {
    data: [
      {
        id: 'product-uuid-1',
        name: 'Web Development Hour',
        description: 'One hour of web development work',
        code: 'WEB-DEV-HOUR',
        purchase_price: null,
        selling_price: {
          amount: 100.00,
          currency: 'EUR',
        },
        unit: {
          type: 'unitOfMeasure',
          id: 'unit-uuid-hours',
        },
        added_at: '2024-01-01T10:00:00+01:00',
        updated_at: '2026-01-15T09:00:00+01:00',
      },
      {
        id: 'product-uuid-2',
        name: 'Hosting Package - Basic',
        description: 'Monthly hosting for small websites',
        code: 'HOST-BASIC',
        purchase_price: {
          amount: 5.00,
          currency: 'EUR',
        },
        selling_price: {
          amount: 25.00,
          currency: 'EUR',
        },
        unit: {
          type: 'unitOfMeasure',
          id: 'unit-uuid-month',
        },
        added_at: '2024-06-01T10:00:00+02:00',
        updated_at: '2026-01-10T11:00:00+01:00',
      },
      {
        id: 'product-uuid-3',
        name: 'Domain Registration',
        description: 'Annual domain name registration',
        code: 'DOMAIN-REG',
        purchase_price: {
          amount: 8.00,
          currency: 'EUR',
        },
        selling_price: {
          amount: 15.00,
          currency: 'EUR',
        },
        unit: null,
        added_at: '2025-01-01T10:00:00+01:00',
        updated_at: '2026-01-01T10:00:00+01:00',
      },
    ],
    meta: {
      page: {
        size: 20,
        number: 1,
      },
      matches: 3,
    },
  },

  info: {
    data: {
      id: 'product-uuid-1',
      name: 'Web Development Hour',
      description: 'One hour of web development work',
      code: 'WEB-DEV-HOUR',
      purchase_price: null,
      selling_price: {
        amount: 100.00,
        currency: 'EUR',
      },
      department: {
        type: 'department',
        id: 'department-uuid-1',
      },
      product_category: {
        type: 'productCategory',
        id: 'category-uuid-services',
      },
      tax: {
        type: 'taxRate',
        id: 'tax-rate-uuid-21',
      },
      unit: {
        type: 'unitOfMeasure',
        id: 'unit-uuid-hours',
      },
      stock: null,
      configuration: {
        stock_management_enabled: false,
      },
      custom_fields: [],
      price_list_prices: [],
      added_at: '2024-01-01T10:00:00+01:00',
      updated_at: '2026-01-15T09:00:00+01:00',
    },
  },

  add: {
    type: 'product',
    id: 'product-uuid-new',
  },
};

// ============================================================================
// TIME TRACKING MOCKS - Based on official API structure
// ============================================================================

export const mockTimeTracking = {
  list: {
    data: [
      {
        id: 'timetracking-uuid-1',
        user: {
          type: 'user',
          id: 'user-uuid-1',
        },
        work_type: {
          type: 'workType',
          id: 'worktype-uuid-1',
        },
        started_on: '2026-01-30',
        started_at: '2026-01-30T09:00:00+01:00',
        ended_at: '2026-01-30T12:00:00+01:00',
        duration: 10800, // 3 hours in seconds
        description: 'Frontend development for homepage',
        subject: {
          type: 'milestone',
          id: 'milestone-uuid-1',
        },
        invoiceable: true,
        billing_info: {
          billed: false,
          invoice: null,
        },
        hourly_rate: {
          amount: 100.00,
          currency: 'EUR',
        },
      },
      {
        id: 'timetracking-uuid-2',
        user: {
          type: 'user',
          id: 'user-uuid-1',
        },
        work_type: {
          type: 'workType',
          id: 'worktype-uuid-2',
        },
        started_on: '2026-01-30',
        started_at: '2026-01-30T13:00:00+01:00',
        ended_at: '2026-01-30T15:30:00+01:00',
        duration: 9000, // 2.5 hours in seconds
        description: 'Bug fixing and testing',
        subject: {
          type: 'ticket',
          id: 'ticket-uuid-1',
        },
        invoiceable: true,
        billing_info: {
          billed: true,
          invoice: {
            type: 'invoice',
            id: 'invoice-uuid-1',
          },
        },
        hourly_rate: {
          amount: 85.00,
          currency: 'EUR',
        },
      },
      {
        id: 'timetracking-uuid-3',
        user: {
          type: 'user',
          id: 'user-uuid-1',
        },
        work_type: null,
        started_on: '2026-01-29',
        started_at: '2026-01-29T14:00:00+01:00',
        ended_at: '2026-01-29T15:00:00+01:00',
        duration: 3600, // 1 hour in seconds
        description: 'Internal meeting',
        subject: null,
        invoiceable: false,
        billing_info: null,
        hourly_rate: null,
      },
    ],
    meta: {
      page: {
        size: 20,
        number: 1,
      },
      matches: 3,
    },
  },

  info: {
    data: {
      id: 'timetracking-uuid-1',
      user: {
        type: 'user',
        id: 'user-uuid-1',
      },
      work_type: {
        type: 'workType',
        id: 'worktype-uuid-1',
      },
      started_on: '2026-01-30',
      started_at: '2026-01-30T09:00:00+01:00',
      ended_at: '2026-01-30T12:00:00+01:00',
      duration: 10800,
      description: 'Frontend development for homepage',
      subject: {
        type: 'milestone',
        id: 'milestone-uuid-1',
      },
      invoiceable: true,
      locked: false,
      updatable: true,
      billing_info: {
        billed: false,
        invoice: null,
      },
      hourly_rate: {
        amount: 100.00,
        currency: 'EUR',
      },
    },
  },

  add: {
    type: 'timeTracking',
    id: 'timetracking-uuid-new',
  },
};

export const mockTimers = {
  current: {
    data: {
      id: 'timer-uuid-1',
      user: {
        type: 'user',
        id: 'user-uuid-1',
      },
      work_type: {
        type: 'workType',
        id: 'worktype-uuid-1',
      },
      started_at: '2026-01-31T09:00:00+01:00',
      description: 'Working on feature X',
      subject: {
        type: 'milestone',
        id: 'milestone-uuid-1',
      },
      invoiceable: true,
    },
  },

  start: {
    type: 'timer',
    id: 'timer-uuid-new',
  },
};

// ============================================================================
// DEPARTMENTS MOCKS
// ============================================================================

export const mockDepartments = {
  list: {
    data: [
      {
        id: 'department-uuid-1',
        name: 'Main Department',
        vat_number: 'BE0899623035',
        currency: 'EUR',
        emails: [
          {
            type: 'primary',
            email: 'info@company.com',
          },
        ],
        status: 'active',
      },
    ],
    meta: {
      page: {
        size: 20,
        number: 1,
      },
      matches: 1,
    },
  },
};

// ============================================================================
// TAX RATES MOCKS
// ============================================================================

export const mockTaxRates = {
  list: {
    data: [
      {
        id: 'tax-rate-uuid-21',
        description: '21%',
        rate: 0.21,
        department: {
          type: 'department',
          id: 'department-uuid-1',
        },
      },
      {
        id: 'tax-rate-uuid-6',
        description: '6%',
        rate: 0.06,
        department: {
          type: 'department',
          id: 'department-uuid-1',
        },
      },
      {
        id: 'tax-rate-uuid-0',
        description: '0%',
        rate: 0,
        department: {
          type: 'department',
          id: 'department-uuid-1',
        },
      },
    ],
    meta: {
      page: {
        size: 20,
        number: 1,
      },
      matches: 3,
    },
  },
};

// ============================================================================
// SUBSCRIPTIONS MOCKS - Based on official API structure
// ============================================================================

export const mockSubscriptions = {
  list: {
    data: [
      {
        id: 'subscription-uuid-1',
        title: 'Monthly Hosting Package',
        department: {
          type: 'department',
          id: 'department-uuid-1',
        },
        status: 'active',
        invoicee: {
          name: 'Acme Corporation',
          vat_number: 'BE0899623035',
          customer: {
            type: 'company',
            id: 'company-uuid-1',
          },
          for_attention_of: null,
        },
        starts_on: '2026-01-01',
        repeat_after: {
          amount: 1,
          unit: 'month',
        },
        next_renewal_date: '2026-04-01',
        send_automatically: true,
        total: {
          tax_exclusive: {
            amount: 250.00,
            currency: 'EUR',
          },
          tax_inclusive: {
            amount: 302.50,
            currency: 'EUR',
          },
        },
        created_at: '2025-12-15T10:00:00+01:00',
        updated_at: '2026-02-28T14:00:00+01:00',
      },
      {
        id: 'subscription-uuid-2',
        title: 'Annual Support Contract',
        department: {
          type: 'department',
          id: 'department-uuid-1',
        },
        status: 'deactivated',
        invoicee: {
          name: 'Small Business Inc',
          vat_number: null,
          customer: {
            type: 'company',
            id: 'company-uuid-2',
          },
          for_attention_of: null,
        },
        starts_on: '2025-06-01',
        repeat_after: {
          amount: 1,
          unit: 'year',
        },
        next_renewal_date: null,
        send_automatically: false,
        total: {
          tax_exclusive: {
            amount: 1200.00,
            currency: 'EUR',
          },
          tax_inclusive: {
            amount: 1452.00,
            currency: 'EUR',
          },
        },
        created_at: '2025-05-20T09:00:00+02:00',
        updated_at: '2026-01-10T11:30:00+01:00',
      },
    ],
    meta: {
      page: {
        size: 20,
        number: 1,
      },
      matches: 2,
    },
  },

  info: {
    data: {
      id: 'subscription-uuid-1',
      title: 'Monthly Hosting Package',
      department: {
        type: 'department',
        id: 'department-uuid-1',
      },
      status: 'active',
      invoicee: {
        name: 'Acme Corporation',
        vat_number: 'BE0899623035',
        customer: {
          type: 'company',
          id: 'company-uuid-1',
        },
        for_attention_of: null,
      },
      starts_on: '2026-01-01',
      repeat_after: {
        amount: 1,
        unit: 'month',
      },
      next_renewal_date: '2026-04-01',
      send_automatically: true,
      total: {
        tax_exclusive: {
          amount: 250.00,
          currency: 'EUR',
        },
        tax_inclusive: {
          amount: 302.50,
          currency: 'EUR',
        },
      },
      grouped_lines: [
        {
          section: {
            title: 'Hosting Services',
          },
          line_items: [
            {
              product: null,
              quantity: 1,
              description: 'Web Hosting - Premium Plan',
              extended_description: null,
              unit: null,
              unit_price: {
                amount: 250.00,
                tax: 'excluding',
              },
              tax: {
                type: 'taxRate',
                id: 'tax-rate-uuid-21',
              },
              discount: null,
            },
          ],
        },
      ],
      payment_term: {
        type: 'cash',
      },
      note: 'Auto-renewing hosting subscription',
      currency: 'EUR',
      created_at: '2025-12-15T10:00:00+01:00',
      updated_at: '2026-02-28T14:00:00+01:00',
    },
  },

  create: {
    type: 'subscription',
    id: 'new-subscription-uuid',
  },
};

// ============================================================================
// HELPER FUNCTION - Create mock fetch for testing
// ============================================================================

export function createMockFetch(responses: Record<string, unknown>) {
  return async (url: string, _options?: RequestInit): Promise<Response> => {
    const endpoint = url.replace('https://api.focus.teamleader.eu/', '');
    
    const response = responses[endpoint];
    
    if (!response) {
      return new Response(
        JSON.stringify({
          errors: [{ title: `Unknown endpoint: ${endpoint}` }],
        }),
        {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    return new Response(JSON.stringify(response), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'X-RateLimit-Limit': '200',
        'X-RateLimit-Remaining': '199',
      },
    });
  };
}

// ============================================================================
// USERS MOCKS - Based on official API structure
// ============================================================================

export const mockUsers = {
  list: {
    data: [
      {
        id: 'user-uuid-1',
        account: {
          type: 'account',
          id: 'account-uuid-1',
        },
        first_name: 'Johan',
        last_name: 'De Smedt',
        email: 'johan.desmedt@example.com',
        language: 'nl',
        status: 'active',
        function: 'Developer',
        phone_numbers: [
          {
            type: 'phone',
            number: '+32 471 12 34 56',
          },
        ],
        avatar_url: 'https://example.com/avatars/johan.jpg',
      },
      {
        id: 'user-uuid-2',
        account: {
          type: 'account',
          id: 'account-uuid-1',
        },
        first_name: 'Marie',
        last_name: 'Janssen',
        email: 'marie.janssen@example.com',
        language: 'nl',
        status: 'deactivated',
        function: 'Designer',
        phone_numbers: [],
        avatar_url: null,
      },
    ],
    meta: {
      page: {
        size: 20,
        number: 1,
      },
      matches: 2,
    },
  },

  info: {
    data: {
      id: 'user-uuid-1',
      account: {
        type: 'account',
        id: 'account-uuid-1',
      },
      first_name: 'Johan',
      last_name: 'De Smedt',
      email: 'johan.desmedt@example.com',
      language: 'nl',
      status: 'active',
      function: 'Developer',
      phone_numbers: [
        {
          type: 'phone',
          number: '+32 471 12 34 56',
        },
      ],
      avatar_url: 'https://example.com/avatars/johan.jpg',
    },
  },

  me: {
    data: {
      id: 'user-uuid-1',
      account: {
        type: 'account',
        id: 'account-uuid-1',
      },
      first_name: 'Johan',
      last_name: 'De Smedt',
      email: 'johan.desmedt@example.com',
      language: 'nl',
      status: 'active',
      function: 'Developer',
      phone_numbers: [
        {
          type: 'phone',
          number: '+32 471 12 34 56',
        },
      ],
      avatar_url: 'https://example.com/avatars/johan.jpg',
    },
  },

  teams: {
    data: [
      {
        id: 'team-uuid-1',
        name: 'Development Team',
        members: [
          {
            type: 'user',
            id: 'user-uuid-1',
          },
          {
            type: 'user',
            id: 'user-uuid-2',
          },
        ],
      },
    ],
  },

  departments: {
    data: [
      {
        id: 'department-uuid-1',
        name: 'Main Department',
        currency: 'EUR',
        vat_number: 'BE0899623035',
        status: 'active',
      },
    ],
  },
};

// ============================================================================
// NOTES MOCKS - Based on official API structure
// ============================================================================

export const mockNotes = {
  list: {
    data: [
      {
        id: 'note-uuid-1',
        subject: {
          type: 'contact',
          id: 'contact-uuid-1',
        },
        content: 'Follow up on the proposal by end of week.',
        reminder_at: '2026-02-10T09:00:00+01:00',
        created_at: '2026-02-01T10:30:00+01:00',
        updated_at: '2026-02-01T10:30:00+01:00',
        creator: {
          type: 'user',
          id: 'user-uuid-1',
        },
      },
      {
        id: 'note-uuid-2',
        subject: {
          type: 'contact',
          id: 'contact-uuid-1',
        },
        content: 'Client prefers email communication over phone.',
        reminder_at: null,
        created_at: '2026-01-20T14:00:00+01:00',
        updated_at: '2026-01-25T09:15:00+01:00',
        creator: {
          type: 'user',
          id: 'user-uuid-1',
        },
      },
    ],
    meta: {
      page: {
        size: 20,
        number: 1,
      },
      matches: 2,
    },
  },

  info: {
    data: {
      id: 'note-uuid-1',
      subject: {
        type: 'contact',
        id: 'contact-uuid-1',
      },
      content: 'Follow up on the proposal by end of week.',
      reminder_at: '2026-02-10T09:00:00+01:00',
      created_at: '2026-02-01T10:30:00+01:00',
      updated_at: '2026-02-01T10:30:00+01:00',
      creator: {
        type: 'user',
        id: 'user-uuid-1',
      },
    },
  },

  create: {
    type: 'note',
    id: 'new-note-uuid',
  },
};

// ============================================================================
// CREDIT NOTES MOCKS - Based on official API structure
// ============================================================================

export const mockCreditNotes = {
  list: {
    data: [
      {
        id: 'credit-note-uuid-1',
        department: {
          type: 'department',
          id: 'department-uuid-1',
        },
        credit_note_number: null,
        credit_note_date: '2026-02-15',
        status: 'draft',
        invoice: {
          type: 'invoice',
          id: 'invoice-uuid-1',
        },
        invoicee: {
          name: 'Acme Corporation',
          vat_number: 'BE0899623035',
          customer: {
            type: 'company',
            id: 'company-uuid-1',
          },
          for_attention_of: null,
          email: 'invoices@acme.com',
        },
        total: {
          tax_exclusive: {
            amount: 500.00,
            currency: 'EUR',
          },
          tax_inclusive: {
            amount: 605.00,
            currency: 'EUR',
          },
          payable: {
            amount: 605.00,
            currency: 'EUR',
          },
          taxes: [
            {
              rate: 0.21,
              taxable: {
                amount: 500.00,
                currency: 'EUR',
              },
              tax: {
                amount: 105.00,
                currency: 'EUR',
              },
            },
          ],
        },
        currency_exchange_rate: {
          from: 'EUR',
          to: 'EUR',
          rate: 1,
        },
        file: null,
        created_at: '2026-02-15T10:00:00+01:00',
        updated_at: '2026-02-15T10:00:00+01:00',
      },
      {
        id: 'credit-note-uuid-2',
        department: {
          type: 'department',
          id: 'department-uuid-1',
        },
        credit_note_number: 'CN-2026 / 1',
        credit_note_date: '2026-02-01',
        status: 'booked',
        invoice: {
          type: 'invoice',
          id: 'invoice-uuid-2',
        },
        invoicee: {
          name: 'Small Business Inc',
          vat_number: null,
          customer: {
            type: 'company',
            id: 'company-uuid-2',
          },
          for_attention_of: null,
          email: 'contact@smallbiz.com',
        },
        total: {
          tax_exclusive: {
            amount: 250.00,
            currency: 'EUR',
          },
          tax_inclusive: {
            amount: 302.50,
            currency: 'EUR',
          },
          payable: {
            amount: 302.50,
            currency: 'EUR',
          },
          taxes: [
            {
              rate: 0.21,
              taxable: {
                amount: 250.00,
                currency: 'EUR',
              },
              tax: {
                amount: 52.50,
                currency: 'EUR',
              },
            },
          ],
        },
        currency_exchange_rate: {
          from: 'EUR',
          to: 'EUR',
          rate: 1,
        },
        file: {
          type: 'file',
          id: 'file-uuid-1',
        },
        created_at: '2026-02-01T09:00:00+01:00',
        updated_at: '2026-02-01T12:00:00+01:00',
      },
    ],
    meta: {
      page: {
        size: 20,
        number: 1,
      },
      matches: 2,
    },
  },

  info: {
    data: {
      id: 'credit-note-uuid-1',
      department: {
        type: 'department',
        id: 'department-uuid-1',
      },
      credit_note_number: null,
      credit_note_date: '2026-02-15',
      status: 'draft',
      invoice: {
        type: 'invoice',
        id: 'invoice-uuid-1',
      },
      invoicee: {
        name: 'Acme Corporation',
        vat_number: 'BE0899623035',
        customer: {
          type: 'company',
          id: 'company-uuid-1',
        },
        for_attention_of: null,
        email: 'invoices@acme.com',
      },
      total: {
        tax_exclusive: {
          amount: 500.00,
          currency: 'EUR',
        },
        tax_inclusive: {
          amount: 605.00,
          currency: 'EUR',
        },
        payable: {
          amount: 605.00,
          currency: 'EUR',
        },
        taxes: [
          {
            rate: 0.21,
            taxable: {
              amount: 500.00,
              currency: 'EUR',
            },
            tax: {
              amount: 105.00,
              currency: 'EUR',
            },
          },
        ],
      },
      grouped_lines: [
        {
          section: {
            title: 'Refund Items',
          },
          line_items: [
            {
              product: null,
              product_category: null,
              quantity: 5,
              description: 'Refund for unused consulting hours',
              extended_description: null,
              unit: null,
              unit_price: {
                amount: 100.00,
                tax: 'excluding',
              },
              tax: {
                type: 'taxRate',
                id: 'tax-rate-uuid-21',
              },
              discount: null,
              total: {
                tax_exclusive: {
                  amount: 500.00,
                  currency: 'EUR',
                },
                tax_exclusive_before_discount: {
                  amount: 500.00,
                  currency: 'EUR',
                },
                tax_inclusive: {
                  amount: 605.00,
                  currency: 'EUR',
                },
                tax_inclusive_before_discount: {
                  amount: 605.00,
                  currency: 'EUR',
                },
              },
            },
          ],
        },
      ],
      payment_term: {
        type: 'cash',
      },
      note: 'Refund for overpayment',
      currency_exchange_rate: {
        from: 'EUR',
        to: 'EUR',
        rate: 1,
      },
      file: null,
      created_at: '2026-02-15T10:00:00+01:00',
      updated_at: '2026-02-15T10:00:00+01:00',
    },
  },

  create: {
    type: 'creditNote',
    id: 'new-credit-note-uuid',
  },

  download: {
    data: {
      location: 'https://cdn.teamleader.eu/credit-note.pdf',
    },
  },
};

// ============================================================================
// CALLS MOCKS
// ============================================================================

// Note: response shape matches the real Teamleader Focus calls API
// (apiary, Nov 2023 + Feb 2024): participant.customer / scheduled_at /
// status / deal — NOT the old subject/duration/note shape.
export const mockCalls = {
  list: {
    data: [
      {
        id: '11111111-1111-1111-1111-111111111111',
        added_at: '2026-02-20T14:05:00+00:00',
        participant: {
          customer: { type: 'company', id: '22222222-2222-2222-2222-222222222222' },
          contact: { type: 'contact', id: '33333333-3333-3333-3333-333333333333' },
        },
        description: 'Follow-up call about project',
        outcome: { type: 'callOutcome', id: '44444444-4444-4444-4444-444444444444' },
        outcome_summary: 'Client is interested in the proposal',
        assignee: { type: 'user', id: '55555555-5555-5555-5555-555555555555' },
        scheduled_at: '2026-02-20T14:00:00+00:00',
        status: 'completed',
        deal: { type: 'deal', id: '66666666-6666-6666-6666-666666666666' },
      },
      {
        id: '77777777-7777-7777-7777-777777777777',
        added_at: '2026-02-21T10:00:00+00:00',
        participant: {
          customer: { type: 'company', id: '22222222-2222-2222-2222-222222222222' },
          contact: null,
        },
        description: 'Cold call',
        outcome: null,
        outcome_summary: null,
        assignee: { type: 'user', id: '55555555-5555-5555-5555-555555555555' },
        scheduled_at: '2026-02-21T10:00:00+00:00',
        status: 'open',
        deal: null,
      },
    ],
    meta: { page: { size: 20, number: 1 }, matches: 2 },
  },
  info: {
    data: {
      id: '11111111-1111-1111-1111-111111111111',
      added_at: '2026-02-20T14:05:00+00:00',
      completed_at: '2026-02-20T14:30:00+00:00',
      participant: {
        customer: { type: 'company', id: '22222222-2222-2222-2222-222222222222' },
        contact: { type: 'contact', id: '33333333-3333-3333-3333-333333333333' },
      },
      description: 'Follow-up call about project',
      outcome: { type: 'callOutcome', id: '44444444-4444-4444-4444-444444444444' },
      outcome_summary: 'Client is interested in the proposal',
      assignee: { type: 'user', id: '55555555-5555-5555-5555-555555555555' },
      scheduled_at: '2026-02-20T14:00:00+00:00',
      status: 'completed',
      deal: { type: 'deal', id: '66666666-6666-6666-6666-666666666666' },
      custom_fields: [],
    },
  },
  create: {
    type: 'call',
    id: '88888888-8888-8888-8888-888888888888',
  },
};

// ============================================================================
// TAGS MOCKS
// ============================================================================

export const mockTags = {
  list: {
    data: [
      { id: 'tag-uuid-1', tag: 'VIP' },
      { id: 'tag-uuid-2', tag: 'Partner' },
      { id: 'tag-uuid-3', tag: 'Lead' },
    ],
    meta: { page: { size: 20, number: 1 }, matches: 3 },
  },
};

// ============================================================================
// CUSTOM FIELDS MOCKS
// ============================================================================

export const mockCustomFields = {
  list: {
    data: [
      {
        id: 'cf-uuid-1',
        context: 'contact',
        label: 'Preferred Language',
        type: 'single_select',
        configuration: {
          options: [
            { id: 'opt-1', value: 'Dutch' },
            { id: 'opt-2', value: 'French' },
            { id: 'opt-3', value: 'English' },
          ],
        },
        required: false,
      },
      {
        id: 'cf-uuid-2',
        context: 'deal',
        label: 'Expected Close Date',
        type: 'date',
        configuration: {},
        required: true,
      },
    ],
    meta: { page: { size: 20, number: 1 }, matches: 2 },
  },
  info: {
    data: {
      id: 'cf-uuid-1',
      context: 'contact',
      label: 'Preferred Language',
      type: 'single_select',
      configuration: {
        options: [
          { id: 'opt-1', value: 'Dutch' },
          { id: 'opt-2', value: 'French' },
          { id: 'opt-3', value: 'English' },
        ],
      },
      required: false,
    },
  },
};

// ============================================================================
// TASKS MOCKS (standalone)
// ============================================================================

export const mockTasks = {
  list: {
    data: [
      {
        id: 'task-uuid-1',
        title: 'Send proposal to client',
        description: 'Draft and send the Q1 proposal',
        due_on: '2026-03-10',
        assignee: { type: 'user', id: 'user-uuid-1' },
        customer: { type: 'company', id: 'company-uuid-1' },
        status: 'to_do',
        completed_at: null,
        creator: { type: 'user', id: 'user-uuid-1' },
        created_at: '2026-02-25T09:00:00+01:00',
        updated_at: '2026-02-25T09:00:00+01:00',
      },
      {
        id: 'task-uuid-2',
        title: 'Review contract',
        description: null,
        due_on: '2026-03-05',
        assignee: { type: 'user', id: 'user-uuid-2' },
        customer: null,
        status: 'done',
        completed_at: '2026-03-04T16:00:00+01:00',
        creator: { type: 'user', id: 'user-uuid-1' },
        created_at: '2026-02-20T11:00:00+01:00',
        updated_at: '2026-03-04T16:00:00+01:00',
      },
    ],
    meta: { page: { size: 20, number: 1 }, matches: 2 },
  },
  info: {
    data: {
      id: 'task-uuid-1',
      title: 'Send proposal to client',
      description: 'Draft and send the Q1 proposal',
      due_on: '2026-03-10',
      assignee: { type: 'user', id: 'user-uuid-1' },
      customer: { type: 'company', id: 'company-uuid-1' },
      status: 'to_do',
      completed_at: null,
      creator: { type: 'user', id: 'user-uuid-1' },
      created_at: '2026-02-25T09:00:00+01:00',
      updated_at: '2026-02-25T09:00:00+01:00',
    },
  },
  create: {
    type: 'task',
    id: 'new-task-uuid',
  },
};

// ============================================================================
// MEETINGS MOCKS
// ============================================================================

// Response shape per @teamleader/focus-api-specification 1.251.0 (meetings.list example).
export const mockMeetings = {
  list: {
    data: [
      {
        id: 'f29abf48-337d-44b4-aad4-585f5277a456',
        title: 'Kick-off',
        description: 'Project kick-off at the client',
        created_at: '2026-11-20T10:33:45+00:00',
        created_by: { type: 'user', id: 'b5094b3f-bb7a-4391-b01b-e709773f3509' },
        scheduled_at: '2026-12-04T09:00:00+00:00',
        duration: { unit: 'min', value: 60 },
        estimated_time: { total: { unit: 'min', value: 60 } },
        customer: { type: 'company', id: '22222222-2222-2222-2222-222222222222' },
        project: { type: 'project', id: 'bbbb772b-e7ad-46c5-935c-b0f6ef61d6bc' },
        milestone: null,
        attendees: [{ type: 'user', id: 'b5094b3f-bb7a-4391-b01b-e709773f3509' }],
        status: 'open',
        recurrence: null,
      },
    ],
    meta: { page: { size: 20, number: 1 }, matches: 1 },
  },
  info: {
    data: {
      id: 'f29abf48-337d-44b4-aad4-585f5277a456',
      title: 'Kick-off',
      description: 'Project kick-off at the client',
      created_at: '2026-11-20T10:33:45+00:00',
      scheduled_at: '2026-12-04T09:00:00+00:00',
      duration: { unit: 'min', value: 60 },
      tracked_time: { total: { unit: 'min', value: 45 } },
      customer: { type: 'company', id: '22222222-2222-2222-2222-222222222222' },
      project: null,
      milestone: null,
      attendees: [{ type: 'user', id: 'b5094b3f-bb7a-4391-b01b-e709773f3509' }],
      status: 'open',
    },
  },
  schedule: { type: 'meeting', id: '00ed6266-a5bd-4aac-a292-2582017b6400' },
  createReport: { type: 'meetingReport', id: 'f4baa515-c813-4ca2-bfc2-a646d985e58d' },
};
