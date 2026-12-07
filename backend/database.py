# database.py - everything that touches the SQLite database file lives here.
# main.py imports get_connection() to run queries and initialize_database() on startup.
import sqlite3
from pathlib import Path


# The database is a single file called album.db stored next to this script, so it
# works no matter which folder the server is started from.
DB_PATH = Path(__file__).parent / "album.db"


# Opens a new connection to the database. Callers are responsible for closing it.
# SQLite ignores foreign keys unless asked, so we switch enforcement on for every
# connection; that is what makes ON DELETE CASCADE work.
def get_connection():
    connection = sqlite3.connect(DB_PATH)
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


# Creates the tables on first run (CREATE TABLE IF NOT EXISTS is safe to repeat), and
# tidies up photos left over from the first version of the app.
def initialize_database():
    connection = get_connection()
    cursor = connection.cursor()

    # albums table: one row per album (a title, an optional description, optional
    # front/back cover images, and the time it was made).
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS albums (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            description TEXT DEFAULT '',
            cover_filename TEXT,
            back_cover_filename TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """
    )

    # Migration for existing databases: add the dedicated cover-image column without
    # disturbing albums that were created before cover images were supported.
    cursor.execute("PRAGMA table_info(albums)")
    album_columns = {row[1] for row in cursor.fetchall()}
    if "cover_filename" not in album_columns:
        cursor.execute("ALTER TABLE albums ADD COLUMN cover_filename TEXT")
    if "back_cover_filename" not in album_columns:
        cursor.execute(
            "ALTER TABLE albums ADD COLUMN back_cover_filename TEXT"
        )

    # photos table: one row per page. album_id links a photo to its album, and deleting an
    # album automatically deletes its photos (ON DELETE CASCADE). filename is the name of the
    # saved image inside uploads/. exif_timestamp, latitude and longitude are reserved for
    # photo metadata and are not filled in by the current code.
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS photos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            album_id INTEGER,
            filename TEXT NOT NULL,
            file_path TEXT NOT NULL,
            caption TEXT DEFAULT '',
            uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            exif_timestamp TEXT,
            latitude REAL,
            longitude REAL,
            FOREIGN KEY (album_id) REFERENCES albums(id) ON DELETE CASCADE
        )
        """
    )

    # Migration for old data: the first version had no albums, so photos had no album_id.
    # If there are such photos and no albums yet, we create a "My Memories" album and move
    # them in so they stay visible on the shelf.
    cursor.execute("SELECT COUNT(*) FROM albums")
    album_count = cursor.fetchone()[0]
    cursor.execute("SELECT COUNT(*) FROM photos WHERE album_id IS NULL")
    unassigned_photo_count = cursor.fetchone()[0]

    # Only migrate when there are orphaned photos and no albums exist.
    if album_count == 0 and unassigned_photo_count > 0:
        cursor.execute(
            "INSERT INTO albums (title, description) VALUES (?, ?)",
            ("My Memories", "Photos from your first collection"),
        )
        default_album_id = cursor.lastrowid
        cursor.execute(
            "UPDATE photos SET album_id = ? WHERE album_id IS NULL",
            (default_album_id,),
        )

    # Save the changes and release the connection.
    connection.commit()
    connection.close()
