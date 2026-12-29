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
  const TEXT_LINE_HEIGHT = 1.2;
  const TEXT_MARGIN = 8;
  const TEXT_SNAP = 4; // Degrees from a multiple of 45 that still count as it

  const canvas = document.getElementById("drawingCanvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const cursor = document.getElementById("drawingCursor");
  const wheel = document.getElementById("drawingWheel");
  const wheelThumb = document.getElementById("drawingWheelThumb");
  const brightnessInput = document.getElementById("drawingBrightness");
  const recentEle = document.getElementById("drawingRecent");
  const opacityInput = document.getElementById("drawingOpacity");
  const sizeInput = document.getElementById("drawingSize");
  const sizeDot = document.getElementById("drawingSizeDot");
  const textInput = document.getElementById("drawingText");
  const textBox = document.getElementById("drawingTextBox");
  const textHandles = document.getElementById("drawingTextHandles");
  const textMoveHandle = document.getElementById("drawingTextMove");
  const textRotateHandle = document.getElementById("drawingTextRotate");
  const textLeftHandle = document.getElementById("drawingTextLeft");
  const textRightHandle = document.getElementById("drawingTextRight");
  const textTopHandle = document.getElementById("drawingTextTop");
  const textBottomHandle = document.getElementById("drawingTextBottom");
  // Which way is outwards for each handle that resizes the text box.
  const textEdges = new Map([
    [textLeftHandle, { x: -1, y: 0 }],
    [textRightHandle, { x: 1, y: 0 }],
    [textTopHandle, { x: 0, y: -1 }],
    [textBottomHandle, { x: 0, y: 1 }],
  ]);
  const penButton = document.getElementById("drawingPen");
  const toolGroup = document.getElementById("drawingTool");
  const toolMenuButton = document.getElementById("drawingToolMenuButton");
  const toolMenu = document.getElementById("drawingToolMenu");
  const toolMenuItems = [...toolMenu.querySelectorAll("button")];
  const textButton = document.getElementById("drawingTextButton");
  const pickerButton = document.getElementById("drawingPicker");
  const undoButton = document.getElementById("drawingUndo");
  const redoButton = document.getElementById("drawingRedo");
  const clearButton = document.getElementById("drawingClear");
  const saveButton = document.getElementById("drawingSave");
  const nameInput = document.getElementById("drawingName");
  const sendButton = document.getElementById("drawingSend");
  const statusEle = document.getElementById("drawingStatus");

  // The stroke being painted, and the drawing from before it.
  const layer = makeCanvas(canvas.width, canvas.height);
  const beforeStroke = makeCanvas(canvas.width, canvas.height);
  const grain = makeGrain();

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

  let tool = "brush"; // "brush", "text", "bucket", "eraser" or "picker"
  let brush = "pen"; // Or any of the stampers
  let menuTool = "pen"; // The last one used from the menu, brush or not
  let toolBeforePicker = "brush"; // What to go back to once a color is picked
  let pickerPointer = null;
  let justPicked = false; // Until the click that comes after picking a color
  let locked = false; // While sending, or loading the draft
  let stroke = null;
  let strokePointer = null;
  let paintStroke = null; // Paints the new points of the stroke
  let textAnchor = null; // Where the first line of the text being typed starts
  let textAngle = 0; // In degrees
  let textWidth = null; // Once resized, before that it fits what's typed
  let textHeight = null; // Same, but it still grows if the text needs it to
  let textDrag = null; // While moving, rotating or resizing the text
  let textHandlesSide = "below"; // "below", "above" or "inside" the text box
  let wrappedText = ""; // The text being typed, when it was last wrapped
  let addedBreaks = []; // The line breaks in it that weren't typed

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

  function makeCanvas(width, height) {
    const element = document.createElement("canvas");
    element.width = width;
    element.height = height;
    return element.getContext("2d", { willReadFrequently: true });
  }

  // The bumps on the paper that the crayon colors in, with gaps between them.
  function makeGrain() {
    const size = 128;
    const grain = makeCanvas(size, size);
    const image = grain.createImageData(size, size);
    const noise = Array.from({ length: size * size }, Math.random);
    const at = (x, y) => noise[((y + size) % size) * size + ((x + size) % size)];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const around = at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1);
        const height = (at(x, y) * 4 + around) / 8;
        image.data[(y * size + x) * 4 + 3] = height > 0.38 ? 255 : 0;
      }
    }
    grain.putImageData(image, 0, 0);
    return grain.canvas;
  }

  function withOpacity(hex, opacity) {
    return (
      hex +
      Math.round(opacity * 255)
        .toString(16)
        .padStart(2, "0")
    );
  }

  // Looks random, but is the same every time the drawing is redrawn.
  function jitter(n) {
    const value = Math.sin(n * 12.9898) * 43758.5453;
    return value - Math.floor(value);
  }

  // How wide a brush paints. The airbrush fades out, so it needs more room.
  function brushWidth(brush, size) {
    return brush === "airbrush" ? size * 2 : size;
  }

  function airbrushStamper(s) {
    const width = brushWidth(s.brush, s.size);
    const radius = width / 2;
    const spray = makeCanvas(width, width);
    const gradient = spray.createRadialGradient(
      radius,
      radius,
      0,
      radius,
      radius,
      radius
    );
    gradient.addColorStop(0, withOpacity(s.color, 0.3));
    gradient.addColorStop(0.5, withOpacity(s.color, 0.1));
    gradient.addColorStop(1, withOpacity(s.color, 0));
    spray.fillStyle = gradient;
    spray.fillRect(0, 0, width, width);
    return {
      spacing: Math.max(width / 12, 1),
      stamp: (x, y) => layer.drawImage(spray.canvas, x - radius, y - radius),
    };
  }

  function crayonStamper(s) {
    const wax = makeCanvas(grain.width, grain.height);
    wax.drawImage(grain, 0, 0);
    wax.globalCompositeOperation = "source-in";
    wax.fillStyle = s.color;
    wax.fillRect(0, 0, grain.width, grain.height);
    const pattern = layer.createPattern(wax.canvas, "repeat");
    // Strokes have their gaps in different places, so going over them again
    // fills them in.
    const { x: startX, y: startY } = s.points[0];
    pattern.setTransform(
      new DOMMatrix().translate(Math.round(startX * 7), Math.round(startY * 7))
    );
    return {
      spacing: Math.max(s.size / 8, 1),
      stamp: (x, y, n) => {
        // Uneven, for rough edges.
        const offset = (value) => (value - 0.5) * s.size * 0.15;
        const radius = (s.size / 2) * (0.75 + jitter(n * 3) * 0.2);
        layer.fillStyle = pattern;
        layer.beginPath();
        layer.arc(
          x + offset(jitter(n * 3 + 1)),
          y + offset(jitter(n * 3 + 2)),
          radius,
          0,
          Math.PI * 2
        );
        layer.fill();
      },
    };
  }

  // The middle of the square a point is in, on a grid of squares this size.
  function snapToGrid(value, size) {
    return (Math.floor(value / size) + 0.5) * size;
  }

  function pixelStamper(s) {
    layer.fillStyle = s.color;
    return {
      spacing: 1,
      stamp: (x, y) =>
        layer.fillRect(
          snapToGrid(x, s.size) - s.size / 2,
          snapToGrid(y, s.size) - s.size / 2,
          s.size,
          s.size
        ),
    };
  }

  function diamondStamper(s) {
    const radius = s.size / 2;
    layer.fillStyle = s.color;
    return {
      spacing: 1,
      stamp: (x, y) => {
        layer.beginPath();
        layer.moveTo(x, y - radius);
        layer.lineTo(x + radius, y);
        layer.lineTo(x, y + radius);
        layer.lineTo(x - radius, y);
        layer.fill();
      },
    };
  }

  const stampers = {
    airbrush: airbrushStamper,
    crayon: crayonStamper,
    pixel: pixelStamper,
    diamond: diamondStamper,
  };

  // Strokes are painted on their own layer first, so see-through ones don't get
  // darker where they overlap themselves. Returns a function that paints the
  // points that were added since the last time.
  function startPainting(s) {
    layer.clearRect(0, 0, canvas.width, canvas.height);
    let painted = 0;

    if (s.brush === "pen") {
      return () => {
        for (; painted < s.points.length; painted++) {
          const to = s.points[painted];
          layer.beginPath();
          if (painted === 0) {
            layer.fillStyle = s.color;
            layer.arc(to.x, to.y, s.size / 2, 0, Math.PI * 2);
            layer.fill();
            continue;
          }
          const from = s.points[painted - 1];
          layer.strokeStyle = s.color;
          layer.lineWidth = s.size;
          layer.lineCap = "round";
          layer.moveTo(from.x, from.y);
          layer.lineTo(to.x, to.y);
          layer.stroke();
        }
      };
    }

    // The other brushes are stamped at even distances along the stroke.
    const { spacing, stamp } = stampers[s.brush](s);
    let stamps = 0;
    let next = 0; // How far away the next stamp is
    return () => {
      for (; painted < s.points.length; painted++) {
        const to = s.points[painted];
        if (painted === 0) {
          stamp(to.x, to.y, stamps++);
          next = spacing;
          continue;
        }
        const from = s.points[painted - 1];
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        for (; next <= length; next += spacing) {
          const t = next / length;
          stamp(
            from.x + (to.x - from.x) * t,
            from.y + (to.y - from.y) * t,
            stamps++
          );
        }
        next -= length;
      }
    };
  }

  function drawLayer(opacity) {
    ctx.globalAlpha = opacity;
    ctx.drawImage(layer.canvas, 0, 0);
    ctx.globalAlpha = 1;
  }

  function drawStroke(s) {
    startPainting(s)();
    drawLayer(s.opacity);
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

  function pickedOpacity() {
    return Number(opacityInput.value) / 100;
  }

  // Text needs to be bigger than a brush to be readable.
  function textSize() {
    return Number(sizeInput.value) * 2 + 12;
  }

  function textFont(size) {
    return `bold ${size}px monospace`;
  }

  function drawText(step) {
    ctx.font = textFont(step.size);
    ctx.fillStyle = step.color;
    ctx.textBaseline = "alphabetic";
    const lineHeight = step.size * TEXT_LINE_HEIGHT;
    // Puts the letters where the browser had them in the text box.
    const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } =
      ctx.measureText("A");
    const baseline = (lineHeight - ascent - descent) / 2 + ascent;
    ctx.save();
    ctx.globalAlpha = step.opacity;
    ctx.translate(step.x, step.y);
    ctx.rotate((step.angle * Math.PI) / 180);
    step.text.split("\n").forEach((line, i) => {
      ctx.fillText(
        line,
        -step.width / 2,
        -step.height / 2 + i * lineHeight + baseline
      );
    });
    ctx.restore();
  }

  function isTyping() {
    return textAnchor !== null && textInput.value.trim() !== "";
  }

  // Finds where lines have to break to fit. Breaking at a space replaces it.
  function findBreaks(text) {
    ctx.font = textFont(textSize());
    const maxWidth = textWidth ?? canvas.width - TEXT_MARGIN * 2;
    const breaks = [];
    let start = 0;
    while (start < text.length) {
      const line = text.slice(start).split("\n", 1)[0];
      let fits = line.length;
      while (fits > 1 && ctx.measureText(line.slice(0, fits)).width > maxWidth) {
        fits--;
      }
      // Don't cut an emoji in half.
      if (/^[\uDC00-\uDFFF]/.test(line.slice(fits))) {
        fits += fits > 1 ? -1 : 1;
      }
      if (fits >= line.length) {
        start += line.length + 1;
        continue;
      }
      const space = line.lastIndexOf(" ", fits);
      const gap = space > 0 ? " " : "";
      const index = start + (gap ? space : fits);
      breaks.push({ index, gap });
      start = index + gap.length;
    }
    return breaks;
  }

  // Wraps the text being typed again, after it or its size changed.
  function wrapText() {
    const value = textInput.value;

    // Find the breaks added last time that are still there, by looking at
    // what's the same before and after the part that was edited.
    const shortest = Math.min(value.length, wrappedText.length);
    const moved = value.length - wrappedText.length;
    let before = 0;
    while (before < shortest && value[before] === wrappedText[before]) {
      before++;
    }
    let after = 0;
    while (
      after < shortest - before &&
      value[value.length - 1 - after] ===
        wrappedText[wrappedText.length - 1 - after]
    ) {
      after++;
    }
    const oldBreaks = addedBreaks
      .filter(
        ({ index }) => index < before || index >= wrappedText.length - after
      )
      .map(({ index, gap }) => ({
        index: index < before ? index : index + moved,
        gap,
      }));

    // Take those out, then add the ones that are needed now.
    let text = "";
    let end = 0;
    for (const { index, gap } of oldBreaks) {
      text += value.slice(end, index) + gap;
      end = index + 1;
    }
    text += value.slice(end);

    const newBreaks = findBreaks(text);
    wrappedText = "";
    addedBreaks = [];
    end = 0;
    for (const { index, gap } of newBreaks) {
      wrappedText += text.slice(end, index);
      addedBreaks.push({ index: wrappedText.length, gap });
      wrappedText += "\n";
      end = index + gap.length;
    }
    wrappedText += text.slice(end);

    if (wrappedText === value) {
      return;
    }
    // Only breaks that didn't replace a space move the text after them.
    const countBefore = (breaks, position) =>
      breaks.filter(({ index, gap }) => !gap && index < position).length;
    const [selectionStart, selectionEnd] = [
      textInput.selectionStart,
      textInput.selectionEnd,
    ].map((position) => {
      const unwrapped = position - countBefore(oldBreaks, position);
      return unwrapped + countBefore(newBreaks, unwrapped);
    });
    textInput.value = wrappedText;
    textInput.setSelectionRange(selectionStart, selectionEnd);
  }

  // How far the middle of the text is from its anchor.
  function textOffset(width, height, size) {
    const angle = (textAngle * Math.PI) / 180;
    const x = width / 2;
    const y = (height - size * TEXT_LINE_HEIGHT) / 2;
    return {
      x: x * Math.cos(angle) - y * Math.sin(angle),
      y: x * Math.sin(angle) + y * Math.cos(angle),
    };
  }

  // Keeps the text on the canvas, or covering it if it's too big to fit.
  function clampText(center, length, canvasLength) {
    const a = TEXT_MARGIN + length / 2;
    const b = canvasLength - a;
    return Math.min(Math.max(center, Math.min(a, b)), Math.max(a, b));
  }

  // Keeps the text box over the spot where the text will be drawn.
  // The returned x and y are the middle of the text.
  function layoutText() {
    if (!textAnchor) {
      return null;
    }
    const size = textSize();
    ctx.font = textFont(size);
    const lines = (textInput.value || textInput.placeholder).split("\n");
    let width = Math.max(...lines.map((line) => ctx.measureText(line).width));
    if (textWidth !== null) {
      width = textInput.value ? Math.max(textWidth, width) : textWidth;
    }
    const height = Math.max(
      lines.length * size * TEXT_LINE_HEIGHT,
      textHeight ?? 0
    );

    // The space it takes up once rotated.
    const angle = (textAngle * Math.PI) / 180;
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    const outerWidth = width * cos + height * sin;
    const outerHeight = width * sin + height * cos;

    const offset = textOffset(width, height, size);
    const x = clampText(textAnchor.x + offset.x, outerWidth, canvas.width);
    const y = clampText(textAnchor.y + offset.y, outerHeight, canvas.height);

    const rect = canvas.getBoundingClientRect();
    const scale = rect.width / canvas.width;
    textInput.style.font = textFont(size);
    textInput.style.lineHeight = size * TEXT_LINE_HEIGHT + "px";
    textInput.style.color = withOpacity(color, pickedOpacity());
    textInput.style.caretColor = color;
    textInput.style.width = width + 4 + "px"; // Room for the caret
    textInput.style.height = height + "px";
    textInput.style.transform = `scale(${scale})`;
    textBox.style.width = width * scale + "px";
    textBox.style.height = height * scale + "px";
    textBox.style.left = x * scale + "px";
    textBox.style.top = y * scale + "px";
    textBox.style.transform = `translate(-50%, -50%) rotate(${textAngle}deg)`;

    const resizeCursors = ["ew", "nwse", "ns", "nesw"];
    const direction = ((Math.round(textAngle / 45) % 4) + 4) % 4;
    textBox.style.setProperty(
      "--resize-cursor",
      resizeCursors[direction] + "-resize"
    );
    textBox.style.setProperty(
      "--resize-cursor-vertical",
      resizeCursors[(direction + 2) % 4] + "-resize"
    );

    // The handles go below the text, or above it if there's no room. If there's
    // none there either they go inside, so they don't cover the bottom edge.
    const gap = 20;
    const halfWidth = textHandles.offsetWidth / 2 + gap;
    const halfHeight = textHandles.offsetHeight / 2 + gap;
    const distance = (outerHeight / 2) * scale + halfHeight;
    if (!textDrag) {
      if (y * scale + distance + halfHeight <= rect.height) {
        textHandlesSide = "below";
      } else if (y * scale - distance - halfHeight >= 0) {
        textHandlesSide = "above";
      } else {
        textHandlesSide = "inside";
      }
    }
    const handlesOffset = {
      below: distance,
      above: -distance,
      inside: distance - halfHeight * 2,
    };
    const handlesY = y * scale + handlesOffset[textHandlesSide];
    textHandles.style.left =
      Math.min(Math.max(x * scale, halfWidth), rect.width - halfWidth) + "px";
    textHandles.style.top =
      Math.min(Math.max(handlesY, halfHeight), rect.height - halfHeight) + "px";
    return { x, y, width, height, size, angle: textAngle };
  }

  // Puts the middle of the text somewhere, at an angle.
  function transformText(x, y, angle) {
    const { width, height, size } = layoutText();
    textAngle = angle;
    const offset = textOffset(width, height, size);
    textAnchor = { x: x - offset.x, y: y - offset.y };
    // The text may have been kept on the canvas, so follow where it ended up.
    const placed = layoutText();
    textAnchor = { x: placed.x - offset.x, y: placed.y - offset.y };
  }

  // Moves an edge of the text box outwards, and wraps the text to fit.
  // The opposite edge stays where it is.
  function resizeText(text, edge, distance) {
    const resize = (length, shortest, longest) =>
      Math.max(Math.min(length + distance, longest), shortest);
    let movedX = 0;
    let movedY = 0;
    if (edge.x) {
      const narrowest = Math.min(text.size * 1.5, text.width);
      const widest = canvas.width - TEXT_MARGIN * 2;
      textWidth = resize(text.width, narrowest, widest);
      movedX = edge.x < 0 ? text.width - textWidth : 0;
    } else {
      // Never shorter than the text inside it.
      const lines = textInput.value.split("\n").length;
      const shortest = lines * text.size * TEXT_LINE_HEIGHT;
      const tallest = canvas.height - TEXT_MARGIN * 2;
      textHeight = resize(text.height, shortest, tallest);
      movedY = edge.y < 0 ? text.height - textHeight : 0;
    }

    const angle = (text.angle * Math.PI) / 180;
    const offset = textOffset(text.width, text.height, text.size);
    textAnchor = {
      x: text.x - offset.x + movedX * Math.cos(angle) - movedY * Math.sin(angle),
      y: text.y - offset.y + movedX * Math.sin(angle) + movedY * Math.cos(angle),
    };
    wrapText();
    layoutText();
  }

  function startTextDrag(event) {
    if (locked || !textAnchor || textDrag || event.button !== 0) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    textDrag = {
      pointerId: event.pointerId,
      rotating: event.currentTarget === textRotateHandle,
      edge: textEdges.get(event.currentTarget),
      from: canvasPoint(event),
      text: layoutText(),
    };
  }

  function continueTextDrag(event) {
    if (!textDrag || event.pointerId !== textDrag.pointerId) {
      return;
    }
    const { rotating, edge, from, text } = textDrag;
    const to = canvasPoint(event);
    if (edge) {
      // Stop at the sides of the canvas, so the other edge isn't pushed away.
      const keepInside = (value, length) =>
        Math.min(Math.max(value, TEXT_MARGIN), length - TEXT_MARGIN);
      const x = keepInside(to.x, canvas.width) - from.x;
      const y = keepInside(to.y, canvas.height) - from.y;
      const angle = (text.angle * Math.PI) / 180;
      const across = x * Math.cos(angle) + y * Math.sin(angle);
      const down = y * Math.cos(angle) - x * Math.sin(angle);
      resizeText(text, edge, across * edge.x + down * edge.y);
      return;
    }
    if (!rotating) {
      transformText(
        text.x + to.x - from.x,
        text.y + to.y - from.y,
        text.angle
      );
      return;
    }
    const turned =
      Math.atan2(to.y - text.y, to.x - text.x) -
      Math.atan2(from.y - text.y, from.x - text.x);
    let angle = text.angle + (turned * 180) / Math.PI;
    const snapped = Math.round(angle / 45) * 45;
    if (Math.abs(angle - snapped) <= TEXT_SNAP) {
      angle = snapped;
    }
    transformText(text.x, text.y, angle);
  }

  function endTextDrag(event) {
    if (textDrag && event.pointerId === textDrag.pointerId) {
      textDrag = null;
      layoutText();
    }
  }

  function transformTextFromKey(event) {
    const moves = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const move = moves[event.key];
    if (!move || !textAnchor || textDrag) {
      return;
    }
    event.preventDefault();
    const text = layoutText();
    const { x, y, angle } = text;
    const edge = textEdges.get(event.currentTarget);
    if (edge) {
      resizeText(text, edge, (move[0] * edge.x + move[1] * edge.y) * 10);
    } else if (event.currentTarget === textRotateHandle) {
      transformText(x, y, angle + (move[0] + move[1]) * 5);
    } else {
      transformText(x + move[0] * 10, y + move[1] * 10, angle);
    }
  }

  function placeText(event) {
    if (justPicked) {
      justPicked = false;
      if (textAnchor) {
        textInput.focus();
      }
      return;
    }
    if (locked || tool !== "text") {
      return;
    }
    // Clicking away from the text finishes it.
    if (isTyping()) {
      commitText();
      return;
    }
    textAnchor = canvasPoint(event);
    textAngle = 0;
    textWidth = null;
    textHeight = null;
    textInput.value = "";
    wrappedText = "";
    addedBreaks = [];
    textBox.hidden = false;
    textHandles.hidden = false;
    statusEle.textContent = "Click outside the text when you're done.";
    updateControls();
    textInput.focus();
  }

  function typeText(event) {
    // Changing the text would interrupt keyboards that are still composing it.
    if (!event.isComposing) {
      wrapText();
    }
    updateControls();
  }

  // Makes the text being typed part of the drawing.
  function commitText() {
    if (!textAnchor) {
      return;
    }
    if (isTyping()) {
      wrapText();
      const step = {
        text: textInput.value,
        color,
        opacity: pickedOpacity(),
        ...layoutText(),
      };
      drawText(step);
      steps.push(step);
      undone = [];
      storeDraft();
      saveRecentColor(color);
    }
    textAnchor = null;
    textDrag = null;
    textBox.hidden = true;
    textHandles.hidden = true;
    textInput.value = "";
    statusEle.textContent = "";
    updateControls();
  }

  function redraw() {
    fillPaper();
    if (draft && !steps.includes(CLEAR)) {
      ctx.drawImage(draft, 0, 0);
    }
    for (const step of steps.slice(steps.lastIndexOf(CLEAR) + 1)) {
      if (step.spans) {
        drawFill(step);
      } else if (step.text) {
        drawText(step);
      } else {
        drawStroke(step);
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
    // The button next to the menu shows what was last picked from it.
    const usingMenuTool = ["brush", "bucket", "eraser"].includes(tool);
    if (usingMenuTool) {
      menuTool = tool === "brush" ? brush : tool;
    }
    for (const item of toolMenuItems) {
      const selected = item.value === menuTool;
      item.setAttribute("aria-pressed", selected);
      if (selected) {
        penButton.title = item.title;
        penButton.setAttribute("aria-label", item.title);
        penButton.firstElementChild.className =
          item.firstElementChild.className;
      }
    }
    penButton.setAttribute("aria-pressed", usingMenuTool);
    textButton.setAttribute("aria-pressed", tool === "text");
    pickerButton.setAttribute("aria-pressed", tool === "picker");

    // Show the brush at the size it will actually appear on the canvas.
    const scale = canvas.getBoundingClientRect().width / canvas.width;
    const shape = tool === "brush" ? brush : "pen";
    let width = brushWidth(shape, Number(sizeInput.value));
    if (shape === "diamond") {
      width /= Math.SQRT2; // It's a square turned on its corner
    }
    sizeDot.dataset.shape = shape;
    cursor.dataset.shape = shape;
    const dotSize = Math.max(width * scale, 1) + "px";
    const hasOpacity = tool !== "eraser" && tool !== "bucket";
    const shownColor =
      tool === "eraser"
        ? PAPER
        : withOpacity(color, hasOpacity ? pickedOpacity() : 1);
    opacityInput.disabled = !hasOpacity;
    sizeDot.style.width = `min(${dotSize}, 3.25rem)`;
    sizeDot.style.height = `min(${dotSize}, 3.25rem)`;
    sizeDot.style.backgroundColor = shownColor;

    // Text shows a letter instead, as big as there's room for.
    const isText =
      tool === "text" || (tool === "picker" && toolBeforePicker === "text");
    sizeDot.classList.toggle("letter", isText);
    sizeDot.textContent = isText ? "A" : "";
    if (isText) {
      sizeDot.style.width = "auto";
      sizeDot.style.height = "auto";
      sizeDot.style.backgroundColor = "transparent";
      sizeDot.style.color = shownColor;
      sizeDot.style.fontSize = `min(${textSize() * scale}px, 3.25rem)`;
    }
    canvas.style.cursor = tool === "text" ? "text" : "";
    layoutText();

    // The bucket and picker have no size, so they only show the color.
    const hasSize = tool !== "bucket" && tool !== "picker";
    const cursorSize = hasSize ? dotSize : "12px";
    cursor.style.width = cursorSize;
    cursor.style.height = cursorSize;
    cursor.style.backgroundColor = tool === "picker" ? color : shownColor;

    const busy = locked || stroke !== null;
    const blank = isBlank() && !isTyping();
    undoButton.disabled = busy || (steps.length === 0 && !isTyping());
    redoButton.disabled = busy || undone.length === 0 || isTyping();
    clearButton.disabled = busy || blank;
    saveButton.disabled = busy || blank;
    sendButton.disabled = busy || blank;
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

  function pickTool(newTool) {
    if (newTool === "picker") {
      if (tool === "picker") {
        newTool = toolBeforePicker; // Pressed again, so put it away
      } else {
        toolBeforePicker = tool === "eraser" ? "brush" : tool;
      }
    }
    // The picker can change the color of the text being typed.
    if (newTool !== "text" && newTool !== "picker") {
      commitText();
    }
    tool = newTool;
    updateControls();
  }

  function pickMenuTool(value) {
    if (value === "bucket" || value === "eraser") {
      pickTool(value);
    } else {
      brush = value;
      pickTool("brush");
    }
  }

  function showToolMenu(show) {
    // Don't leave the keyboard focus on something that's hidden.
    if (!show && toolMenu.contains(document.activeElement)) {
      toolMenuButton.focus();
    }
    toolMenu.hidden = !show;
    toolMenuButton.setAttribute("aria-expanded", show);
  }

  function canvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function canvasPixel(event) {
    const point = canvasPoint(event);
    return {
      x: Math.min(Math.max(Math.floor(point.x), 0), canvas.width - 1),
      y: Math.min(Math.max(Math.floor(point.y), 0), canvas.height - 1),
    };
  }

  function pickFromCanvas(event) {
    const { x, y } = canvasPixel(event);
    const pixel = ctx.getImageData(x, y, 1, 1).data;
    const channels = [...pixel.slice(0, 3)];
    pickHex(
      "#" + channels.map((c) => c.toString(16).padStart(2, "0")).join("")
    );
  }

  function continuePicking(event) {
    if (event.pointerId === pickerPointer) {
      pickFromCanvas(event);
    }
  }

  function endPicking(event) {
    if (event.pointerId !== pickerPointer) {
      return;
    }
    pickerPointer = null;
    if (tool === "picker") {
      justPicked = event.type === "pointerup";
      pickTool("picker");
      moveCursor(event);
    }
  }

  function fillArea(event) {
    const { x, y } = canvasPixel(event);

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

  function addPoints(events) {
    stroke.points.push(...events.map(canvasPoint));
    paintStroke();
    ctx.drawImage(beforeStroke.canvas, 0, 0);
    drawLayer(stroke.opacity);
  }

  function moveCursor(event) {
    // Fingers can't hover, and would cover it anyway.
    cursor.hidden = event.pointerType === "touch" || tool === "text";
    const point = canvasPoint(event);
    if (tool === "brush" && brush === "pixel") {
      const size = Number(sizeInput.value);
      point.x = snapToGrid(point.x, size);
      point.y = snapToGrid(point.y, size);
    }
    cursor.style.left = (point.x / canvas.width) * 100 + "%";
    cursor.style.top = (point.y / canvas.height) * 100 + "%";
  }

  function startStroke(event) {
    justPicked = false;
    // Text is placed on click instead, so phones open their keyboard.
    if (locked || stroke || event.button !== 0 || tool === "text") {
      return;
    }
    if (tool === "picker") {
      if (pickerPointer === null) {
        canvas.setPointerCapture(event.pointerId);
        pickerPointer = event.pointerId;
        pickFromCanvas(event);
      }
      return;
    }
    if (tool === "bucket") {
      fillArea(event);
      return;
    }
    canvas.setPointerCapture(event.pointerId);
    strokePointer = event.pointerId;
    stroke = {
      brush: tool === "eraser" ? "pen" : brush,
      color: tool === "eraser" ? PAPER : color,
      opacity: tool === "eraser" ? 1 : pickedOpacity(),
      size: Number(sizeInput.value),
      points: [canvasPoint(event)],
    };
    beforeStroke.drawImage(canvas, 0, 0);
    paintStroke = startPainting(stroke);
    if (tool !== "eraser") {
      saveRecentColor(color);
    }
    statusEle.textContent = "";
    addPoints([]);
    updateControls();
  }

  function continueStroke(event) {
    if (!stroke || event.pointerId !== strokePointer) {
      return;
    }
    const events = event.getCoalescedEvents?.() ?? [];
    addPoints(events.length > 0 ? events : [event]);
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
    commitText();
    moveStep(steps, undone);
  }

  function redo() {
    commitText();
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
    commitText();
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
    commitText();
    const url = URL.createObjectURL(await getImage());
    const link = document.createElement("a");
    link.href = url;
    link.download = `eribyte-drawing-${Date.now()}.png`;
    link.click();
  }

  async function sendDrawing() {
    commitText();
    locked = true;
    updateControls();
    statusEle.textContent = "Sending...";

    try {
      
      const form = new FormData();
      form.append("image", await getImage(), "drawing.png");
      const name = nameInput.value.trim();
      if (name) {
        form.append("name", name);
      }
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
  sizeInput.addEventListener("input", () => {
    if (textAnchor) {
      wrapText();
    }
    updateControls();
  });
  opacityInput.addEventListener("input", updateControls);
  penButton.addEventListener("click", () => {
    showToolMenu(false);
    pickMenuTool(menuTool);
  });
  toolMenuButton.addEventListener("click", () => showToolMenu(toolMenu.hidden));
  for (const item of toolMenuItems) {
    item.addEventListener("click", () => {
      showToolMenu(false);
      pickMenuTool(item.value);
    });
  }
  toolGroup.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      showToolMenu(false);
    }
  });
  toolGroup.addEventListener("focusout", (event) => {
    if (event.relatedTarget && !toolGroup.contains(event.relatedTarget)) {
      showToolMenu(false);
    }
  });
  document.addEventListener("pointerdown", (event) => {
    if (!toolGroup.contains(event.target)) {
      showToolMenu(false);
    }
  });
  textButton.addEventListener("click", () => pickTool("text"));
  pickerButton.addEventListener("click", () => pickTool("picker"));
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
  canvas.addEventListener("pointermove", continuePicking);
  canvas.addEventListener("pointerup", endPicking);
  canvas.addEventListener("pointercancel", endPicking);
  canvas.addEventListener("click", placeText);
  textInput.addEventListener("input", typeText);
  textInput.addEventListener("compositionend", typeText);
  for (const handle of [
    textMoveHandle,
    textRotateHandle,
    ...textEdges.keys(),
  ]) {
    // Keeps the text focused, so phones don't close their keyboard.
    handle.addEventListener("mousedown", (event) => event.preventDefault());
    handle.addEventListener("pointerdown", startTextDrag);
    handle.addEventListener("pointermove", continueTextDrag);
    handle.addEventListener("pointerup", endTextDrag);
    handle.addEventListener("pointercancel", endTextDrag);
    handle.addEventListener("keydown", transformTextFromKey);
  }
  for (const element of [textBox, textHandles]) {
    element.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        commitText();
      }
    });
  }
  window.addEventListener("pagehide", commitText);
  document.addEventListener("keydown", handleShortcut);
  window.addEventListener("resize", updateControls);

  fillPaper();
  renderRecentColors();
  updateControls();
  restoreDraft();
})();
