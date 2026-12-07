# main.py - the backend of the photo album app (a FastAPI web server).
# It stores albums and photos in a small SQLite database (see database.py), saves the
# uploaded image files in an "uploads" folder, and exposes a JSON API that the React
# front end (App.jsx) talks to.

from pathlib import Path
from typing import Optional
from uuid import uuid4
import sqlite3

from database import initialize_database, get_connection
from fastapi import FastAPI, UploadFile, File, HTTPException, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel


# Create the web application object.
app = FastAPI()
# Make sure the database file and its tables exist before any request arrives.
initialize_database()

# CORS: browsers refuse to let a page on one address (the Vite dev server on port 5173)
# call an API on another address (this server on port 8000) unless the server says it is
# allowed. These are the front-end addresses we trust.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Folder where uploaded image files are kept (created automatically if missing).
UPLOAD_DIR = Path("uploads")
UPLOAD_DIR.mkdir(exist_ok=True)

# Serve the files in the uploads folder at /uploads/<filename>, so the front end can use
# them directly as <img> sources.
app.mount(
    "/uploads",
    StaticFiles(directory=UPLOAD_DIR),
    name="uploads",
)


# Shape of the JSON body expected when creating an album. FastAPI validates it for us:
# a title is required, the description is optional.
class AlbumCreate(BaseModel):
    title: str
    description: str = ""


# Quick check used by several routes: is there an album with this id?
def album_exists(album_id: int) -> bool:
    connection = get_connection()
    connection.row_factory = sqlite3.Row
    cursor = connection.cursor()
    cursor.execute("SELECT 1 FROM albums WHERE id = ?", (album_id,))
    exists = cursor.fetchone() is not None
    connection.close()
    return exists


# Turns a stored file name into the full web address of that image.
def photo_url(filename: str) -> str:
    return f"http://127.0.0.1:8000/uploads/{filename}"


# GET / - simple health check to confirm the server is running.
@app.get("/")
def home():
    return {"message": "Backend is running!"}


# GET /albums - every album, newest first, with extra info for the shelf:
# photo_count, the front cover URL, and the optional back cover URL. The front cover
# falls back to the first photo when no dedicated front cover has been selected.
@app.get("/albums")
def get_albums():
    connection = get_connection()
    connection.row_factory = sqlite3.Row
    cursor = connection.cursor()

    cursor.execute(
        """
        SELECT
            albums.id,
            albums.title,
            albums.description,
            albums.created_at,
            albums.back_cover_filename,
            COUNT(photos.id) AS photo_count,
            COALESCE(
                albums.cover_filename,
                (
                    SELECT p.filename
                    FROM photos p
                    WHERE p.album_id = albums.id
                    ORDER BY p.id
                    LIMIT 1
                )
            ) AS cover_filename
        FROM albums
        LEFT JOIN photos ON photos.album_id = albums.id
        GROUP BY albums.id
        ORDER BY albums.created_at DESC, albums.id DESC
        """
    )

    albums = []
    for row in cursor.fetchall():
        # Convert the database row into a normal dict so we can add image URLs.
        album = dict(row)
        album["cover_url"] = (
            photo_url(album["cover_filename"])
            if album["cover_filename"]
            else None
        )
        album["back_cover_url"] = (
            photo_url(album["back_cover_filename"])
            if album["back_cover_filename"]
            else None
        )
        albums.append(album)

    connection.close()
    return albums


# POST /albums - create an album. Rejects empty titles.
# The reply has the same fields as the rows from GET /albums, so the front end can add
# it to the shelf without reloading.
@app.post("/albums")
def create_album(album: AlbumCreate):
    title = album.title.strip()

    if not title:
        raise HTTPException(status_code=400, detail="Album title is required")

    connection = get_connection()
    connection.row_factory = sqlite3.Row
    cursor = connection.cursor()
    cursor.execute(
        "INSERT INTO albums (title, description) VALUES (?, ?)",
        (title, album.description.strip()),
    )
    album_id = cursor.lastrowid
    connection.commit()

    cursor.execute("SELECT * FROM albums WHERE id = ?", (album_id,))
    created_album = dict(cursor.fetchone())
    connection.close()

    created_album["photo_count"] = 0
    created_album["cover_filename"] = None
    created_album["cover_url"] = None
    created_album["back_cover_filename"] = None
    created_album["back_cover_url"] = None
    return created_album


