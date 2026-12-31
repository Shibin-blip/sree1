(() => {
  "use strict";

  const RAMP = " .:-=+*#%@";
  const FONT_SIZE = 11;
  const BACKGROUND = "#050514";
  const ROSE_HOLD = 2400;
  const ROSE_SCATTER = 1100;
  const IMAGE_ASSEMBLY = 2400;
  const video = document.querySelector("#source");
  const roseImage = document.querySelector("#rose-source");
  const canvas = document.querySelector("#background");
  const context = canvas.getContext("2d", { alpha: false });
  const sample = document.createElement("canvas");
  const sampleContext = sample.getContext("2d", { willReadFrequently: true });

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
  const colorCache = new Map();

  function random() {
    randomSeed = (randomSeed * 1664525 + 1013904223) >>> 0;
    return randomSeed / 4294967296;
  }

  function percentile(histogram, count, fraction) {
    const target = Math.floor(count * fraction);
    let accumulated = 0;
    for (let value = 0; value < histogram.length; value += 1) {
      accumulated += histogram[value];
      if (accumulated > target) return value;
    }
    return histogram.length - 1;
  }

  function colorForPixel(packed) {
    let color = colorCache.get(packed);
    if (!color) {
      const red = packed >>> 16 & 255;
      const green = packed >>> 8 & 255;
      const blue = packed & 255;
      color = `rgb(${red} ${green} ${blue})`;
      colorCache.set(packed, color);
    }
    return color;
  }

  function buildRose() {
    if (!roseImage.complete || !roseImage.naturalWidth) return;
    const imageHeight = rows * 0.88;
    const imageWidth = imageHeight * roseImage.naturalWidth / roseImage.naturalHeight * cellHeight / cellWidth;
    const originX = (columns - imageWidth) / 2;
    const originY = (rows - imageHeight) / 2;
    sampleContext.clearRect(0, 0, columns, rows);
    sampleContext.drawImage(roseImage, originX, originY, imageWidth, imageHeight);
    const pixels = sampleContext.getImageData(0, 0, columns, rows).data;
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    roseCells = [];
    roseScatter = [];
    roseFont = `${FONT_SIZE}px ${fontFamily}`;

    for (let i = 0; i < columns * rows; i += 1) {
      const offset = i * 4;
      const alpha = pixels[offset + 3];
      if (alpha < 28) continue;
      const red = pixels[offset];
      const green = pixels[offset + 1];
      const blue = pixels[offset + 2];
      const gray = Math.round(red * 0.299 + green * 0.587 + blue * 0.114);
      const shade = Math.max(1, Math.min(RAMP.length - 1, Math.round(gray / 255 * (RAMP.length - 1))));
      const x = (i % columns) * cellWidth;
      const y = Math.floor(i / columns) * cellHeight;
      const lift = (value) => Math.min(255, Math.round(value * 1.3 + 20));
      const color = `rgb(${lift(red)} ${lift(green)} ${lift(blue)})`;
        roseCells.push({
          character: RAMP[shade],
          color,
          x,
          y
        });
      const angle = Math.atan2(y - centerY, x - centerX) + (random() - 0.5) * 1.3;
      const distance = Math.max(canvas.width, canvas.height) * (0.2 + random() * 0.48);
      roseScatter.push({ x: Math.cos(angle) * distance, y: Math.sin(angle) * distance });
    }
  }

  function prepareGather() {
    if (!targetFrame) return;
    gatherStartX = new Float32Array(targetFrame.shades.length);
    gatherStartY = new Float32Array(targetFrame.shades.length);
    for (let i = 0; i < targetFrame.shades.length; i += 1) {
      gatherStartX[i] = random() * canvas.width;
      gatherStartY[i] = random() * canvas.height;
    }
  }

  function resizeGrid() {
    const videoWidth = video.videoWidth || 848;
    const videoHeight = video.videoHeight || 480;
    columns = Math.max(120, Math.min(280, Math.round(window.innerWidth / 5.2)));
    rows = Math.max(1, Math.round(columns * videoHeight / videoWidth * 0.5));

    const font = `${FONT_SIZE}px ${getComputedStyle(document.documentElement).getPropertyValue("--mono")}`;
    fontFamily = getComputedStyle(document.documentElement).getPropertyValue("--mono");
    context.font = font;
    videoFont = font;
    cellWidth = context.measureText("M").width;
    cellHeight = FONT_SIZE * 1.2;
    canvas.width = Math.ceil(columns * cellWidth);
    canvas.height = Math.ceil(rows * cellHeight);
    sample.width = columns;
    sample.height = rows;
    currentFrame = null;

    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      contrastLow = null;
      contrastHigh = null;
      hasBrightnessBaseline = false;
      targetFrame = readVideoGrid();
      currentFrame = targetFrame;
    }
    buildRose();
    if (phase === "assemble") prepareGather();
  }

  function readVideoGrid() {
    sampleContext.drawImage(video, 0, 0, video.videoWidth, video.videoHeight, 0, 0, columns, rows);
    const frame = sampleContext.getImageData(0, 0, columns, rows);
    const grayscale = new Uint8Array(columns * rows);
    const colors = new Uint32Array(columns * rows);
    const histogram = new Uint32Array(256);
    let visiblePixels = 0;
    let brightness = 0;

    for (let i = 0; i < grayscale.length; i += 1) {
      const offset = i * 4;
      const red = frame.data[offset];
      const green = frame.data[offset + 1];
      const blue = frame.data[offset + 2];
      const gray = Math.round(red * 0.299 + green * 0.587 + blue * 0.114);
      grayscale[i] = gray;
      colors[i] = red << 16 | green << 8 | blue;
      brightness += gray;
      if (gray > 12) {
        histogram[gray] += 1;
        visiblePixels += 1;
      }
    }

    brightness /= grayscale.length;
    const isDark = hasBrightnessBaseline && brightness < averageBrightness * 0.4;
    if (isDark && currentFrame) return currentFrame;

    if (!isDark) {
      averageBrightness = hasBrightnessBaseline ? averageBrightness * 0.95 + brightness * 0.05 : brightness;
      hasBrightnessBaseline = true;
    }
    if (contrastLow === null && visiblePixels > 0) {
      contrastLow = percentile(histogram, visiblePixels, 0.02);
      contrastHigh = percentile(histogram, visiblePixels, 0.96);
    }

    const shades = new Uint8Array(grayscale.length);
    for (let i = 0; i < shades.length; i += 1) {
      const shade = Math.max(0, Math.min(RAMP.length - 1, Math.round((grayscale[i] - contrastLow) / Math.max(contrastHigh - contrastLow, 1) * (RAMP.length - 1))));
      shades[i] = shade;
      const gain = 0.8 + shade / (RAMP.length - 1) * 0.4;
      const red = Math.min(255, Math.round((colors[i] >>> 16 & 255) * gain / 8) * 8);
      const green = Math.min(255, Math.round((colors[i] >>> 8 & 255) * gain / 8) * 8);
      const blue = Math.min(255, Math.round((colors[i] & 255) * gain / 8) * 8);
      colors[i] = red << 16 | green << 8 | blue;
    }
    currentFrame = { shades, colors };
    return currentFrame;
  }

  function clearCanvas() {
    context.globalAlpha = 1;
    context.fillStyle = BACKGROUND;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }

  function drawRose() {
    clearCanvas();
    context.font = roseFont;
    context.textBaseline = "top";
    for (const cell of roseCells) {
      context.fillStyle = cell.color;
      context.fillText(cell.character, cell.x, cell.y);
    }
  }

  function drawScatteringRose(progress) {
    clearCanvas();
    const eased = progress * progress * (3 - 2 * progress);
    context.font = roseFont;
    context.textBaseline = "top";
    for (let i = 0; i < roseCells.length; i += 1) {
      const cell = roseCells[i];
      const scatter = roseScatter[i];
      context.globalAlpha = 1 - eased;
      context.fillStyle = cell.color;
      context.fillText(cell.character, cell.x + scatter.x * eased, cell.y + scatter.y * eased);
    }
    context.globalAlpha = 1;
  }

  function drawVideoGrid(frame) {
    clearCanvas();
    context.font = videoFont;
    context.textBaseline = "top";
    for (let i = 0; i < frame.shades.length; i += 1) {
      const shade = frame.shades[i];
      if (shade === 0) continue;
      context.fillStyle = colorForPixel(frame.colors[i]);
      context.fillText(RAMP[shade], (i % columns) * cellWidth, Math.floor(i / columns) * cellHeight);
    }
  }

  function drawAssemblingImage(progress) {
    if (!targetFrame) {
      drawRose();
      return;
    }
    clearCanvas();
    const eased = 1 - (1 - progress) ** 3;
    context.font = videoFont;
    context.textBaseline = "top";
    context.globalAlpha = 0.35 + progress * 0.65;

    for (let i = 0; i < targetFrame.shades.length; i += 1) {
      const shade = targetFrame.shades[i];
      if (shade === 0) continue;
      context.fillStyle = colorForPixel(targetFrame.colors[i]);
      const targetX = (i % columns) * cellWidth;
      const targetY = Math.floor(i / columns) * cellHeight;
      const x = gatherStartX[i] + (targetX - gatherStartX[i]) * eased;
      const y = gatherStartY[i] + (targetY - gatherStartY[i]) * eased;
      context.fillText(RAMP[shade], x, y);
    }
    context.globalAlpha = 1;
  }

  function animate(now) {
    if (phase === "rose") {
      drawRose();
      if (targetFrame && now - phaseStartedAt >= ROSE_HOLD) {
        phase = "scatter";
        phaseStartedAt = now;
      }
    } else if (phase === "scatter") {
      const progress = Math.min(1, (now - phaseStartedAt) / ROSE_SCATTER);
      drawScatteringRose(progress);
      if (progress === 1) {
        phase = "assemble";
        phaseStartedAt = now;
        prepareGather();
      }
    } else if (phase === "assemble") {
      const progress = Math.min(1, (now - phaseStartedAt) / IMAGE_ASSEMBLY);
      drawAssemblingImage(progress);
      if (progress === 1) {
        phase = "video";
        phaseStartedAt = now;
        video.currentTime = 0;
        video.play().catch((error) => console.error("Background video playback failed:", error));
      }
    } else if (phase === "video" && now - lastVideoFrame >= 1000 / 24) {
      lastVideoFrame = now;
      drawVideoGrid(readVideoGrid());
    }

    requestAnimationFrame(animate);
  }

  video.addEventListener("loadedmetadata", resizeGrid);
  roseImage.addEventListener("load", buildRose);
  roseImage.addEventListener("error", () => console.error("The rose illustration could not be loaded."));
  video.addEventListener("loadeddata", () => {
    video.pause();
    targetFrame = readVideoGrid();
    currentFrame = targetFrame;
  });
  video.addEventListener("error", () => console.error("The ASCII background video could not be loaded."));
  window.addEventListener("resize", resizeGrid);

  resizeGrid();
  requestAnimationFrame(animate);
})();
