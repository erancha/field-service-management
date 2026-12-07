/**
 * The data of one recorded run, replayed by the demo's stand-in server, and the check that
 * refuses a malformed fixture or one that holds a real email address.
 *
 * Building blocks: the fixture types, a small shape language (`Shape`) describing each, and
 * `assertFixture`, which walks a value against the shape and names the first bad path.
 */
import type {
  Appointment,
  CurrentUser,
  KbDocument,
  KbStatus,
  PhotoRef,
  PooledSlot,
  TriageTurnResult,
  UpcomingAppointment,
} from '../api/types.ts'

export type RoleKey = 'backoffice' | 'technician' | 'customer'

export interface Turn {
  customer_text: string
  reply: string
  done: TriageTurnResult
}

export interface IngestStep {
  phase: 'extracting' | 'indexing'
  done: number
  total: number
}

export interface Fixture {
  /** ISO time the run was booked at; the demo's "now". */
  recorded_at: string
  /** Each person as they are after the run. */
  people: Record<RoleKey, CurrentUser>
  kb_status: KbStatus
  /** The last one is the one act 1 uploads. */
  documents: KbDocument[]
  upload: { phase_seconds: { extract: number; index: number }; progress: IngestStep[] }
  conversation_id: string
  /**
   * The photo the customer attaches to the first line, as the upload answered it; its image is
   * fixture-photo.jpg.
   */
  photo: PhotoRef
  /** The last turn's done carries service_call. */
  turns: Turn[]
  slots: PooledSlot[]
  appointment: Appointment
  /** The booked visit as the upcoming list shows it. */
  upcoming: UpcomingAppointment
  calendar_id: string
}

type Shape =
  | 'string'
  | 'number'
  | 'boolean'
  | { nullable: Shape }
  | { oneOf: string[] }
  | { list: Shape }
  | { object: Record<string, Shape>; optional?: string[] }
  | { record: Record<string, Shape> }

const nullable = (shape: Shape): Shape => ({ nullable: shape })
const list = (shape: Shape): Shape => ({ list: shape })
const object = (fields: Record<string, Shape>, optional: string[] = []): Shape => ({
  object: fields,
  optional,
})

const PHOTO_REF = object({ id: 'string', filename: 'string', size_bytes: 'number' })
const SOURCE_REF = object({ id: 'string', filename: 'string', page: nullable('number') })
const USER = object({
  user_id: 'string',
  email: 'string',
  role: 'string',
  role_status: 'string',
  name: 'string',
  display_name: nullable('string'),
  address: nullable('string'),
  phone: nullable('string'),
  assist_disclaimer_accepted_at: nullable('string'),
})
const TURN_RESULT = object({
  status: { oneOf: ['ACTIVE', 'SOLVED', 'ESCALATED', 'ABANDONED'] },
  question: nullable(object({ start: 'number', end: 'number' })),
  service_call: nullable(object({ id: 'string', description: 'string' })),
  sources: list(SOURCE_REF),
})
const SUMMARY_BLOCK = object({
  heading: 'string',
  bullets: list('string'),
  fields: list(list('string')),
})

const FIXTURE_SHAPE = object({
  recorded_at: 'string',
  people: { record: { backoffice: USER, technician: USER, customer: USER } },
  kb_status: object({
    enabled: 'boolean',
    embedding_model: nullable('string'),
    needs_reindex: 'boolean',
  }),
  documents: list(
    object({
      id: 'string',
      filename: 'string',
      size_bytes: 'number',
      uploaded_at: 'string',
      chunk_count: 'number',
    }),
  ),
  upload: object({
    phase_seconds: object({ extract: 'number', index: 'number' }),
    progress: list(
      object({ phase: { oneOf: ['extracting', 'indexing'] }, done: 'number', total: 'number' }),
    ),
  }),
  conversation_id: 'string',
  photo: PHOTO_REF,
  turns: list(object({ customer_text: 'string', reply: 'string', done: TURN_RESULT })),
  slots: list(
    object({
      start: 'string',
      end: 'string',
      technician_id: 'string',
      technician_name: 'string',
    }),
  ),
  appointment: object(
    {
      id: 'string',
      service_call_id: 'string',
      technician_id: 'string',
      customer_id: 'string',
      start: 'string',
      end: 'string',
      status: 'string',
      details: 'string',
    },
    ['details'],
  ),
  upcoming: object({
    id: 'string',
    service_call_id: 'string',
    technician_id: 'string',
    customer_id: 'string',
    start: 'string',
    end: 'string',
    status: 'string',
    details: nullable('string'),
    problem: 'string',
    headline: 'string',
    summary: nullable(list(SUMMARY_BLOCK)),
    technician_name: 'string',
    customer_name: 'string',
    address: nullable('string'),
    created_at: 'string',
    photos: list(PHOTO_REF),
  }),
  calendar_id: 'string',
})

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g
const DEMO_DOMAIN = '@demo.example'

function describe(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function check(value: unknown, shape: Shape, path: string): void {
  if (typeof shape === 'string') {
    if (typeof value !== shape) throw new Error(`${path}: expected ${shape}, got ${describe(value)}`)
    return
  }
  if ('nullable' in shape) {
    if (value !== null) check(value, shape.nullable, path)
    return
  }
  if ('oneOf' in shape) {
    if (typeof value !== 'string' || !shape.oneOf.includes(value)) {
      throw new Error(`${path}: expected one of ${shape.oneOf.join(', ')}, got ${JSON.stringify(value)}`)
    }
    return
  }
  if ('list' in shape) {
    if (!Array.isArray(value)) throw new Error(`${path}: expected array, got ${describe(value)}`)
    value.forEach((item, i) => check(item, shape.list, `${path}[${i}]`))
    return
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${path}: expected object, got ${describe(value)}`)
  }
  const fields = 'object' in shape ? shape.object : shape.record
  const optional = 'object' in shape ? (shape.optional ?? []) : []
  const entries = value as Record<string, unknown>
  for (const [key, fieldShape] of Object.entries(fields)) {
    if (!(key in entries)) {
      if (optional.includes(key)) continue
      throw new Error(`${path}.${key}: missing`)
    }
    check(entries[key], fieldShape, `${path}.${key}`)
  }
}

function assertOnlyDemoAddresses(value: unknown, path: string): void {
  if (typeof value === 'string') {
    for (const address of value.match(EMAIL) ?? []) {
      if (!address.endsWith(DEMO_DOMAIN)) {
        throw new Error(`${path}: email address ${address} is not a ${DEMO_DOMAIN} address`)
      }
    }
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      assertOnlyDemoAddresses(child, Array.isArray(value) ? `${path}[${key}]` : `${path}.${key}`)
    }
  }
}

export function assertFixture(value: unknown): Fixture {
  check(value, FIXTURE_SHAPE, 'fixture')
  assertOnlyDemoAddresses(value, 'fixture')
  return value as Fixture
}
