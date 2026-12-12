-- MACHROUI migration 002: store branding fields.
-- Safe to run repeatedly. Existing store data is preserved.
ALTER TABLE stores
  ADD COLUMN IF NOT EXISTS theme_primary VARCHAR(7) NOT NULL DEFAULT '#58317d',
  ADD COLUMN IF NOT EXISTS theme_secondary VARCHAR(7) NOT NULL DEFAULT '#241437',
  ADD COLUMN IF NOT EXISTS theme_accent VARCHAR(7) NOT NULL DEFAULT '#d7b36a';
