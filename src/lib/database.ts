import { SavedItem, Settings } from './storage';

// Lazy imports for Node.js modules
let Database: any;
let path: any;
let fs: any;

const initNodeModules = async () => {
  if (typeof window === 'undefined' || (window as any).process?.type) {
    Database = (await import('better-sqlite3')).default;
    path = await import('path');
    fs = await import('fs');
  }
};

const getDbPath = async () => {
  await initNodeModules();
  return path.join(process.cwd(), '.photobridge', 'database.db');
};

export class PhotoBridgeDB {
  private db: any;

  constructor() {
    // Initialize will be called separately
  }

  async initialize() {
    await initNodeModules();
    const DB_PATH = await getDbPath();
    
    // Create directory if it doesn't exist
    const dbDir = path.dirname(DB_PATH);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }

    this.db = new Database(DB_PATH);
    this.initializeTables();
  }

  private initializeTables() {
    // Photos table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS photos (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        ext TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('image', 'raw', 'other')),
        width INTEGER,
        height INTEGER,
        rating INTEGER DEFAULT 0,
        date_taken INTEGER,
        location TEXT,
        gps_latitude REAL,
        gps_longitude REAL,
        file_path TEXT,
        file_size INTEGER,
        created_at INTEGER DEFAULT (unixepoch()),
        updated_at INTEGER DEFAULT (unixepoch())
      )
    `);

    // EXIF data table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS exif_data (
        photo_id TEXT PRIMARY KEY,
        make TEXT,
        model TEXT,
        iso INTEGER,
        aperture REAL,
        shutter_speed TEXT,
        focal_length REAL,
        raw_data TEXT,
        FOREIGN KEY (photo_id) REFERENCES photos (id) ON DELETE CASCADE
      )
    `);

    // Keywords table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS keywords (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        created_at INTEGER DEFAULT (unixepoch())
      )
    `);

    // Photo-Keywords junction table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS photo_keywords (
        photo_id TEXT,
        keyword_id INTEGER,
        PRIMARY KEY (photo_id, keyword_id),
        FOREIGN KEY (photo_id) REFERENCES photos (id) ON DELETE CASCADE,
        FOREIGN KEY (keyword_id) REFERENCES keywords (id) ON DELETE CASCADE
      )
    `);

    // People table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS people (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        created_at INTEGER DEFAULT (unixepoch())
      )
    `);

    // Photo-People junction table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS photo_people (
        photo_id TEXT,
        person_id INTEGER,
        PRIMARY KEY (photo_id, person_id),
        FOREIGN KEY (photo_id) REFERENCES photos (id) ON DELETE CASCADE,
        FOREIGN KEY (person_id) REFERENCES people (id) ON DELETE CASCADE
      )
    `);

    // Thumbnails cache table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS thumbnails (
        photo_id TEXT PRIMARY KEY,
        thumbnail_path TEXT NOT NULL,
        size TEXT NOT NULL,
        created_at INTEGER DEFAULT (unixepoch()),
        FOREIGN KEY (photo_id) REFERENCES photos (id) ON DELETE CASCADE
      )
    `);

    // Settings table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER DEFAULT (unixepoch())
      )
    `);

    // Create indexes for performance
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_photos_date_taken ON photos (date_taken);
      CREATE INDEX IF NOT EXISTS idx_photos_rating ON photos (rating);
      CREATE INDEX IF NOT EXISTS idx_photos_kind ON photos (kind);
      CREATE INDEX IF NOT EXISTS idx_photos_location ON photos (location);
      CREATE INDEX IF NOT EXISTS idx_keywords_name ON keywords (name);
      CREATE INDEX IF NOT EXISTS idx_people_name ON people (name);
    `);
  }

  // Photo operations
  async savePhoto(item: SavedItem): Promise<void> {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO photos (
        id, name, ext, kind, width, height, rating, date_taken, 
        location, gps_latitude, gps_longitude, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, unixepoch())
    `);

    stmt.run(
      item.id,
      item.name,
      item.ext,
      item.kind,
      item.width || null,
      item.height || null,
      item.rating || 0,
      item.dateTaken || null,
      item.location || null,
      item.gpsCoordinates?.latitude || null,
      item.gpsCoordinates?.longitude || null
    );

    // Save EXIF data
    if (item.exif) {
      const exifStmt = this.db.prepare(`
        INSERT OR REPLACE INTO exif_data (
          photo_id, make, model, raw_data
        ) VALUES (?, ?, ?, ?)
      `);
      
      exifStmt.run(
        item.id,
        item.exif.Make || null,
        item.exif.Model || null,
        JSON.stringify(item.exif)
      );
    }

    // Save keywords
    if (item.keywords && item.keywords.length > 0) {
      await this.savePhotoKeywords(item.id, item.keywords);
    }

    // Save people
    if (item.people && item.people.length > 0) {
      await this.savePhotoPeople(item.id, item.people);
    }
  }

  async getPhotos(): Promise<SavedItem[]> {
    const photos = this.db.prepare(`
      SELECT * FROM photos ORDER BY date_taken DESC, created_at DESC
    `).all() as any[];

    const result: SavedItem[] = [];

    for (const photo of photos) {
      const exif = this.db.prepare(`
        SELECT raw_data FROM exif_data WHERE photo_id = ?
      `).get(photo.id) as any;

      const keywords = this.db.prepare(`
        SELECT k.name FROM keywords k
        JOIN photo_keywords pk ON k.id = pk.keyword_id
        WHERE pk.photo_id = ?
      `).all(photo.id).map((row: any) => row.name);

      const people = this.db.prepare(`
        SELECT p.name FROM people p
        JOIN photo_people pp ON p.id = pp.person_id
        WHERE pp.photo_id = ?
      `).all(photo.id).map((row: any) => row.name);

      result.push({
        id: photo.id,
        name: photo.name,
        ext: photo.ext,
        kind: photo.kind,
        width: photo.width,
        height: photo.height,
        rating: photo.rating,
        dateTaken: photo.date_taken,
        location: photo.location,
        gpsCoordinates: photo.gps_latitude && photo.gps_longitude ? {
          latitude: photo.gps_latitude,
          longitude: photo.gps_longitude
        } : undefined,
        exif: exif ? JSON.parse(exif.raw_data) : undefined,
        keywords: keywords.length > 0 ? keywords : undefined,
        people: people.length > 0 ? people : undefined
      });
    }

    return result;
  }

  private async savePhotoKeywords(photoId: string, keywords: string[]): Promise<void> {
    // First, ensure all keywords exist
    const keywordStmt = this.db.prepare(`
      INSERT OR IGNORE INTO keywords (name) VALUES (?)
    `);

    for (const keyword of keywords) {
      keywordStmt.run(keyword);
    }

    // Clear existing associations
    this.db.prepare(`DELETE FROM photo_keywords WHERE photo_id = ?`).run(photoId);

    // Add new associations
    const linkStmt = this.db.prepare(`
      INSERT INTO photo_keywords (photo_id, keyword_id)
      SELECT ?, id FROM keywords WHERE name = ?
    `);

    for (const keyword of keywords) {
      linkStmt.run(photoId, keyword);
    }
  }

  private async savePhotoPeople(photoId: string, people: string[]): Promise<void> {
    // First, ensure all people exist
    const personStmt = this.db.prepare(`
      INSERT OR IGNORE INTO people (name) VALUES (?)
    `);

    for (const person of people) {
      personStmt.run(person);
    }

    // Clear existing associations
    this.db.prepare(`DELETE FROM photo_people WHERE photo_id = ?`).run(photoId);

    // Add new associations
    const linkStmt = this.db.prepare(`
      INSERT INTO photo_people (photo_id, person_id)
      SELECT ?, id FROM people WHERE name = ?
    `);

    for (const person of people) {
      linkStmt.run(photoId, person);
    }
  }

  // Settings operations
  async saveSetting(key: string, value: any): Promise<void> {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO settings (key, value, updated_at)
      VALUES (?, ?, unixepoch())
    `);
    stmt.run(key, JSON.stringify(value));
  }

  async getSetting<T>(key: string): Promise<T | null> {
    const result = this.db.prepare(`
      SELECT value FROM settings WHERE key = ?
    `).get(key) as any;
    
    return result ? JSON.parse(result.value) : null;
  }

  // Search and filtering
  async searchPhotos(query: string): Promise<SavedItem[]> {
    const photos = this.db.prepare(`
      SELECT DISTINCT p.* FROM photos p
      LEFT JOIN photo_keywords pk ON p.id = pk.photo_id
      LEFT JOIN keywords k ON pk.keyword_id = k.id
      LEFT JOIN photo_people pp ON p.id = pp.photo_id
      LEFT JOIN people pe ON pp.person_id = pe.id
      WHERE p.name LIKE ? 
         OR p.location LIKE ?
         OR k.name LIKE ?
         OR pe.name LIKE ?
      ORDER BY p.date_taken DESC, p.created_at DESC
    `).all(`%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`) as any[];

    // Convert to SavedItem format (similar to getPhotos)
    return this.convertPhotosToSavedItems(photos);
  }

  private convertPhotosToSavedItems(photos: any[]): SavedItem[] {
    const result: SavedItem[] = [];

    for (const photo of photos) {
      const exif = this.db.prepare(`
        SELECT raw_data FROM exif_data WHERE photo_id = ?
      `).get(photo.id) as any;

      const keywords = this.db.prepare(`
        SELECT k.name FROM keywords k
        JOIN photo_keywords pk ON k.id = pk.keyword_id
        WHERE pk.photo_id = ?
      `).all(photo.id).map((row: any) => row.name);

      const people = this.db.prepare(`
        SELECT p.name FROM people p
        JOIN photo_people pp ON p.id = pp.person_id
        WHERE pp.photo_id = ?
      `).all(photo.id).map((row: any) => row.name);

      result.push({
        id: photo.id,
        name: photo.name,
        ext: photo.ext,
        kind: photo.kind,
        width: photo.width,
        height: photo.height,
        rating: photo.rating,
        dateTaken: photo.date_taken,
        location: photo.location,
        gpsCoordinates: photo.gps_latitude && photo.gps_longitude ? {
          latitude: photo.gps_latitude,
          longitude: photo.gps_longitude
        } : undefined,
        exif: exif ? JSON.parse(exif.raw_data) : undefined,
        keywords: keywords.length > 0 ? keywords : undefined,
        people: people.length > 0 ? people : undefined
      });
    }

    return result;
  }

  // Cleanup and maintenance
  async vacuum(): Promise<void> {
    this.db.exec('VACUUM');
  }

  close(): void {
    this.db.close();
  }
}

// Singleton instance
let dbInstance: PhotoBridgeDB | null = null;

export async function getDB(): Promise<PhotoBridgeDB> {
  if (!dbInstance) {
    dbInstance = new PhotoBridgeDB();
    await dbInstance.initialize();
  }
  return dbInstance;
}