# GET /albums/{id}/photos - all photos of one album, in upload order (oldest first).
@app.get("/albums/{album_id}/photos")
def get_album_photos(album_id: int):
    if not album_exists(album_id):
        raise HTTPException(status_code=404, detail="Album not found")

    connection = get_connection()
    connection.row_factory = sqlite3.Row
    cursor = connection.cursor()
    cursor.execute(
        "SELECT * FROM photos WHERE album_id = ? ORDER BY id",
        (album_id,),
    )

    photos = []
    for row in cursor.fetchall():
        photo = dict(row)
        photo["url"] = photo_url(photo["filename"])
        photos.append(photo)

    connection.close()
    return photos


# Helper for the delete routes below. Path(filename).name strips any folder parts as an
# extra safety measure so only files inside uploads/ can ever be removed.
def delete_upload_file(filename: str) -> None:
    """Remove an uploaded image from disk. Missing files are ignored."""
    (UPLOAD_DIR / Path(filename).name).unlink(missing_ok=True)


# DELETE /albums/{id} - remove an album, its photo rows and the image files on disk.
# We read the file names first, delete the database rows, and only then delete the files.
@app.delete("/albums/{album_id}")
def delete_album(album_id: int):
    if not album_exists(album_id):
        raise HTTPException(status_code=404, detail="Album not found")

    connection = get_connection()
    cursor = connection.cursor()
    cursor.execute("SELECT filename FROM photos WHERE album_id = ?", (album_id,))
    filenames = [row[0] for row in cursor.fetchall()]
    photo_count = len(filenames)
    cursor.execute(
        "SELECT cover_filename, back_cover_filename FROM albums WHERE id = ?",
        (album_id,),
    )
    cover_filename, back_cover_filename = cursor.fetchone()
    if cover_filename:
        filenames.append(cover_filename)
    if back_cover_filename:
        filenames.append(back_cover_filename)

    cursor.execute("DELETE FROM photos WHERE album_id = ?", (album_id,))
    cursor.execute("DELETE FROM albums WHERE id = ?", (album_id,))
    connection.commit()
    connection.close()

    for filename in set(filenames):
        delete_upload_file(filename)

    return {"ok": True, "deleted_photos": photo_count}


# DELETE /albums/{id}/photos/{photo_id} - remove a single page. Matching on both ids
# means you cannot delete a photo through the wrong album. Pages after it simply move up.
@app.delete("/albums/{album_id}/photos/{photo_id}")
def delete_album_photo(album_id: int, photo_id: int):
    connection = get_connection()
    cursor = connection.cursor()
    cursor.execute(
        "SELECT filename FROM photos WHERE id = ? AND album_id = ?",
        (photo_id, album_id),
    )
    row = cursor.fetchone()

    if row is None:
        connection.close()
        raise HTTPException(status_code=404, detail="Photo not found")

    cursor.execute("DELETE FROM photos WHERE id = ?", (photo_id,))
    connection.commit()
    connection.close()

    delete_upload_file(row[0])
    return {"ok": True}


