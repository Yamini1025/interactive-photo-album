# Interactive Photo Album

A small full-stack web app for making photo albums that you can flip through like a
real book. You can create albums, upload photos with captions, open an album (the cover
swings open), turn pages forwards and backwards, and delete pages or whole albums.

- **Front end:** React (single file `App.jsx` + `App.css`), served by the Vite dev server
- **Back end:** Python + FastAPI, with a SQLite database and an `uploads/` folder for images

## What you need installed

| Tool |  Used for |
|------|---------|----------|
| Python | running the back end |
| pip | installing the Python packages |
| Node.js + npm | running the front end |
| A web browser | using the app |


`sqlite3` is part of Python's standard library, so nothing extra is needed for the database.

**Front end packages** are installed by `npm install` from `package.json` (React and
Vite). The app does not need any extra npm libraries beyond a normal Vite + React project.

## How to run it

You need **two terminals**: one for the back end and one for the front end. Start the
back end first.

### 1. Back end (port 8000)

```bash
cd backend

python -m venv venv
source venv/bin/activate          

pip install -r requirements.txt

uvicorn main:app --reload
```

### 2. Front end (port 5173)

```bash
cd frontend
npm install
npm run dev
```

Then open <http://localhost:5173> in your browser.

## Using the app

1. Click **+ Create new album**, enter a title (a description is optional) and create it.
2. Click **+ Add photos**, choose an image, optionally type a caption, and add it.
   Each photo becomes one page of the album.
3. Click **Open album →** to open the cover, then use the **← / →** buttons or your
   keyboard's left and right arrow keys to turn the pages. **Esc** returns to the shelf.
4. To remove a page (for example to change the picture or caption), click
   **✕ Delete page** in the corner of that page, then add a corrected photo.
5. To remove an album, use **Delete album** inside the album, or the **✕** that appears
   when you hover over an album card on the shelf.

Deleting is permanent and asks for confirmation first.
