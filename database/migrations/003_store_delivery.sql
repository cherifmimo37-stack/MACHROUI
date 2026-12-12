-- MACHROUI migration 003: seller-configurable delivery and pickup.
-- Safe and repeatable; existing orders retain their delivery method.
ALTER TABLE stores
  ADD COLUMN IF NOT EXISTS delivery_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS delivery_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS pickup_enabled BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_delivery_method_check;
ALTER TABLE orders
  ADD CONSTRAINT orders_delivery_method_check
  CHECK (delivery_method IN ('direct','company','pickup'));
