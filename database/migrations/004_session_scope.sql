ALTER TABLE sessions ADD scope VARCHAR(6) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'full' CHECK (scope IN ('full', 'enroll'));
ALTER TABLE sessions ALTER COLUMN scope DROP DEFAULT;
