-- Payment providers are removed from offers and coupons. Old rows keep their
-- stored provider and discount reference, but new writers no longer supply
-- them. Provider price links are no longer written or read at all.

ALTER TABLE sellable_item
  DROP CONSTRAINT IF EXISTS sellable_item_provider_check;
ALTER TABLE sellable_item ALTER COLUMN provider DROP NOT NULL;

ALTER TABLE coupon
  DROP CONSTRAINT IF EXISTS coupon_provider_discount_ref_check;
ALTER TABLE coupon ALTER COLUMN provider_discount_ref DROP NOT NULL;

DROP TABLE IF EXISTS provider_price_link;
