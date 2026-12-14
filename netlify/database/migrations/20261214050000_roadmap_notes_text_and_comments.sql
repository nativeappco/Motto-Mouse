-- Notes become one free-text field. Existing bullets are kept as "- " lines, in order.
ALTER TABLE roadmap_items ADD COLUMN notes_text text NOT NULL DEFAULT '';
UPDATE roadmap_items r
SET notes_text = coalesce((
  SELECT string_agg('- ' || n.value, E'\n' ORDER BY n.ord)
  FROM jsonb_array_elements_text(r.notes) WITH ORDINALITY AS n(value, ord)
  WHERE btrim(n.value) <> ''
), '');
ALTER TABLE roadmap_items DROP COLUMN notes;
ALTER TABLE roadmap_items RENAME COLUMN notes_text TO notes;

-- The discussion on each item. Anyone signed in can comment; deleting an item deletes its comments.
CREATE TABLE roadmap_comments (
  id         bigserial PRIMARY KEY,
  item_id    text NOT NULL REFERENCES roadmap_items (id) ON DELETE CASCADE,
  at         timestamptz NOT NULL DEFAULT now(),
  user_id    text,
  user_email text NOT NULL,
  user_name  text NOT NULL,
  body       text NOT NULL CHECK (btrim(body) <> '')
);

CREATE INDEX roadmap_comments_item_at ON roadmap_comments (item_id, at);
