// App.jsx
// The whole front end of the photo album lives in this file. It has two screens:
//   1. the "shelf", where every album is shown as a card, and
//   2. the "reader", where one album is opened like a real book (cover first,
//      then two-page spreads that can be flipped forwards and backwards).
// All data comes from the FastAPI backend through fetch() calls.

import { useEffect, useState } from "react";
import "./App.css";

// Address of the FastAPI backend.
const API_URL = "http://127.0.0.1:8000";

// Builds the full image address for a photo row returned by the backend.
function photoUrl(photo) {
  return `${API_URL}/uploads/${photo.filename}`;
}

// Renders one cover as a page-sized surface. The front cover keeps the album's
// existing title treatment; the back cover remains image-only or blank.
function CoverPage({ cover, className = "" }) {
  if (!cover) return null;

  return (
    <div
      className={`cover-page ${cover.side} ${className}`}
      style={
        cover.url
          ? { backgroundImage: `url("${cover.url}")` }
          : undefined
      }
      aria-label={`${cover.side} cover`}
    >
      {cover.side === "front" && (
        <div className="cover-page-copy">
          <span>INTERACTIVE PHOTO ALBUM</span>
          <h2>{cover.title}</h2>
          <p>{cover.description || "A collection of photos."}</p>
          <small>{cover.photoCount} photos</small>
        </div>
      )}
    </div>
  );
}

// Draws one open two-page spread: a left page and a right page.
//   - leftPhoto / rightPhoto: photo objects, or null when that page is empty
//   - leftPageNumber / rightPageNumber: the numbers printed in the page corners
//   - onDeletePhoto: optional; when given, each filled page gets a "Delete page" button
function AlbumSpread({
  leftPhoto,
  rightPhoto,
  leftCover,
  rightCover,
  leftPageNumber,
  rightPageNumber,
  onDeletePhoto,
  hideBlankPages = false,
}) {
  return (
    <div className="spread-pages">
      {/* Left-hand page */}
      <div
        className={`spread-page left-spread-page ${
          hideBlankPages && !leftCover && !leftPhoto ? "blank-spread-page" : ""
        }`}
      >
        {leftCover ? (
          <CoverPage cover={leftCover} />
        ) : leftPhoto ? (
          <>
            {onDeletePhoto && (
              <button
                type="button"
                className="page-delete-button left"
                onClick={() => onDeletePhoto(leftPhoto, leftPageNumber)}
                title="Delete this page (e.g. to change the photo or caption)"
              >
                ✕ Delete page
              </button>
            )}
            <img src={photoUrl(leftPhoto)} alt={leftPhoto.caption || "Album page"} />
            {leftPhoto.caption && <p>{leftPhoto.caption}</p>}
            <span className="page-number">{leftPageNumber}</span>
          </>
        ) : (
          <div className={`blank-page ${hideBlankPages ? "blank-page-hidden" : ""}`}>
            Add a photo to this page.
          </div>
        )}
      </div>

      {/* Right-hand page */}
      <div
        className={`spread-page right-spread-page ${
          hideBlankPages && !rightCover && !rightPhoto ? "blank-spread-page" : ""
        }`}
      >
        {rightCover ? (
          <CoverPage cover={rightCover} />
        ) : rightPhoto ? (
          <>
            {onDeletePhoto && (
              <button
                type="button"
                className="page-delete-button right"
                onClick={() => onDeletePhoto(rightPhoto, rightPageNumber)}
                title="Delete this page (e.g. to change the photo or caption)"
              >
                ✕ Delete page
              </button>
            )}
            <img src={photoUrl(rightPhoto)} alt={rightPhoto.caption || "Album page"} />
            {rightPhoto.caption && <p>{rightPhoto.caption}</p>}
            {rightPageNumber && (
              <span className="page-number">{rightPageNumber}</span>
            )}
          </>
        ) : (
          <div className={`blank-page ${hideBlankPages ? "blank-page-hidden" : ""}`}>
            This page is available.
          </div>
        )}
      </div>
    </div>
  );
}

// One side of the page that is currently flipping.
// Renders nothing when that side has no photo.
function TurningFace({ photo, pageNumber, cover }) {
  if (cover) return <CoverPage cover={cover} className="turning-cover-face" />;
  if (!photo) return null;
  return (
    <>
      <img src={photoUrl(photo)} alt={photo.caption || "Album page"} />
      {photo.caption && <p>{photo.caption}</p>}
      {pageNumber && <span className="page-number">{pageNumber}</span>}
    </>
  );
}

