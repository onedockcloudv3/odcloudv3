CREATE TABLE IF NOT EXISTS booking_settings (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{3,40}$'),
 business_name text NOT NULL CHECK (length(business_name) BETWEEN 2 AND 80),
 timezone text NOT NULL DEFAULT 'Europe/London',
 currency text NOT NULL DEFAULT 'GBP' CHECK (currency ~ '^[A-Z]{3}$'),
 public_enabled boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS booking_services (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name text NOT NULL CHECK (length(name) BETWEEN 2 AND 80),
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
 name text NOT NULL CHECK (length(name) BETWEEN 2 AND 80),
 email text NOT NULL DEFAULT '',
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner_id,id)
);
CREATE INDEX IF NOT EXISTS booking_staff_owner_active ON booking_staff(owner_id,active,name);
CREATE TABLE IF NOT EXISTS booking_hours (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 staff_id uuid NOT NULL,
 weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
 start_minute smallint NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
 end_minute smallint NOT NULL CHECK (end_minute BETWEEN 1 AND 1440 AND end_minute > start_minute),
 FOREIGN KEY(owner_id,staff_id) REFERENCES booking_staff(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS booking_hours_staff_day ON booking_hours(owner_id,staff_id,weekday,start_minute);
CREATE TABLE IF NOT EXISTS booking_appointments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 service_id uuid NOT NULL,
 staff_id uuid NOT NULL,
 starts_at timestamptz NOT NULL,
 ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
 customer_name text NOT NULL CHECK (length(customer_name) BETWEEN 1 AND 80),
 customer_email text NOT NULL,
 customer_phone text NOT NULL DEFAULT '',
 notes text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('pending','confirmed','cancelled','completed','no_show')),
 cancel_token text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(owner_id,service_id) REFERENCES booking_services(owner_id,id),
 FOREIGN KEY(owner_id,staff_id) REFERENCES booking_staff(owner_id,id)
);
CREATE INDEX IF NOT EXISTS booking_appointments_owner_date ON booking_appointments(owner_id,starts_at DESC);
CREATE INDEX IF NOT EXISTS booking_appointments_staff_date ON booking_appointments(owner_id,staff_id,starts_at) WHERE status IN ('pending','confirmed');
CREATE INDEX IF NOT EXISTS booking_appointments_customer ON booking_appointments(owner_id,lower(customer_email));
