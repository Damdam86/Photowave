// Schéma « avant migration » (v1) reproduit pour tester la reprise des données existantes.
export const PHOTO_DDL = `
  CREATE TABLE albums (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE,
    created_at INTEGER DEFAULT (unixepoch()), last_scan INTEGER DEFAULT 0, total INTEGER DEFAULT 0);
  CREATE TABLE afiles (
    id INTEGER PRIMARY KEY AUTOINCREMENT, album_id INTEGER NOT NULL, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE,
    size INTEGER DEFAULT 0, file_type TEXT, width INTEGER, height INTEGER, taken_date INTEGER, modified_at INTEGER,
    is_favorite INTEGER DEFAULT 0, rating INTEGER DEFAULT 0, comments TEXT, location TEXT, gps_lat REAL, gps_lon REAL,
    e_make TEXT, e_model TEXT, e_lens TEXT, face_tags TEXT,
    FOREIGN KEY (album_id) REFERENCES albums(id) ON DELETE CASCADE);
  CREATE TABLE valbums (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, created_at INTEGER DEFAULT (unixepoch()));
  CREATE TABLE valb_files (album_id INTEGER NOT NULL, file_id INTEGER NOT NULL, added_at INTEGER DEFAULT (unixepoch()),
    PRIMARY KEY (album_id, file_id),
    FOREIGN KEY (album_id) REFERENCES valbums(id) ON DELETE CASCADE, FOREIGN KEY (file_id) REFERENCES afiles(id) ON DELETE CASCADE);
  CREATE TABLE athumbs (file_id INTEGER PRIMARY KEY, thumb_data BLOB, updated_at INTEGER DEFAULT (unixepoch()),
    FOREIGN KEY (file_id) REFERENCES afiles(id) ON DELETE CASCADE);
  CREATE TABLE atags (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE);
  CREATE TABLE afile_tags (file_id INTEGER NOT NULL, tag_id INTEGER NOT NULL, PRIMARY KEY (file_id, tag_id),
    FOREIGN KEY (file_id) REFERENCES afiles(id) ON DELETE CASCADE, FOREIGN KEY (tag_id) REFERENCES atags(id) ON DELETE CASCADE);
`;

export const LEGACY_PEOPLE_DDL = `
  CREATE TABLE persons (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, created_at INTEGER DEFAULT (unixepoch()),
    gender TEXT, first_name TEXT, last_name TEXT, birth_date TEXT, death_date TEXT, notes TEXT);
  CREATE TABLE afile_persons (file_id INTEGER NOT NULL, person_id INTEGER NOT NULL, PRIMARY KEY (file_id, person_id),
    FOREIGN KEY (file_id) REFERENCES afiles(id) ON DELETE CASCADE, FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE);
  CREATE TABLE pg_life_events (id INTEGER PRIMARY KEY AUTOINCREMENT, person_id INTEGER NOT NULL, event_type TEXT NOT NULL,
    event_date TEXT, place_label TEXT, description TEXT, created_at INTEGER DEFAULT (unixepoch()),
    FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE);
  CREATE TABLE pg_media_links (id INTEGER PRIMARY KEY AUTOINCREMENT, file_id INTEGER NOT NULL, person_id INTEGER NOT NULL,
    link_type TEXT NOT NULL DEFAULT 'confirmed', confidence INTEGER DEFAULT 100, created_at INTEGER DEFAULT (unixepoch()),
    UNIQUE (file_id, person_id),
    FOREIGN KEY (file_id) REFERENCES afiles(id) ON DELETE CASCADE, FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE);
  CREATE TABLE pg_suggestions (id INTEGER PRIMARY KEY AUTOINCREMENT, file_id INTEGER NOT NULL, person_id INTEGER NOT NULL,
    reason TEXT, score INTEGER DEFAULT 50, status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER DEFAULT (unixepoch()),
    UNIQUE (file_id, person_id),
    FOREIGN KEY (file_id) REFERENCES afiles(id) ON DELETE CASCADE, FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE);
`;

/** Remplit une base v1 : 3 photos, 4 personnes, liens confirmés / suggérés / rejetés, un événement de vie. */
export const LEGACY_DATA = `
  INSERT INTO albums (id, name, path) VALUES (1, 'Album', '/photos');
  INSERT INTO afiles (id, album_id, name, path, face_tags) VALUES
    (1, 1, 'a.jpg', '/photos/a.jpg', '[{"person":"Jeanne Martin","x":1}]'),
    (2, 1, 'b.jpg', '/photos/b.jpg', NULL),
    (3, 1, 'c.jpg', '/photos/c.jpg', NULL);
  INSERT INTO persons (id, name, gender, first_name, last_name, birth_date) VALUES
    (1, 'Jeanne Martin', 'F', 'Jeanne', 'Martin', '1920-05-01'),
    (2, 'Paul Durand', NULL, 'Paul', 'Durand', NULL),
    (3, 'Papa', NULL, NULL, NULL, NULL),
    (4, 'Léa', 'F', NULL, NULL, NULL);
  INSERT INTO afile_persons (file_id, person_id) VALUES (1, 1), (1, 3);
  INSERT INTO pg_media_links (file_id, person_id, link_type, confidence) VALUES (2, 2, 'confirmed', 100), (3, 1, 'suggested', 60);
  INSERT INTO pg_suggestions (file_id, person_id, reason, score, status) VALUES
    (2, 1, 'ressemblance', 80, 'pending'),
    (3, 4, 'contexte', 40, 'rejected'),
    (3, 3, 'date', 70, 'accepted');
  INSERT INTO pg_life_events (person_id, event_type, event_date, place_label, description) VALUES
    (1, 'marriage', 'vers 1945', 'Lyon', 'Mariage civil');
`;
