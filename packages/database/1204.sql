-- Allow administrators to target the advertising rail to selected OneDock pages.
ALTER TABLE site_ad_rail
  ADD COLUMN pages text[] NOT NULL DEFAULT ARRAY['all']::text[];
ALTER TABLE site_ad_rail
  ADD CONSTRAINT site_ad_rail_pages_valid
  CHECK (cardinality(pages)>0 AND pages <@ ARRAY['all','home','drive','music','photos','videos','radio','office','life','family','business','vault','transfer']::text[] AND (NOT ('all'=ANY(pages)) OR cardinality(pages)=1));
