```javascript
(() => {
  "use strict";

  const RAMP = " .:-=+*#%@";
  const BACKGROUND = "#050514";

  const ROSE_HOLD = 2400;
  const ROSE_SCATTER = 1100;
  const IMAGE_ASSEMBLY = 2400;

  const video = document.querySelector("#source");
  const roseImage = document.querySelector("#rose-source");
  const canvas = document.querySelector("#background");

  if (!video || !roseImage || !canvas) {
    console.error("Required HTML elements are missing.");
    return;
  }

  const context = canvas.getContext("2d", { alpha: false });
  const sample = document.createElement("canvas");
  const sampleContext = sample.getContext("2d", {
    willReadFrequently: true
  });

  if (!context || !sampleContext) return;

  let FONT_SIZE = 9;
  let columns = 0;
  let rows = 0;
  let cellWidth = 0;
  let cellHeight = 0;

  let fontFamily = "";
  let videoFont = "";
  let roseFont = "";

  let roseCells = [];
  let roseScatter = [];

  let gatherStartX = new Float32Array();
  let gatherStartY = new Float32Array();

  let currentFrame = null;
  let targetFrame = null;

  let averageBrightness = 0;
  let hasBrightnessBaseline = false;

  let contrastLow = null;
  let contrastHigh = null;

  let phase = "rose";
  let phaseStartedAt = performance.now();

  let lastVideoFrame = 0;
  let randomSeed = 7;

  let animationId = 0;
  let resizeTimer = 0;

  const colorCache = new Map();

  function random() {
    randomSeed = (randomSeed * 1664525 + 1013904223) >>> 0;
    return randomSeed / 4294967296;
  }

  function percentile(histogram, count, fraction) {
    const target = Math.floor(count * fraction);
    let accumulated = 0;

    for (let value = 0; value < histogram.length; value++) {
      accumulated += histogram[value];

      if (accumulated > target) return value;
    }

    return histogram.length - 1;
  }

  function colorForPixel(packed) {
    let color = colorCache.get(packed);

    if (!color) {
      const red = (packed >>> 16) & 255;
      const green = (packed >>> 8) & 255;
      const blue = packed & 255;

      color = `rgb(${red} ${green} ${blue})`;
      colorCache.set(packed, color);
    }

    return color;
  }

  function buildRose() {
    if (!roseImage.complete || !roseImage.naturalWidth) return;

    const imageHeight = rows * 0.88;

    const imageWidth =
      imageHeight *
      roseImage.naturalWidth /
      roseImage.naturalHeight *
      cellHeight /
      cellWidth;

    const originX = (columns - imageWidth) / 2;
    const originY = (rows - imageHeight) / 2;

    sampleContext.clearRect(0, 0, columns, rows);

    sampleContext.drawImage(
      roseImage,
      originX,
      originY,
      imageWidth,
      imageHeight
    );

    const pixels = sampleContext.getImageData(
      0, 0, columns, rows
    ).data;

    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;

    roseCells = [];
    roseScatter = [];

    roseFont = `${FONT_SIZE}px ${fontFamily}`;

    for (let i = 0; i < columns * rows; i++) {
      const offset = i * 4;
      const alpha = pixels[offset + 3];

      if (alpha < 28) continue;

      const red = pixels[offset];
      const green = pixels[offset + 1];
      const blue = pixels[offset + 2];

      const gray = Math.round(
        red * 0.299 +
        green * 0.587 +
        blue * 0.114
      );

      const shade = Math.max(
        1,
        Math.min(
          RAMP.length - 1,
          Math.round(gray / 255 * (RAMP.length - 1))
        )
      );

      const x = (i % columns) * cellWidth;
      const y = Math.floor(i / columns) * cellHeight;

      const lift = value =>
        Math.min(255, Math.round(value * 1.3 + 20));

      const color = `rgb(
        ${lift(red)}
        ${lift(green)}
        ${lift(blue)}
      )`;

      roseCells.push({
        character: RAMP[shade],
        color,
        x,
        y
      });

      const angle =
        Math.atan2(y - centerY, x - centerX) +
        (random() - 0.5) * 1.3;

      const distance =
        Math.max(canvas.width, canvas.height) *
        (0.2 + random() * 0.48);

      roseScatter.push({
        x: Math.cos(angle) * distance,
        y: Math.sin(angle) * distance
      });
    }
  }

  function prepareGather() {
    if (!targetFrame) return;

    gatherStartX = new Float32Array(
      targetFrame.shades.length
    );

    gatherStartY = new Float32Array(
      targetFrame.shades.length
    );

    for (let i = 0; i < targetFrame.shades.length; i++) {
      gatherStartX[i] = random() * canvas.width;
      gatherStartY[i] = random() * canvas.height;
    }
  }

  // RESPONSIVE GRID

  function resizeGrid() {
    const videoWidth = video.videoWidth || 848;
    const videoHeight = video.videoHeight || 480;

    const viewportWidth = window.innerWidth || 360;
    const isMobile = viewportWidth <= 600;

    columns = Math.max(
      isMobile ? 64 : 100,
      Math.min(
        isMobile ? 112 : 190,
        Math.round(viewportWidth / (isMobile ? 3.7 : 5.2))
      )
    );

    rows = Math.max(
      1,
      Math.round(
        columns * videoHeight / videoWidth * 0.5
      )
    );

    FONT_SIZE = isMobile ? 8 : 10;

    fontFamily =
      getComputedStyle(document.documentElement)
        .getPropertyValue("--mono").trim() ||
      "monospace";

    const font = `${FONT_SIZE}px ${fontFamily}`;

    context.font = font;

    videoFont = font;

    cellWidth = Math.max(
      1,
      context.measureText("M").width
    );

    cellHeight = FONT_SIZE * 1.2;

    canvas.width = Math.ceil(columns * cellWidth);
    canvas.height = Math.ceil(rows * cellHeight);

    canvas.style.width = "100%";
    canvas.style.maxWidth = "100vw";
    canvas.style.height = "auto";
    canvas.style.display = "block";

    sample.width = columns;
    sample.height = rows;

    currentFrame = null;

    if (
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      video.videoWidth > 0
    ) {
      contrastLow = null;
      contrastHigh = null;
      hasBrightnessBaseline = false;

      targetFrame = readVideoGrid();
      currentFrame = targetFrame;
    }

    buildRose();

    if (phase === "assemble") {
      prepareGather();
    }
  }

  function scheduleResize() {
    clearTimeout(resizeTimer);

    resizeTimer = setTimeout(resizeGrid, 120);
  }

  // READ VIDEO

  function readVideoGrid() {
    if (
      !video.videoWidth ||
      !video.videoHeight ||
      video.readyState < HTMLMediaElement
