CREATE TABLE doku_events (
  event_id TEXT PRIMARY KEY,
  invoice TEXT NOT NULL REFERENCES doku_orders(invoice),
  body_hash TEXT NOT NULL,
  provider_status TEXT NOT NULL,
  source TEXT NOT NULL,
  received_at INTEGER NOT NULL
);

CREATE TABLE doku_fulfillment_items (
  invoice TEXT NOT NULL REFERENCES doku_orders(invoice),
  product_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  project_id TEXT,
  studio_url TEXT,
  gift_url TEXT,
  last_error TEXT,
  email_status TEXT NOT NULL DEFAULT 'pending',
  email_attempts INTEGER NOT NULL DEFAULT 0,
  email_locked_until INTEGER NOT NULL DEFAULT 0,
  email_provider_id TEXT,
  email_sent_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (invoice, product_id)
);

CREATE TABLE doku_orders (
  invoice TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  fingerprint TEXT NOT NULL,
  request_id TEXT NOT NULL UNIQUE,
  request_body TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  items_json TEXT NOT NULL,
  shipping_json TEXT,
  inventory_deducted INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  payment_url TEXT,
  checkout_lock_until INTEGER NOT NULL DEFAULT 0,
  check_lock_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE doku_receipts (
  invoice TEXT PRIMARY KEY REFERENCES doku_orders(invoice),
  created_at INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'doku_payment_verified'
);

CREATE TABLE inventory (
                            id TEXT PRIMARY KEY,
                            product_id TEXT UNIQUE NOT NULL,
                            product_name TEXT NOT NULL,
                            stock INTEGER NOT NULL DEFAULT 0,
                            low_stock_threshold INTEGER NOT NULL DEFAULT 3,
                            is_active INTEGER NOT NULL DEFAULT 1,
                            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                        );

CREATE TABLE orders (
    id TEXT PRIMARY KEY,
    order_id TEXT UNIQUE NOT NULL,
    status TEXT NOT NULL,
    gross_amount INTEGER NOT NULL,
    customer_email TEXT,
    customer_name TEXT,
    product_id TEXT,
    magic_link TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
, customer_phone TEXT, shipping_details TEXT, tracking_number TEXT, courier TEXT, fulfillment_status TEXT, customization_status TEXT, reseller_id TEXT, txn_id TEXT);

CREATE INDEX doku_fulfillment_items_status_idx
  ON doku_fulfillment_items(status, locked_until);