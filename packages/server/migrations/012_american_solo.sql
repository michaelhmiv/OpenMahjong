ALTER TABLE games DROP CONSTRAINT games_variant_check;
ALTER TABLE games ADD CONSTRAINT games_variant_check
  CHECK (variant IN ('riichi','hong-kong','mcr','taiwanese','american'));
