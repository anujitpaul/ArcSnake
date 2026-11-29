/** Small JSON-file store for webhook endpoints, watched invoices and deliveries. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface Endpoint {
  merchant: string
  url: string
  /** HMAC signing secret. Shown to the merchant once, never returned again. */
  secret: string
  createdAt: number
}

export interface WatchedInvoice {
  id: string
  merchant: string
  amountDue: string
  createdBlock: string
  price: string
  memo: string
  expiresAt: number | null
  status: 'open' | 'paid' | 'cancelled'
  paidTx?: string
  payer?: string
}

export type DeliveryStatus = 'pending' | 'delivered' | 'failed'

export interface Delivery {
  id: string
  merchant: string
  type: 'invoice.paid' | 'webhook.test'
  /** Exact JSON body that is signed and sent. */
  body: string
  createdAt: number
  attempts: number
  status: DeliveryStatus
  nextAttemptAt: number
  lastStatus?: number
  lastError?: string
  deliveredAt?: number
}

export interface Data {
  endpoints: Record<string, Endpoint>
  invoices: Record<string, WatchedInvoice>
  deliveries: Delivery[]
}

const MAX_DELIVERIES = 300

export class Store {
  data: Data = { endpoints: {}, invoices: {}, deliveries: [] }
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(private file: string | null) {
    if (file && existsSync(file)) {
      try {
        this.data = { ...this.data, ...(JSON.parse(readFileSync(file, 'utf8')) as Partial<Data>) }
      } catch {
        console.error('webhook store: could not read existing data, starting empty')
      }
    }
  }

  /** Debounced atomic write. */
  save(): void {
    if (!this.file || this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      this.flush()
    }, 200)
  }

  flush(): void {
    if (!this.file) return
    this.data.deliveries = this.data.deliveries.slice(0, MAX_DELIVERIES)
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 })
    renameSync(tmp, this.file)
  }
}
