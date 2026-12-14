-- The board's columns became Triage (was Extra day, now first), This Month (was Before Christmas) and
-- Next Month (was January). Moves existing items to the new phase keys in netlify/lib/roadmap-config.mjs.
UPDATE roadmap_items
SET phase = CASE phase
  WHEN 'extra_day' THEN 'triage'
  WHEN 'before_christmas' THEN 'this_month'
  WHEN 'january' THEN 'next_month'
END
WHERE phase IN ('extra_day', 'before_christmas', 'january');
