-- OneDock Booking: tenant-scoped appointment scheduling.
CREATE TABLE IF NOT EXISTS booking_settings (
  owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{3,40}$'),
  business_name text NOT NULL CHECK (length(trim(business_name)) BETWEEN 2 AND 80),
  timezone text NOT NULL DEFAULT 'UTC',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS booking_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 80),
  category text NOT NULL DEFAULT 'General',
  description text NOT NULL DEFAULT '',
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
  price_cents integer NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id,id)
);
CREATE INDEX IF NOT EXISTS booking_services_owner_active ON booking_services(owner_id,active,name);
CREATE TABLE IF NOT EXISTS booking_staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 80),
  email text,
  role text NOT NULL DEFAULT 'Staff',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id,id)
);
CREATE INDEX IF NOT EXISTS booking_staff_owner_active ON booking_staff(owner_id,active,name);
CREATE TABLE IF NOT EXISTS booking_hours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL,
  weekday integer NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_minute integer NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
  end_minute integer NOT NULL CHECK (end_minute BETWEEN 1 AND 1440 AND end_minute > start_minute),
  FOREIGN KEY(owner_id,staff_id) REFERENCES booking_staff(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS booking_hours_staff_day ON booking_hours(owner_id,staff_id,weekday,start_minute);
CREATE TABLE IF NOT EXISTS booking_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id,email),
  UNIQUE(owner_id,id)
);
CREATE INDEX IF NOT EXISTS booking_customers_owner_recent ON booking_customers(owner_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS booking_appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  service_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  customer_id uuid,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  customer_phone text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled','completed','no_show')),
  cancel_token text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  FOREIGN KEY(owner_id,service_id) REFERENCES booking_services(owner_id,id),
  FOREIGN KEY(owner_id,staff_id) REFERENCES booking_staff(owner_id,id),
  FOREIGN KEY(owner_id,customer_id) REFERENCES booking_customers(owner_id,id)
);
CREATE INDEX IF NOT EXISTS booking_appointments_owner_start ON booking_appointments(owner_id,starts_at);
CREATE INDEX IF NOT EXISTS booking_appointments_staff_start ON booking_appointments(owner_id,staff_id,starts_at) WHERE status='confirmed';
CREATE INDEX IF NOT EXISTS booking_appointments_customer ON booking_appointments(owner_id,customer_email,starts_at DESC);
