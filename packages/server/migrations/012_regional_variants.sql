ALTER TABLE online_rooms DROP CONSTRAINT online_rooms_variant_check;
ALTER TABLE online_rooms ADD CONSTRAINT online_rooms_variant_check
  CHECK (variant IN ('riichi','hong-kong','mcr','taiwanese','british','panama','filipino'));
ALTER TABLE games DROP CONSTRAINT games_variant_check;
ALTER TABLE games ADD CONSTRAINT games_variant_check
  CHECK (variant IN ('riichi','hong-kong','mcr','taiwanese','british','panama','filipino'));
