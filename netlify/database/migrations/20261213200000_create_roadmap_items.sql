-- The Roadmap page's items. Areas, phases and statuses are checked by the server against
-- netlify/lib/roadmap-config.mjs rather than here, so they can change without a migration.
CREATE TABLE roadmap_items (
  id         text PRIMARY KEY,
  title      text NOT NULL CHECK (btrim(title) <> ''),
  area       text,
  phase      text NOT NULL,
  status     text NOT NULL DEFAULT 'todo',
  owner      text NOT NULL DEFAULT '',
  urgent     boolean NOT NULL DEFAULT false,
  notes      jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(notes) = 'array'),
  links      jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(links) = 'array'),
  source     text NOT NULL DEFAULT '',
  sort       integer NOT NULL DEFAULT 0,
  shipped_at date,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX roadmap_items_phase_sort ON roadmap_items (phase, sort);

-- shipped_at follows status: set (Melbourne date) when an item becomes done, cleared when it moves off done.
CREATE FUNCTION roadmap_items_shipped_at() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'done' THEN
    IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'done' THEN
      NEW.shipped_at := coalesce(NEW.shipped_at, (now() AT TIME ZONE 'Australia/Melbourne')::date);
    END IF;
  ELSE
    NEW.shipped_at := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER roadmap_items_shipped_at
  BEFORE INSERT OR UPDATE ON roadmap_items
  FOR EACH ROW EXECUTE FUNCTION roadmap_items_shipped_at();
