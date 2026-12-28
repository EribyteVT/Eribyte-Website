// you took a bunch of this code from a website, be careful while messing with
(function () {
  const IS_LOCAL = ["", "localhost", "127.0.0.1"].includes(location.hostname);
  const CRUD_URL = "https://crud-stage.eri.bot";
  const SEND_URL = CRUD_URL + "/drawing/add";

  const PAPER = "#ffffff";
  const FILL_TOLERANCE = 32;
  const MAX_RECENT = 10;
  const RECENT_KEY = "drawingRecentColors";
  const DRAFT_KEY = "drawingDraft";

  const canvas = document.getElementById("drawingCanvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const cursor = document.getElementById("drawingCursor");
  const wheel = document.getElementById("drawingWheel");
  const wheelThumb = document.getElementById("drawingWheelThumb");
  const brightnessInput = document.getElementById("drawingBrightness");
  const recentEle = document.getElementById("drawingRecent");
  const sizeInput = document.getElementById("drawingSize");
  const sizeDot = document.getElementById("drawingSizeDot");
  const bucketButton = document.getElementById("drawingBucket");
  const eraserButton = document.getElementById("drawingEraser");
  const undoButton = document.getElementById("drawingUndo");
  const redoButton = document.getElementById("drawingRedo");
  const clearButton = document.getElementById("drawingClear");
  const saveButton = document.getElementById("drawingSave");
  const sendButton = document.getElementById("drawingSend");
  const statusEle = document.getElementById("drawingStatus");

  const CLEAR = "clear";
  let steps = [];
  // The drawing from before the page was refreshed, underneath all the steps.
  let draft = null;
  let undone = [];

  let color = "#ff0000";
  let hue = 0;
  let saturation = 1;
  let brightness = 1;
  let recentColors = loadRecentColors();

  let tool = "brush"; // "brush", "bucket" or "eraser"
  let locked = false; // While sending, or loading the draft
  let stroke = null;
  let strokePointer = null;

  function loadRecentColors() {
    try {
      const saved = JSON.parse(localStorage.getItem(RECENT_KEY));
      return saved
        .filter((value) => /^#[0-9a-f]{6}$/.test(value))
        .slice(0, MAX_RECENT);
    } catch {
      
      return [];
    }
  }

  
  function saveRecentColor(newColor) {
    recentColors = [
      newColor,
      ...recentColors.filter((value) => value !== newColor),
    ].slice(0, MAX_RECENT);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(recentColors));
    } catch {
      // Storage is blocked, so they only last until the page is closed.
    }
    renderRecentColors();
  }

  function renderRecentColors() {
    const swatches = [];
    for (let i = 0; i < MAX_RECENT; i++) {
      const value = recentColors[i];
      const swatch = document.createElement(value ? "button" : "span");
      swatch.className = "drawingSwatch";
      if (value) {
        swatch.type = "button";
        swatch.value = value;
        swatch.title = value;
        swatch.setAttribute("aria-label", "Recent color " + value);
        swatch.style.backgroundColor = value;
        swatch.addEventListener("click", () => pickHex(value));
      }
      swatches.push(swatch);
    }
    recentEle.replaceChildren(...swatches);
  }

  function hsvToHex(h, s, v) {
    const channel = (n) => {
      const k = (n + h / 60) % 6;
      const value = v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
      return Math.round(value * 255)
        .toString(16)
        .padStart(2, "0");
    };
    return "#" + channel(5) + channel(3) + channel(1);
  }

  function fillPaper() {
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  function drawSegment(s, i) {
    const to = s.points[i];
    ctx.beginPath();
    if (i === 0) {
      ctx.fillStyle = s.color;
      ctx.arc(to.x, to.y, s.size / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const from = s.points[i - 1];
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.size;
    ctx.lineCap = "round";
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  }

  function findFillSpans(startX, startY) {
    const { width, height } = canvas;
    const { data } = ctx.getImageData(0, 0, width, height);
    const start = (startY * width + startX) * 4;
    const [r, g, b] = data.slice(start, start + 3);

    // How different a pixel is from the one that was clicked.
    const difference = (x, y) => {
      const i = (y * width + x) * 4;
      return Math.max(
        Math.abs(data[i] - r),
        Math.abs(data[i + 1] - g),
        Math.abs(data[i + 2] - b)
      );
    };
    const inside = (x, y) => x >= 0 && y >= 0 && x < width && y < height;
    const directions = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    const filled = new Uint8Array(width * height);
    filled[startY * width + startX] = 1;
    const queue = [[startX, startY]];
    while (queue.length > 0) {
      const [x, y] = queue.pop();
      for (const [dx, dy] of directions) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inside(nx, ny) || filled[ny * width + nx]) {
          continue;
        }
        const edge = difference(nx, ny);
        if (edge <= FILL_TOLERANCE) {
          filled[ny * width + nx] = 1;
          queue.push([nx, ny]);
        } else if (
          inside(nx + dx, ny + dy) &&
          difference(nx + dx, ny + dy) > edge
        ) {
         
          filled[ny * width + nx] = 1;
        }
      }
    }

    const spans = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const spanStart = x;
        while (x < width && filled[y * width + x]) {
          x++;
        }
        if (x > spanStart) {
          spans.push([spanStart, y, x - spanStart]);
        }
      }
    }
    return spans;
  }

  function drawFill(fill) {
    ctx.fillStyle = fill.color;
    for (const [x, y, width] of fill.spans) {
      ctx.fillRect(x, y, width, 1);
    }
  }

  function redraw() {
    fillPaper();
    if (draft && !steps.includes(CLEAR)) {
      ctx.drawImage(draft, 0, 0);
    }
    for (const step of steps.slice(steps.lastIndexOf(CLEAR) + 1)) {
      if (step.spans) {
        drawFill(step);
      } else {
        step.points.forEach((_, i) => drawSegment(step, i));
      }
    }
  }

  function isBlank() {
    return steps.length === 0
      ? draft === null
      : steps[steps.length - 1] === CLEAR;
  }

  // Keeps a copy in the browser so refreshing doesn't lose the drawing.
  function storeDraft() {
    try {
      if (isBlank()) {
        localStorage.removeItem(DRAFT_KEY);
      } else {
        localStorage.setItem(DRAFT_KEY, canvas.toDataURL("image/png"));
      }
    } catch (error) {
      console.error("Couldn't keep a copy of the drawing", error);
    }
  }

  async function restoreDraft() {
    locked = true;
    try {
      const saved = localStorage.getItem(DRAFT_KEY);
      if (saved) {
        const image = new Image();
        image.src = saved;
        await image.decode();
        draft = image;
      }
    } catch (error) {
      console.error("Couldn't restore the drawing", error);
    }
    locked = false;
    redraw();
    updateControls();
  }

  function updateControls() {
    for (const swatch of recentEle.querySelectorAll("button")) {
      const selected = tool !== "eraser" && swatch.value === color;
      swatch.classList.toggle("selected", selected);
      swatch.setAttribute("aria-pressed", selected);
    }

    const angle = (hue * Math.PI) / 180;
    wheelThumb.style.left = 50 + 50 * saturation * Math.sin(angle) + "%";
    wheelThumb.style.top = 50 - 50 * saturation * Math.cos(angle) + "%";
    wheelThumb.style.backgroundColor = color;
    wheel.setAttribute("aria-valuenow", Math.round(hue) % 360);
    wheel.setAttribute(
      "aria-valuetext",
      `Hue ${Math.round(hue) % 360}, saturation ${Math.round(saturation * 100)}%`
    );
    // Never fully black, so there are always colors to pick from.
    wheel.style.setProperty("--shade", Math.min(1 - brightness, 0.8));
    brightnessInput.value = brightness * 100;
    brightnessInput.style.setProperty(
      "--brightest",
      hsvToHex(hue, saturation, 1)
    );
    bucketButton.setAttribute("aria-pressed", tool === "bucket");
    eraserButton.setAttribute("aria-pressed", tool === "eraser");

    // Show the brush at the size it will actually appear on the canvas.
    const scale = canvas.getBoundingClientRect().width / canvas.width;
    const dotSize = Math.max(sizeInput.value * scale, 1) + "px";
    sizeDot.style.width = dotSize;
    sizeDot.style.height = dotSize;
    sizeDot.style.backgroundColor = tool === "eraser" ? PAPER : color;

    // The bucket has no size, so it only shows its color.
    const cursorSize = tool === "bucket" ? "12px" : dotSize;
    cursor.style.width = cursorSize;
    cursor.style.height = cursorSize;
    cursor.style.backgroundColor = sizeDot.style.backgroundColor;

    const busy = locked || stroke !== null;
    undoButton.disabled = busy || steps.length === 0;
    redoButton.disabled = busy || undone.length === 0;
    clearButton.disabled = busy || isBlank();
    saveButton.disabled = busy || isBlank();
    sendButton.disabled = busy || isBlank();
  }

  function pickColor(h, s, v) {
    hue = h;
    saturation = s;
    brightness = v;
    color = hsvToHex(h, s, v);
    if (tool === "eraser") {
      tool = "brush";
    }
    updateControls();
  }

  function pickHex(hex) {
    const [r, g, b] = [1, 3, 5].map(
      (i) => parseInt(hex.slice(i, i + 2), 16) / 255
    );
    const max = Math.max(r, g, b);
    const range = max - Math.min(r, g, b);
    let h = hue; // Grays have no hue, so keep the current one.
    if (range > 0) {
      if (max === r) {
        h = ((g - b) / range + 6) % 6;
      } else if (max === g) {
        h = (b - r) / range + 2;
      } else {
        h = (r - g) / range + 4;
      }
      h *= 60;
    }
    pickColor(h, max === 0 ? 0 : range / max, max);
  }

  function pickFromPointer(event) {
    const rect = wheel.getBoundingClientRect();
    const x = (event.clientX - rect.left) / (rect.width / 2) - 1;
    const y = (event.clientY - rect.top) / (rect.height / 2) - 1;
    const h = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
    pickColor(h, Math.min(Math.hypot(x, y), 1), brightness);
  }

  function pickFromKey(event) {
    const moves = {
      ArrowLeft: [-5, 0],
      ArrowRight: [5, 0],
      ArrowUp: [0, 0.05],
      ArrowDown: [0, -0.05],
    };
    const move = moves[event.key];
    if (!move) {
      return;
    }
    event.preventDefault();
    pickColor(
      (hue + move[0] + 360) % 360,
      Math.min(Math.max(saturation + move[1], 0), 1),
      brightness
    );
  }

  function toggleTool(newTool) {
    tool = tool === newTool ? "brush" : newTool;
    updateControls();
  }

  function canvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function fillArea(event) {
    const point = canvasPoint(event);
    const x = Math.min(Math.max(Math.floor(point.x), 0), canvas.width - 1);
    const y = Math.min(Math.max(Math.floor(point.y), 0), canvas.height - 1);

    // Nothing to do if it's already this color.
    const pixel = ctx.getImageData(x, y, 1, 1).data;
    const isSame = [1, 3, 5].every(
      (start, i) => parseInt(color.slice(start, start + 2), 16) === pixel[i]
    );
    if (isSame) {
      return;
    }

    const fill = { color, spans: findFillSpans(x, y) };
    drawFill(fill);
    steps.push(fill);
    undone = [];
    storeDraft();
    saveRecentColor(color);
    statusEle.textContent = "";
    updateControls();
  }

  function addPoint(event) {
    stroke.points.push(canvasPoint(event));
    drawSegment(stroke, stroke.points.length - 1);
  }

  function moveCursor(event) {
    // Fingers can't hover, and would cover it anyway.
    cursor.hidden = event.pointerType === "touch";
    const point = canvasPoint(event);
    cursor.style.left = (point.x / canvas.width) * 100 + "%";
    cursor.style.top = (point.y / canvas.height) * 100 + "%";
  }

  function startStroke(event) {
    if (locked || stroke || event.button !== 0) {
      return;
    }
    if (tool === "bucket") {
      fillArea(event);
      return;
    }
    canvas.setPointerCapture(event.pointerId);
    strokePointer = event.pointerId;
    stroke = {
      color: tool === "eraser" ? PAPER : color,
      size: Number(sizeInput.value),
      points: [],
    };
    if (tool !== "eraser") {
      saveRecentColor(color);
    }
    statusEle.textContent = "";
    addPoint(event);
    updateControls();
  }

  function continueStroke(event) {
    if (!stroke || event.pointerId !== strokePointer) {
      return;
    }
    const events = event.getCoalescedEvents?.() ?? [];
    (events.length > 0 ? events : [event]).forEach(addPoint);
  }

  function endStroke(event) {
    if (!stroke || event.pointerId !== strokePointer) {
      return;
    }
    steps.push(stroke);
    undone = [];
    stroke = null;
    storeDraft();
    updateControls();
  }

  function moveStep(from, to) {
    if (locked || stroke || from.length === 0) {
      return;
    }
    to.push(from.pop());
    redraw();
    storeDraft();
    updateControls();
  }

  function undo() {
    moveStep(steps, undone);
  }

  function redo() {
    moveStep(undone, steps);
  }

  // Ctrl+Z undoes, Ctrl+Y or Ctrl+Shift+Z redoes
  function handleShortcut(event) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) {
      return;
    }
    if (
      event.target.closest(
        "textarea, [contenteditable], input:not([type='range'])"
      )
    ) {
      return;
    }

    const key = event.key.toLowerCase();
    if (key === "z" && !event.shiftKey) {
      undo();
    } else if (key === "y" || key === "z") {
      redo();
    } else {
      return;
    }
    event.preventDefault();
  }

  // Clearing is a step too, so an accidental clear can be undone.
  function clearDrawing() {
    steps.push(CLEAR);
    undone = [];
    redraw();
    storeDraft();
    updateControls();
  }

  function getImage() {
    return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  }

  // Downloads the drawing to the visitor's own device.
  async function saveDrawing() {
    const url = URL.createObjectURL(await getImage());
    const link = document.createElement("a");
    link.href = url;
    link.download = `eribyte-drawing-${Date.now()}.png`;
    link.click();
  }

  async function sendDrawing() {
    locked = true;
    updateControls();
    statusEle.textContent = "Sending...";

    try {
      
      const form = new FormData();
      form.append("image", await getImage(), "drawing.png");
      const response = await fetch(SEND_URL, { method: "POST", body: form });
      if (!response.ok) {
        throw new Error(`Sending drawing failed: ${response.status}`);
      }
      // The crud service also reports its own errors with a 200 status.
      const result = await response.json();
      if (result.response === "RATE LIMITED") {
        statusEle.textContent =
          "That's a lot of drawings! Please try again in an hour.";
        return;
      }
      if (result.response !== "OKAY") {
        throw new Error(`Sending drawing failed: ${result.response}`);
      }
      steps = [];
      undone = [];
      draft = null;
      redraw();
      storeDraft();
      statusEle.textContent = "Sent! Thank you for the drawing!";
    } catch (error) {
      console.error(error);
      statusEle.textContent =
        "Couldn't send your drawing. Please try again later.";
    } finally {
      locked = false;
      updateControls();
    }
  }

  wheel.addEventListener("pointerdown", (event) => {
    if (event.button === 0) {
      wheel.setPointerCapture(event.pointerId);
      pickFromPointer(event);
    }
  });
  wheel.addEventListener("pointermove", (event) => {
    if (wheel.hasPointerCapture(event.pointerId)) {
      pickFromPointer(event);
    }
  });
  wheel.addEventListener("keydown", pickFromKey);
  brightnessInput.addEventListener("input", () =>
    pickColor(hue, saturation, brightnessInput.value / 100)
  );
  sizeInput.addEventListener("input", updateControls);
  bucketButton.addEventListener("click", () => toggleTool("bucket"));
  eraserButton.addEventListener("click", () => toggleTool("eraser"));
  undoButton.addEventListener("click", undo);
  redoButton.addEventListener("click", redo);
  clearButton.addEventListener("click", clearDrawing);
  saveButton.addEventListener("click", saveDrawing);
  sendButton.addEventListener("click", sendDrawing);

  canvas.addEventListener("pointerenter", moveCursor);
  canvas.addEventListener("pointermove", moveCursor);
  canvas.addEventListener("pointerleave", () => {
    cursor.hidden = true;
  });
  canvas.addEventListener("pointerdown", startStroke);
  canvas.addEventListener("pointermove", continueStroke);
  canvas.addEventListener("pointerup", endStroke);
  canvas.addEventListener("pointercancel", endStroke);
  document.addEventListener("keydown", handleShortcut);
  window.addEventListener("resize", updateControls);

  fillPaper();
  renderRecentColors();
  updateControls();
  restoreDraft();
})();
