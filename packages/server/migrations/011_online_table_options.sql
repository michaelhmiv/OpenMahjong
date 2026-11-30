ALTER TABLE online_rooms ADD COLUMN table_options jsonb;
ALTER TABLE online_rooms ADD CONSTRAINT online_rooms_custom_table_options CHECK (
  table_options IS NULL OR (
    origin = 'custom' AND jsonb_typeof(table_options) = 'object'
    AND table_options @> '{"version":1}'::jsonb
  )
);