# Shared logic for storing an uploaded photo: validate that it is an image, save it
# under a random name so two uploads can never overwrite each other, then record
# it in the database.
async def save_photo(album_id: int, file: UploadFile, caption: str):
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(
            status_code=400,
            detail="Only image files are allowed",
        )

    file_extension = Path(file.filename or "").suffix
    new_filename = f"{uuid4()}{file_extension}"
    file_location = UPLOAD_DIR / new_filename
    file_contents = await file.read()

    with open(file_location, "wb") as image_file:
        image_file.write(file_contents)

    connection = get_connection()
    cursor = connection.cursor()
    cursor.execute(
        """
        INSERT INTO photos (album_id, filename, file_path, caption)
        VALUES (?, ?, ?, ?)
        """,
        (album_id, new_filename, str(file_location), caption),
    )
    connection.commit()
    photo_id = cursor.lastrowid
    connection.close()

    return {
        "id": photo_id,
        "filename": file.filename,
        "caption": caption,
        "url": photo_url(new_filename),
    }


# Shared logic for storing a front or back cover: validate that it is an image, save it
# under a random name, replace the previous image on that side, and return its URL.
async def save_cover(
    album_id: int,
    file: UploadFile,
    column_name: str = "cover_filename",
):
    if column_name not in {"cover_filename", "back_cover_filename"}:
        raise ValueError("Invalid album cover column")

    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(
            status_code=400,
            detail="Only image files are allowed",
        )

    file_extension = Path(file.filename or "").suffix
    new_filename = f"{uuid4()}{file_extension}"
    file_location = UPLOAD_DIR / new_filename
    file_contents = await file.read()

    with open(file_location, "wb") as image_file:
        image_file.write(file_contents)

    connection = get_connection()
    cursor = connection.cursor()
    cursor.execute(
        f"SELECT {column_name} FROM albums WHERE id = ?",
        (album_id,),
    )
    old_cover = cursor.fetchone()[0]

    cursor.execute(
        f"UPDATE albums SET {column_name} = ? WHERE id = ?",
        (new_filename, album_id),
    )
    connection.commit()
    connection.close()

    if old_cover:
        delete_upload_file(old_cover)

    url_key = "back_cover_url" if column_name == "back_cover_filename" else "cover_url"
    return {column_name: new_filename, url_key: photo_url(new_filename)}


# POST /albums/{id}/photos - upload an image (+ optional caption) into an album.
@app.post("/albums/{album_id}/photos")
async def upload_album_photo(
    album_id: int,
    file: UploadFile = File(...),
    caption: str = Form(""),
):
    if not album_exists(album_id):
        raise HTTPException(status_code=404, detail="Album not found")

    return await save_photo(album_id, file, caption)


# POST /albums/{id}/cover - upload or replace the album's dedicated cover image.
@app.post("/albums/{album_id}/cover")
async def upload_album_cover(
    album_id: int,
    file: UploadFile = File(...),
):
    if not album_exists(album_id):
        raise HTTPException(status_code=404, detail="Album not found")

    return await save_cover(album_id, file)


# POST /albums/{id}/back-cover - upload or replace the album's back cover image.
@app.post("/albums/{album_id}/back-cover")
async def upload_album_back_cover(
    album_id: int,
    file: UploadFile = File(...),
):
    if not album_exists(album_id):
        raise HTTPException(status_code=404, detail="Album not found")

    return await save_cover(album_id, file, "back_cover_filename")


# Kept for compatibility with the earlier version of the frontend.
@app.post("/photos")
async def upload_photo(
    file: UploadFile = File(...),
    caption: str = Form(""),
    album_id: Optional[int] = Form(None),
):
    if album_id is None:
        raise HTTPException(
            status_code=400,
            detail="Choose an album before uploading a photo",
        )

    if not album_exists(album_id):
        raise HTTPException(status_code=404, detail="Album not found")

    return await save_photo(album_id, file, caption)


# Kept for compatibility with the earlier version of the frontend.
@app.get("/photos")
def get_photos():
    connection = get_connection()
    connection.row_factory = sqlite3.Row
    cursor = connection.cursor()
    cursor.execute("SELECT * FROM photos ORDER BY id")
    photos = [dict(row) for row in cursor.fetchall()]
    connection.close()
    return photos
