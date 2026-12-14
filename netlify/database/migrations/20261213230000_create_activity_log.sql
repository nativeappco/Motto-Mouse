-- Who did what in Mouse, newest first on the Activity page. Rows are only ever added.
CREATE TABLE activity_log (
  id         bigserial PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  user_id    text,
  user_email text NOT NULL,
  user_name  text NOT NULL DEFAULT '',
  area       text NOT NULL,
  action     text NOT NULL,
  subject    text NOT NULL DEFAULT '',
  summary    text NOT NULL,
  details    jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX activity_log_at ON activity_log (at DESC, id DESC);
CREATE INDEX activity_log_user ON activity_log (user_email, at DESC);
CREATE INDEX activity_log_area ON activity_log (area, at DESC);
