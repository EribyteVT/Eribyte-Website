(function () {
  const DRAWING_URL = "https://crud-stage.eri.bot/drawing";
  const PAGE_SIZE = 24;

  const grid = document.getElementById("galleryGrid");
  const status = document.getElementById("galleryStatus");
  const moreButton = document.getElementById("galleryMore");
  const dialog = document.getElementById("galleryDialog");
  const largeImage = document.getElementById("galleryLarge");

  let lastId = null;

  function createDrawing({ drawingId, createdAt, name }) {
    const date = new Date(createdAt).toLocaleDateString(undefined, {
      dateStyle: "long",
    });

    const signature = name ? ` by: ${name}` : "";

    const image = document.createElement("img");
    image.width = 800;
    image.height = 600;
    image.loading = "lazy";
    image.alt = `Drawing from ${date}${signature}`;
    image.src = `${DRAWING_URL}/image/${encodeURIComponent(drawingId)}`;

    const button = document.createElement("button");
    button.type = "button";
    button.className = "galleryDrawing";
    button.title = date;
    button.append(image);
    if (name) {
      const label = document.createElement("span");
      label.className = "galleryName";
      label.textContent = `by: ${name}`;
      label.setAttribute("aria-hidden", "true"); // Already in the image's alt
      button.append(label);
    }
    button.addEventListener("click", () => {
      largeImage.src = image.src;
      largeImage.alt = image.alt;
      dialog.showModal();
    });
    return button;
  }

  async function loadDrawings() {
    moreButton.disabled = true;

    try {
      const query = new URLSearchParams({ limit: PAGE_SIZE });
      if (lastId) {
        query.set("before", lastId);
      }
      const reply = await fetch(`${DRAWING_URL}/list?${query}`);
      const { response, data } = await reply.json();
      if (response !== "OKAY") {
        throw new Error(`Loading the gallery failed: ${response}`);
      }

      grid.append(...data.map(createDrawing));
      lastId = data.at(-1)?.drawingId ?? lastId;
      moreButton.hidden = data.length < PAGE_SIZE;
      status.textContent = lastId ? "" : "No drawings yet!";
    } catch (error) {
      console.error(error);
      status.textContent = "Couldn't load the drawings. Please try again later.";
    } finally {
      moreButton.disabled = false;
    }
  }

  moreButton.addEventListener("click", loadDrawings);
  // Only the dark area around the drawing is the dialog itself.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      dialog.close();
    }
  });

  loadDrawings();
})();
