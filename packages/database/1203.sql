-- Admin-controlled vertical advertising rail shown in the left side area of every page.
CREATE TABLE site_ad_rail (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision integer NOT NULL DEFAULT 0,
  enabled boolean NOT NULL DEFAULT false,
  audience text NOT NULL DEFAULT 'all' CHECK (audience IN ('all','signed-out','signed-in')),
  width integer NOT NULL DEFAULT 200 CHECK (width IN (160,200,300)),
  link text NOT NULL DEFAULT '',
  alt text NOT NULL DEFAULT '',
  label text NOT NULL DEFAULT 'Advertisement',
  image bytea,
  image_type text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO site_ad_rail DEFAULT VALUES;
