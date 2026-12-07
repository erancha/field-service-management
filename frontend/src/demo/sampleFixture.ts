/** A small, coherent fixture the demo server's tests replay; the real run's data is separate. */
import type { Fixture } from './fixture.ts'

const FIRST_REPLY = 'Thanks. Have you tried switching the unit off for a minute? Did that help?'
const QUESTION = 'Did that help?'
const QUESTION_START = FIRST_REPLY.indexOf(QUESTION)

const SERVICE_CALL_ID = 'call-0001'
const TECHNICIAN_ID = 'user-technician'
const CUSTOMER_ID = 'user-customer'
const VISIT_START = '2026-12-07T09:00:00Z'
const VISIT_END = '2026-12-07T10:00:00Z'
const ADDRESS = '12 HaYarkon St, Tel Aviv'
const PROBLEM = 'The air conditioner blows warm air.'

const PHOTO = { id: 'photo-0001', filename: 'unit.jpg', size_bytes: 743 }

export const SAMPLE: Fixture = {
  recorded_at: '2026-12-07T08:30:00Z',
  people: {
    backoffice: {
      user_id: 'user-backoffice',
      email: 'backoffice@demo.example',
      role: 'ADMIN',
      role_status: 'APPROVED',
      name: 'Dana Backoffice',
      display_name: null,
      address: null,
      phone: null,
      assist_disclaimer_accepted_at: null,
    },
    technician: {
      user_id: TECHNICIAN_ID,
      email: 'technician@demo.example',
      role: 'TECHNICIAN',
      role_status: 'APPROVED',
      name: 'Tal Technician',
      display_name: null,
      address: null,
      phone: '050-555-0101',
      assist_disclaimer_accepted_at: null,
    },
    customer: {
      user_id: CUSTOMER_ID,
      email: 'customer@demo.example',
      role: 'CUSTOMER',
      role_status: 'APPROVED',
      name: 'Chen Customer',
      display_name: null,
      address: ADDRESS,
      phone: '050-555-0102',
      assist_disclaimer_accepted_at: '2026-12-07T08:20:00Z',
    },
  },
  kb_status: { enabled: true, embedding_model: 'demo-embedding', needs_reindex: false },
  documents: [
    {
      id: 'doc-0001',
      filename: 'ac-troubleshooting.pdf',
      size_bytes: 120000,
      uploaded_at: '2026-12-07T08:00:00Z',
      chunk_count: 24,
    },
    {
      id: 'doc-0002',
      filename: 'ac-service-manual.pdf',
      size_bytes: 480000,
      uploaded_at: '2026-12-07T08:10:00Z',
      chunk_count: 96,
    },
  ],
  upload: {
    phase_seconds: { extract: 2, index: 4 },
    progress: [
      { phase: 'extracting', done: 1, total: 4 },
      { phase: 'extracting', done: 4, total: 4 },
      { phase: 'indexing', done: 48, total: 96 },
      { phase: 'indexing', done: 96, total: 96 },
    ],
  },
  conversation_id: 'conv-0001',
  photo: PHOTO,
  turns: [
    {
      customer_text: 'My air conditioner blows warm air',
      reply: FIRST_REPLY,
      done: {
        status: 'ACTIVE',
        question: { start: QUESTION_START, end: QUESTION_START + QUESTION.length },
        service_call: null,
        sources: [],
      },
    },
    {
      customer_text: 'No',
      reply: 'I will book a technician for you.',
      done: {
        status: 'ESCALATED',
        question: null,
        service_call: { id: SERVICE_CALL_ID, description: PROBLEM },
        sources: [{ id: 'doc-0002', filename: 'ac-service-manual.pdf', page: 12 }],
      },
    },
  ],
  slots: [
    {
      start: VISIT_START,
      end: VISIT_END,
      technician_id: TECHNICIAN_ID,
      technician_name: 'Tal Technician',
    },
    {
      start: '2026-12-07T11:00:00Z',
      end: '2026-12-07T12:00:00Z',
      technician_id: TECHNICIAN_ID,
      technician_name: 'Tal Technician',
    },
  ],
  appointment: {
    id: 'appt-0001',
    service_call_id: SERVICE_CALL_ID,
    technician_id: TECHNICIAN_ID,
    customer_id: CUSTOMER_ID,
    start: VISIT_START,
    end: VISIT_END,
    status: 'SCHEDULED',
  },
  upcoming: {
    id: 'appt-0001',
    service_call_id: SERVICE_CALL_ID,
    technician_id: TECHNICIAN_ID,
    customer_id: CUSTOMER_ID,
    start: VISIT_START,
    end: VISIT_END,
    status: 'SCHEDULED',
    details: null,
    problem: PROBLEM,
    headline: 'Air conditioner blows warm air',
    summary: null,
    technician_name: 'Tal Technician',
    customer_name: 'Chen Customer',
    address: ADDRESS,
    created_at: '2026-12-07T08:35:00Z',
    photos: [PHOTO],
  },
  calendar_id: 'demo-calendar',
}
