CREATE TABLE site_presentation (
  area text PRIMARY KEY CHECK(area IN ('homepage','dashboard','branding')),
  revision integer NOT NULL DEFAULT 0,
  settings jsonb NOT NULL DEFAULT '{}'
);
INSERT INTO site_presentation(area) VALUES ('homepage'),('dashboard'),('branding');
CREATE TABLE site_images (
  slot text PRIMARY KEY CHECK(slot IN ('logo','favicon','hero')),
  image bytea NOT NULL CHECK(octet_length(image) BETWEEN 32 AND 524288)
);