// Root component: owns all state and decides which screen to show.
function App() {
  // screen: "shelf" or "reader".  albums: every album on the shelf.
  // selectedAlbum / albumPhotos: the album being read and its photos (ordered by id).
  // readerMode: "cover" (front cover), "pages" (open book), or "back-cover".
  // currentSpreadIndex: which two-page spread is showing (0 = pages 1-2).
  const [screen, setScreen] = useState("shelf");
  const [albums, setAlbums] = useState([]);
  const [selectedAlbum, setSelectedAlbum] = useState(null);
  const [albumPhotos, setAlbumPhotos] = useState([]);
  const [readerMode, setReaderMode] = useState("cover");
  const [currentSpreadIndex, setCurrentSpreadIndex] = useState(0);
  const [isCreatingAlbum, setIsCreatingAlbum] = useState(false);
  const [showUploadPanel, setShowUploadPanel] = useState(false);
  // ---- Page-flip animation state ----
  // isFlipping: true while a page is turning (buttons are locked meanwhile).
  // flipDirection: "next" or "previous".
  // turningSpread: snapshot of the spread we are leaving (front) and the one we are
  // heading to (back), so the moving page can show both faces.
  // message: status/error text.
  const [isFlipping, setIsFlipping] = useState(false);
  const [flipDirection, setFlipDirection] = useState("");
  const [turningSpread, setTurningSpread] = useState(null);
  const [message, setMessage] = useState("");

  // ---- Form inputs (new album form and photo upload form) ----
  const [newAlbumTitle, setNewAlbumTitle] = useState("");
  const [newAlbumDescription, setNewAlbumDescription] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [selectedCoverFile, setSelectedCoverFile] = useState(null);
  const [selectedBackCoverFile, setSelectedBackCoverFile] = useState(null);
  const [caption, setCaption] = useState("");

  // Loads every album (with photo count and cover) and stores it in state.
  async function fetchAlbums() {
    const response = await fetch(`${API_URL}/albums`);
    const data = await response.json();
    setAlbums(data);
    return data;
  }

  // Loads the photos of one album. Throws if the server answers with an error so the
  // caller can show the message.
  async function fetchAlbumPhotos(albumId) {
    const response = await fetch(`${API_URL}/albums/${albumId}/photos`);
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail || "Could not load this album.");
    }

    setAlbumPhotos(data);
    return data;
  }

  // Uploads a front or back cover image and returns its fields from the backend.
  async function uploadCoverImage(albumId, file, side = "front") {
    const formData = new FormData();
    formData.append("file", file);

    const endpoint = side === "back" ? "back-cover" : "cover";
    const response = await fetch(`${API_URL}/albums/${albumId}/${endpoint}`, {
      method: "POST",
      body: formData,
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail || "Cover upload failed.");
    }

    return data;
  }

  // Runs once on page load to fill the shelf.
  useEffect(() => {
    fetchAlbums().catch(() => {
      setMessage("Could not connect to the backend.");
    });
  }, []);

  // Opens an album from the shelf: load its photos first, then switch to the reader
  // screen showing the closed cover.
  async function openAlbum(album) {
    try {
      const photos = await fetchAlbumPhotos(album.id);
      setSelectedAlbum(album);
      setReaderMode("cover");
      setCurrentSpreadIndex(0);
      setScreen("reader");
      setMessage(photos.length === 0 ? "This album is ready for photos." : "");
    } catch (error) {
      setMessage(error.message);
    }
  }

  // Returns to the shelf and resets every piece of reader state.
  function goToShelf() {
    setScreen("shelf");
    setSelectedAlbum(null);
    setAlbumPhotos([]);
    setReaderMode("cover");
    setShowUploadPanel(false);
    setSelectedCoverFile(null);
    setSelectedBackCoverFile(null);
    setMessage("");
  }

  // Remembers the image the user picked in the upload form.
  function handleFileChange(event) {
    const file = event.target.files[0];
    if (file) setSelectedFile(file);
  }

  // Remembers the image selected as an album's dedicated cover.
  function handleCoverFileChange(event) {
    const file = event.target.files[0];
    if (file) setSelectedCoverFile(file);
  }

  // Remembers the image selected as an album's dedicated back cover.
  function handleBackCoverFileChange(event) {
    const file = event.target.files[0];
    if (file) setSelectedBackCoverFile(file);
  }

  // Sends the new album form to the backend. On success the new (empty) album is added
  // to the top of the shelf and opened straight away.
  async function createAlbum(event) {
    event.preventDefault();
    if (!newAlbumTitle.trim()) return;

    try {
      const response = await fetch(`${API_URL}/albums`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newAlbumTitle,
          description: newAlbumDescription,
        }),
      });

      const createdAlbum = await response.json();

      if (!response.ok) {
        setMessage(createdAlbum.detail || "Could not create album.");
        return;
      }

      let albumToOpen = createdAlbum;
      if (selectedCoverFile) {
        const cover = await uploadCoverImage(
          createdAlbum.id,
          selectedCoverFile,
        );
        albumToOpen = { ...createdAlbum, ...cover };
      }

      if (selectedBackCoverFile) {
        const backCover = await uploadCoverImage(
          createdAlbum.id,
          selectedBackCoverFile,
          "back",
        );
        albumToOpen = { ...albumToOpen, ...backCover };
      }

      setAlbums((currentAlbums) => [albumToOpen, ...currentAlbums]);
      setNewAlbumTitle("");
      setNewAlbumDescription("");
      setSelectedCoverFile(null);
      setSelectedBackCoverFile(null);
      setSelectedAlbum(albumToOpen);
      setAlbumPhotos([]);
      setReaderMode("cover");
      setCurrentSpreadIndex(0);
      setIsCreatingAlbum(false);
      setScreen("reader");
    } catch (error) {
      setMessage(error.message || "Could not create album.");
    }
  }

  // Uploads a replacement image immediately after it is selected from a cover view.
  async function handleReaderCoverChange(event, side) {
    const file = event.target.files[0];
    event.target.value = "";

    if (!file || !selectedAlbum) return;

    try {
      const cover = await uploadCoverImage(selectedAlbum.id, file, side);
      const updatedAlbum = { ...selectedAlbum, ...cover };

      setSelectedAlbum(updatedAlbum);
      setAlbums((currentAlbums) =>
        currentAlbums.map((album) =>
          album.id === selectedAlbum.id ? { ...album, ...cover } : album,
        ),
      );
      setMessage("");
    } catch (error) {
      setMessage(error.message || "Cover upload failed.");
    }
  }

  // Uploads the chosen image plus caption to the current album using multipart form data,
  // then reloads photos/albums and jumps to the first spread.
  async function uploadPhoto(event) {
    event.preventDefault();

    if (!selectedFile || !selectedAlbum) {
      setMessage("Please choose a photo first.");
      return;
    }

    const formData = new FormData();
    formData.append("file", selectedFile);
    formData.append("caption", caption);

    const response = await fetch(
      `${API_URL}/albums/${selectedAlbum.id}/photos`,
      { method: "POST", body: formData },
    );
    const data = await response.json();

    if (!response.ok) {
      setMessage(data.detail || "Upload failed.");
      return;
    }

    const updatedPhotos = await fetchAlbumPhotos(selectedAlbum.id);
    await fetchAlbums();

    setSelectedAlbum((album) => ({
      ...album,
      photo_count: updatedPhotos.length,
      cover_url: album.cover_url || data.url,
    }));
    setCurrentSpreadIndex(0);
    setReaderMode("pages");
    setSelectedFile(null);
    setCaption("");
    setShowUploadPanel(false);

    const fileInput = document.querySelector("#album-photo-input");
    if (fileInput) fileInput.value = "";
  }

  // Deletes a whole album after the user confirms. The backend also removes its photos.
  // If we are inside that album, we go back to the shelf.
  async function deleteAlbum(album) {
    const ok = window.confirm(
      `Delete "${album.title}" and all of its photos? This can't be undone.`,
    );
    if (!ok) return;

    try {
      const response = await fetch(`${API_URL}/albums/${album.id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.detail || "Could not delete this album.");
      }

      setAlbums((current) => current.filter((a) => a.id !== album.id));
      if (selectedAlbum?.id === album.id) goToShelf();

    } catch (error) {
      setMessage(error.message);
    }
  }

  // Deletes a single page (photo) after confirmation. Afterwards we reload the data and
  // make sure the current spread index still exists (deleting can shrink the album).
  // To change a picture or caption, delete the page and add a corrected photo.
  async function deletePhoto(photo, pageNumber) {
    if (isFlipping || !selectedAlbum) return;

    const ok = window.confirm(
      `Delete page ${pageNumber}? You can add a new photo or caption afterwards.`,
    );
    if (!ok) return;

    try {
      const response = await fetch(
        `${API_URL}/albums/${selectedAlbum.id}/photos/${photo.id}`,
        { method: "DELETE" },
      );

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.detail || "Could not delete this page.");
      }

      const updatedPhotos = await fetchAlbumPhotos(selectedAlbum.id);
      const updatedAlbums = await fetchAlbums();
      const freshAlbum = updatedAlbums.find((a) => a.id === selectedAlbum.id);
      if (freshAlbum) setSelectedAlbum(freshAlbum);

      const lastSpread = Math.max(Math.ceil(updatedPhotos.length / 2) - 1, 0);
      setCurrentSpreadIndex((index) => Math.min(index, lastSpread));
      setMessage("Page deleted. Use “Add photos” to add a replacement.");
    } catch (error) {
      setMessage(error.message);
    }
  }

  // Works out which photos belong to a spread. Spread 0 = photos 0 and 1 (pages 1-2),
  // spread 1 = photos 2 and 3, and so on. The right page can be empty on odd counts.
  function getSpread(index) {
    const leftIndex = index * 2;
    const rightIndex = leftIndex + 1;

    return {
      leftPhoto: albumPhotos[leftIndex] || null,
      rightPhoto: albumPhotos[rightIndex] || null,
      leftPageNumber: leftIndex + 1,
      rightPageNumber: rightIndex < albumPhotos.length ? rightIndex + 1 : null,
    };
  }

  // Starts a page flip. direction is +1 (next) or -1 (previous). At the first and
  // last spreads, the same controls navigate to the front and back cover surfaces.
  // For regular pages, the CSS animation commits the new spread index when it finishes.
  function turnSpread(direction) {
    if (isFlipping) return;

    if (direction === -1 && currentSpreadIndex === 0) {
      turnToFrontCover();
      return;
    }

    if (direction === 1 && currentSpreadIndex === totalSpreads - 1) {
      turnToBackCover();
      return;
    }

    const nextIndex = currentSpreadIndex + direction;
    if (nextIndex < 0 || nextIndex >= totalSpreads) return;

    setTurningSpread({
      front: getSpread(currentSpreadIndex),
      back: getSpread(nextIndex),
      targetIndex: nextIndex,
    });

    setFlipDirection(direction === 1 ? "next" : "previous");
    setIsFlipping(true);
  }

  // Turns from the front cover into the first normal page spread. The cover is the
  // moving right-hand page; the left-hand side stays invisible during the flip.
  function turnFromFrontCover() {
    if (isFlipping || albumPhotos.length === 0) return;
    setCurrentSpreadIndex(0);
    setReaderMode("pages");
  }

  // Turns from the first normal page spread back to the front cover.
  function turnToFrontCover() {
    if (isFlipping) return;

    setCurrentSpreadIndex(0);
    setReaderMode("cover");
  }

  // Turns from the last normal page spread into the back cover. The right-hand
  // side is the turning page, even when the final spread's right page is blank.
  function turnToBackCover() {
    if (isFlipping || totalSpreads === 0) return;

    const lastIndex = totalSpreads - 1;
    setCurrentSpreadIndex(lastIndex);
    setReaderMode("back-cover");
  }

  // Turns from the back cover back to the final normal page spread.
  function turnFromBackCover() {
    if (isFlipping || totalSpreads === 0) return;

    setCurrentSpreadIndex(totalSpreads - 1);
    setReaderMode("pages");
  }

  // Keyboard shortcuts while reading: left/right arrows flip pages, Escape goes back
  // to the shelf. Ignored while typing in a form field or when an upload panel is open.
  useEffect(() => {
    function handleKeyboard(event) {
      if (
        screen !== "reader" ||
        showUploadPanel
      ) {
        return;
      }

      if (event.target.tagName === "INPUT" || event.target.tagName === "TEXTAREA") {
        return;
      }

      if (event.key === "ArrowLeft") {
        if (readerMode === "pages") turnSpread(-1);
        if (readerMode === "back-cover") turnFromBackCover();
      }
      if (event.key === "ArrowRight") {
        if (readerMode === "cover") turnFromFrontCover();
        if (readerMode === "pages") turnSpread(1);
      }
      if (event.key === "Escape") goToShelf();
    }

    window.addEventListener("keydown", handleKeyboard);
    return () => window.removeEventListener("keydown", handleKeyboard);
  }, [
    screen,
    readerMode,
    showUploadPanel,
    currentSpreadIndex,
    albumPhotos.length,
    isFlipping,
  ]);

  // Values derived from state on every render.
  const totalSpreads = Math.ceil(albumPhotos.length / 2);
  const currentSpread = getSpread(currentSpreadIndex);
  const frontCover = {
    side: "front",
    url: selectedAlbum?.cover_url || null,
    title: selectedAlbum?.title || "",
    description: selectedAlbum?.description || "",
    photoCount: albumPhotos.length,
  };
  const backCover = {
    side: "back",
    url: selectedAlbum?.back_cover_url || null,
  };
  // Reader screen 
  if (screen === "reader") {
    return (
      <div className="app reader-screen">
        {/* Top bar: back link, album title, and the delete / add-photos buttons */}
        <header className="reader-header">
          <button className="text-button" onClick={goToShelf}>
            ← All albums
          </button>

          <div className="reader-title">
            <p className="eyebrow">NOW READING</p>
            <h1>{selectedAlbum.title}</h1>
            <span>{albumPhotos.length} photos</span>
          </div>

          <div className="reader-header-actions">
            <button
              className="danger-button"
              onClick={() => deleteAlbum(selectedAlbum)}
            >
              Delete album
            </button>
            <button
              className="primary-button small-button"
              onClick={() => setShowUploadPanel((visible) => !visible)}
            >
              + Add photos
            </button>
          </div>
        </header>

        {/* Upload form, only visible after clicking "+ Add photos" */}
        {showUploadPanel && (
          <section className="reader-upload-panel">
            <form onSubmit={uploadPhoto}>
              <label htmlFor="album-photo-input" className="file-label">
                {selectedFile ? selectedFile.name : "Choose a photo"}
              </label>
              <input
                id="album-photo-input"
                type="file"
                accept="image/*"
                onChange={handleFileChange}
              />
              <input
                className="caption-input"
                type="text"
                placeholder="Add a caption..."
                value={caption}
                onChange={(event) => setCaption(event.target.value)}
              />
              <button className="primary-button" type="submit">
                Add to this album
              </button>
            </form>
          </section>
        )}

        {/* Main area: shows one of three things depending on the book's state */}
        <main className="reader-main">
          {/* 1) Front cover as a single virtual page, plus action buttons */}
          {readerMode === "cover" ? (
            <>
              <div className="spread-stage cover-spread-stage">
                <div className="cover-spread-book">
                  <AlbumSpread
                    leftPhoto={null}
                    rightPhoto={null}
                    rightCover={frontCover}
                    hideBlankPages
                  />
                </div>
              </div>

              {/* Buttons under the front-cover spread */}
              <div className="cover-actions">
                <button
                  className="primary-button"
                  onClick={turnFromFrontCover}
                  disabled={albumPhotos.length === 0 || isFlipping}
                >
                  Open album →
                </button>

                <button
                  className="secondary-button"
                  onClick={() => setShowUploadPanel(true)}
                >
                  Add photos
                </button>
                <label
                  htmlFor="reader-front-cover-input"
                  className="secondary-button cover-edit-button"
                >
                  Change front cover
                </label>
                <input
                  id="reader-front-cover-input"
                  type="file"
                  accept="image/*"
                  onChange={(event) => handleReaderCoverChange(event, "front")}
                />
              </div>

              <div className="cover-navigation">
                <button
                  className="round-button"
                  disabled
                  aria-label="Previous cover side"
                >
                  ←
                </button>
                <span>Front cover</span>
                <button
                  className="round-button"
                  onClick={turnFromFrontCover}
                  disabled={albumPhotos.length === 0 || isFlipping}
                  aria-label="Open album from front cover"
                >
                  →
                </button>
              </div>

              {albumPhotos.length === 0 && (
                <p className="reader-hint">Add a photo to create the first page.</p>
              )}
            </>
          ) : readerMode === "back-cover" ? (
            <section className="back-cover-view">
              <div className="spread-stage cover-spread-stage">
                <div className="cover-spread-book">
                  <AlbumSpread
                    leftPhoto={null}
                    rightPhoto={null}
                    leftCover={backCover}
                    hideBlankPages
                  />
                </div>
              </div>

              <label
                htmlFor="reader-back-cover-input"
                className="secondary-button cover-edit-button"
              >
                {selectedAlbum.back_cover_url
                  ? "Change back cover"
                  : "Add back cover"}
              </label>
              <input
                id="reader-back-cover-input"
                type="file"
                accept="image/*"
                onChange={(event) => handleReaderCoverChange(event, "back")}
              />

              <div className="reader-controls">
                <button
                  className="round-button"
                  onClick={turnFromBackCover}
                  aria-label="Return to last page spread"
                >
                  ←
                </button>
                <span>Back cover</span>
                <button
                  className="round-button"
                  disabled
                  aria-label="Next cover side"
                >
                  →
                </button>
              </div>

              <p className="reader-hint">
                Use the left arrow to return to the last pages
              </p>
            </section>
          ) : albumPhotos.length === 0 ? (
            // 2) Opened book that has no photos yet (shown after deleting the last page)
            <section className="empty-book">
              <div className="empty-book-icon">＋</div>
              <h2>This album has no photos yet.</h2>
              <button className="primary-button" onClick={() => setShowUploadPanel(true)}>
                Add the first photo
              </button>
            </section>
          ) : (
            <>
              {/* 3) Opened book with photos: arrow buttons + page counter above the spread */}
              <div className="reader-controls">
                <button
                  className="round-button"
                  onClick={() => turnSpread(-1)}
                  disabled={isFlipping}
                  aria-label="Previous spread"
                >
                  ←
                </button>
                <span>
                  Pages {currentSpread.leftPageNumber}
                  {currentSpread.rightPageNumber
                    ? `–${currentSpread.rightPageNumber}`
                    : ""} of {albumPhotos.length}
                </span>
                <button
                  className="round-button"
                  onClick={() => turnSpread(1)}
                  disabled={isFlipping}
                  aria-label="Next spread"
                >
                  →
                </button>
              </div>

              {/* The book itself. The static spread underneath already shows the destination page on
                 the side being uncovered; the flipping page sits on top and rotates over it. */}
              <div className="spread-stage">
                <div className="spread-book">
                  <AlbumSpread
                    leftPhoto={
                      isFlipping && flipDirection === "previous"
                        ? turningSpread?.back.leftPhoto
                        : currentSpread.leftPhoto
                    }
                    rightPhoto={
                      isFlipping && flipDirection === "next"
                        ? turningSpread?.back.rightPhoto
                        : currentSpread.rightPhoto
                    }
                    leftCover={null}
                    rightCover={null}
                    leftPageNumber={
                      isFlipping && flipDirection === "previous"
                        ? turningSpread?.back.leftPageNumber
                        : currentSpread.leftPageNumber
                    }
                    rightPageNumber={
                      isFlipping && flipDirection === "next"
                        ? turningSpread?.back.rightPageNumber
                        : currentSpread.rightPageNumber
                    }
                    onDeletePhoto={isFlipping ? undefined : deletePhoto}
                  />
                  <div className="spread-spine" />

                  {/* The page that is currently turning (only exists during the animation) */}
                  {isFlipping && turningSpread && (
                    <div
                      className={`turning-page ${flipDirection}`}
                      onAnimationEnd={(event) => {
                        if (event.target !== event.currentTarget) return;
                        setCurrentSpreadIndex(turningSpread.targetIndex);
                        setIsFlipping(false);
                        setTurningSpread(null);
                      }}
                    >
                      {/* Face we see at the start of the flip (the page being lifted) */}
                      <div className="turning-page-front">
                        <TurningFace
                          photo={
                            flipDirection === "next"
                              ? turningSpread.front.rightPhoto
                              : turningSpread.front.leftPhoto
                          }
                          pageNumber={
                            flipDirection === "next"
                              ? turningSpread.front.rightPageNumber
                              : turningSpread.front.leftPageNumber
                          }
                        />
                      </div>

                      {/* Face revealed once the page has turned over */}
                      <div className="turning-page-back">
                        <TurningFace
                          photo={
                            flipDirection === "next"
                              ? turningSpread.back.leftPhoto
                              : turningSpread.back.rightPhoto
                          }
                          pageNumber={
                            flipDirection === "next"
                              ? turningSpread.back.leftPageNumber
                              : turningSpread.back.rightPageNumber
                          }
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <p className="reader-hint">
                Use the arrows or ← and → to flip through the album
              </p>
            </>
          )}

          {/* Status / error text */}
          {message && <p className="message">{message}</p>}
        </main>
      </div>
    );
  }

  // Shelf screen
  return (
    <div className="app shelf-screen">
      <header className="shelf-header">
        <div>
          <p className="eyebrow">INTERACTIVE PHOTO ALBUM</p>
          <h1>Interactive Photo Album</h1>
          <p>Create albums, add photos, and flip through them.</p>
        </div>
        <div className="shelf-mark">♡</div>
      </header>

      <main className="shelf-main">
        <div className="shelf-heading">
          <div>
            <p className="eyebrow">ALBUMS</p>
            <h2>Your albums</h2>
          </div>
          <button
            className="primary-button"
            onClick={() => {
              setIsCreatingAlbum(true);
              setSelectedCoverFile(null);
              setSelectedBackCoverFile(null);
              setMessage("");
            }}
          >
            + Create new album
          </button>
        </div>

        {/* Inline form for creating a new album */}
        {isCreatingAlbum && (
          <section className="create-album-card">
            <div>
              <p className="eyebrow">NEW ALBUM</p>
              <h2>Name your album</h2>
              <p>Give this album a title before adding photos.</p>
            </div>

            <form onSubmit={createAlbum}>
              <input
                className="caption-input"
                type="text"
                placeholder="Album title"
                value={newAlbumTitle}
                onChange={(event) => setNewAlbumTitle(event.target.value)}
                autoFocus
              />
              <textarea
                className="caption-input description-input"
                placeholder="Short description (optional)"
                value={newAlbumDescription}
                onChange={(event) => setNewAlbumDescription(event.target.value)}
              />
              <label htmlFor="new-album-cover-input" className="file-label">
                {selectedCoverFile
                  ? selectedCoverFile.name
                  : "Choose a cover image (optional)"}
              </label>
              <input
                id="new-album-cover-input"
                type="file"
                accept="image/*"
                onChange={handleCoverFileChange}
              />
              <label htmlFor="new-album-back-cover-input" className="file-label">
                {selectedBackCoverFile
                  ? selectedBackCoverFile.name
                  : "Choose a back-cover image (optional)"}
              </label>
              <input
                id="new-album-back-cover-input"
                type="file"
                accept="image/*"
                onChange={handleBackCoverFileChange}
              />
              <div className="form-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setIsCreatingAlbum(false);
                    setSelectedCoverFile(null);
                    setSelectedBackCoverFile(null);
                  }}
                >
                  Cancel
                </button>
                <button className="primary-button" type="submit">
                  Create album
                </button>
              </div>
            </form>
          </section>
        )}

        {message && <p className="message">{message}</p>}

        {/* Empty state, otherwise the grid of album cards */}
        {albums.length === 0 ? (
          <div className="empty-shelf">
            <div className="empty-book-icon">＋</div>
            <h3>Your shelf is empty</h3>
            <p>Create an album to start adding photos.</p>
          </div>
        ) : (
          <div className="album-grid">
            {/* The wrapper div holds both the card and its delete button. They are siblings
               because a button must not be nested inside another button.
               index % 3 picks one of three slight tilts for a scattered-on-a-shelf look. */}
            {albums.map((album, index) => (
              <div className={`album-card-wrap album-card-${index % 3}`} key={album.id}>
                <button className="album-card" onClick={() => openAlbum(album)}>
                  <div className="album-cover">
                    {album.cover_url ? <img src={album.cover_url} alt="" /> : <div className="blank-cover">♡</div>}
                    <div className="cover-shade" />
                    <div className="cover-copy">
                      <span className="cover-label">PHOTO ALBUM</span>
                      <strong>{album.title}</strong>
                      <small>{album.photo_count} photos</small>
                    </div>
                  </div>
                  <span className="album-card-footer">
                    Open album <span>→</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="album-delete-button"
                  onClick={() => deleteAlbum(album)}
                  aria-label={`Delete ${album.title}`}
                  title="Delete album"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
