-- Request times become statements (TimeRule in lib/contracts/request.ts) in the
-- requester's timezone, replacing windows, preferredWindows,
-- lessPreferredWindows and preferredWeeklyWindows (#559). A dated window becomes
-- a statement for its local date and clock range (a whole day names no clock);
-- a weekly preference becomes a weekday statement. windows are `only`,
-- preferred ones `prefer`, less preferred ones `avoid`. The same applies to
-- stored review patches and to the details a change baseline restores.

CREATE FUNCTION pg_temp.window_rules(windows jsonb, zone text, effect text) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_agg(
    jsonb_strip_nulls(jsonb_build_object(
      'effect', effect,
      'from', to_char(l.s, 'YYYY-MM-DD'),
      'to', to_char(l.s, 'YYYY-MM-DD'),
      'start', CASE WHEN l.s::time = '00:00' AND (l.e::time IN ('23:59', '00:00')) THEN NULL ELSE to_char(l.s, 'HH24:MI') END,
      'end', CASE WHEN l.e::time = '00:00' OR (l.s::time = '00:00' AND l.e::time = '23:59') THEN NULL ELSE to_char(l.e, 'HH24:MI') END
    )) ORDER BY l.s), '[]'::jsonb)
  FROM jsonb_array_elements(coalesce(windows, '[]'::jsonb)) w,
    LATERAL (SELECT (w->>'start')::timestamptz AT TIME ZONE zone AS s, (w->>'end')::timestamptz AT TIME ZONE zone AS e) l
$$;

CREATE FUNCTION pg_temp.weekly_rules(windows jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'effect', 'prefer', 'weekdays', jsonb_build_array(w->>'weekday'), 'start', w->>'start', 'end', w->>'end'
  )), '[]'::jsonb)
  FROM jsonb_array_elements(coalesce(windows, '[]'::jsonb)) w
$$;

-- An object with any of the old keys gets times from them and loses them;
-- `zone` is the timezone its times were stated in.
CREATE FUNCTION pg_temp.with_times(value jsonb, zone text) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN value ?| ARRAY['windows', 'preferredWindows', 'lessPreferredWindows', 'preferredWeeklyWindows'] THEN
    (value - 'windows' - 'preferredWindows' - 'lessPreferredWindows' - 'preferredWeeklyWindows')
      || jsonb_build_object('times',
        pg_temp.window_rules(value->'windows', zone, 'only')
        || pg_temp.window_rules(value->'preferredWindows', zone, 'prefer')
        || pg_temp.window_rules(value->'lessPreferredWindows', zone, 'avoid')
        || pg_temp.weekly_rules(value->'preferredWeeklyWindows'))
  ELSE value END
$$;

CREATE FUNCTION pg_temp.zone_of(details jsonb) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = details->>'timezone') THEN details->>'timezone' ELSE 'UTC' END
$$;

UPDATE app.requests
SET details = pg_temp.with_times(details, pg_temp.zone_of(details))
WHERE details ?| ARRAY['windows', 'preferredWindows', 'lessPreferredWindows', 'preferredWeeklyWindows'];

UPDATE app.requests SET details = details || '{"times": []}'::jsonb WHERE NOT details ? 'times';

UPDATE app.request_reviews v
SET patch = pg_temp.with_times(v.patch, pg_temp.zone_of(r.details))
FROM app.requests r
WHERE r.id = v.request_id AND v.patch IS NOT NULL
  AND v.patch ?| ARRAY['windows', 'preferredWindows', 'lessPreferredWindows', 'preferredWeeklyWindows'];

UPDATE app.command_outcomes c
SET result = jsonb_set(c.result, '{restore,details}', pg_temp.with_times(c.result->'restore'->'details', pg_temp.zone_of(c.result->'restore'->'details')))
WHERE c.operation IN ('request.change_agreement', 'booking.change')
  AND jsonb_typeof(c.result->'restore'->'details') = 'object'
  AND (c.result->'restore'->'details') ?| ARRAY['windows', 'preferredWindows', 'lessPreferredWindows', 'preferredWeeklyWindows'];
