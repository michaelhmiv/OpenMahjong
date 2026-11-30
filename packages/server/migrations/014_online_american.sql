ALTER TABLE online_rooms DROP CONSTRAINT online_rooms_variant_check;
ALTER TABLE online_rooms ADD CONSTRAINT online_rooms_variant_check
  CHECK (variant IN ('riichi','hong-kong','mcr','taiwanese','british','panama','filipino','american'));
ALTER TABLE online_rooms ADD CONSTRAINT online_american_custom_east
  CHECK (variant <> 'american' OR (origin = 'custom' AND length = 'east'));
