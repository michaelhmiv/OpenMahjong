ALTER TABLE online_rooms DROP CONSTRAINT online_rooms_pace_check;
ALTER TABLE online_rooms ADD CONSTRAINT online_rooms_pace_check
  CHECK (pace IN ('live', 'relaxed', 'correspondence'));

ALTER TABLE online_rooms ADD COLUMN media_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE online_rooms ADD COLUMN media_epoch integer NOT NULL DEFAULT 0;
ALTER TABLE online_rooms ADD CONSTRAINT online_media_requires_custom_live CHECK (
  NOT media_enabled OR (origin = 'custom' AND pace IN ('live', 'relaxed'))
);

CREATE TABLE online_media_cleanup (
  id bigserial PRIMARY KEY,
  room_name text NOT NULL,
  participant text,
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  attempts integer NOT NULL DEFAULT 0
);

CREATE FUNCTION enqueue_online_media_room_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.media_enabled AND (NOT NEW.media_enabled OR NEW.state IN ('closed', 'finished')
      AND OLD.state NOT IN ('closed', 'finished')) THEN
    INSERT INTO online_media_cleanup(room_name)
    VALUES ('om-room-' || OLD.id || '-' || OLD.media_epoch);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER online_media_room_cleanup
  AFTER UPDATE OF state, media_enabled ON online_rooms
  FOR EACH ROW EXECUTE FUNCTION enqueue_online_media_room_cleanup();

CREATE FUNCTION enqueue_online_media_seat_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.player IS NULL OR (TG_OP = 'UPDATE'
      AND NEW.player IS NOT DISTINCT FROM OLD.player AND (OLD.covered OR NOT NEW.covered)) THEN
    RETURN NULL;
  END IF;
  INSERT INTO online_media_cleanup(room_name, participant)
  SELECT 'om-room-' || id || '-' || media_epoch, OLD.player::text
    FROM online_rooms WHERE id = OLD.room AND media_enabled
      AND state IN ('waiting', 'playing');
  RETURN NULL;
END;
$$;
CREATE TRIGGER online_media_seat_cleanup
  AFTER DELETE OR UPDATE OF player, covered ON online_seats
  FOR EACH ROW EXECUTE FUNCTION enqueue_online_media_seat_cleanup();
