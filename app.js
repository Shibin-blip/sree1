(() => {
  "use strict";

  const RAMP = " .:-=+*#%@";
  const BACKGROUND = "#050514";
  const ROSE_HOLD = 2400;
  const ROSE_SCATTER = 1100;
  const IMAGE_ASSEMBLY = 2400;
  const MOBILE = window.matchMedia("(max-width: 600px)");

  const video = document.querySelector("#source");
  const roseImage = document.querySelector("#rose-source");
  const canvas = document.querySelector("#background");
  const context = canvas.getContext("2d", { alpha: false });
  const sample = document.createElement("canvas");
  const sampleContext = sample.getContext("2d", { willReadFrequently: true });

  let columns = 0, rows = 0, cellWidth = 0, cellHeight = 0, fontSize = 10;
  let fontFamily = "", videoFont = "", roseFont = "";
  let roseCells = [], roseScatter = [];
  let gatherStartX = new Float32Array(), gatherStartY = new Float32Array();
  let currentFrame = null, targetFrame = null;
  let averageBrightness = 0, hasBrightnessBaseline = false;
  let contrastLow = null, contrastHigh = null;
  let phase = "rose", phaseStartedAt = performance.now();
  let lastDraw = 0, lastVideoFrame = 0, randomSeed = 7;
  let animationStarted = false;
  const colorCache = new Map();

  function random() {
    randomSeed = (randomSeed * 1664525 + 1013904223) >>> 0;
    return randomSeed / 4294967296;
  }

  function percentile(histogram, count, fraction) {
    const target = Math.floor(count * fraction);
    let total = 0;
    for (let value = 0; value < histogram.length; value++) {
      total += histogram[value];
      if (total > target) return value;
    }
    return histogram.length - 1;
  }

  function colorForPixel(packed) {
    let color = colorCache.get(packed);
    if (!color) {
      color = `rgb(${packed >>> 16 & 255} ${packed >>> 8 & 255} ${packed & 255})`;
      colorCache.set(packed, color);
    }
    return color;
  }

  function buildRose() {
    if (!roseImage.complete || !roseImage.naturalWidth || !columns || !rows) return;
    const imageHeight = rows * 0.88;
    const imageWidth = imageHeight * roseImage.naturalWidth / roseImage.naturalHeight * cellHeight / cellWidth;
    const originX = (columns - imageWidth) / 2;
    const originY = (rows - imageHeight) / 2;
    sampleContext.clearRect(0, 0, columns, rows);
    sampleContext.drawImage(roseImage, originX, originY, imageWidth, imageHeight);
    const pixels = sampleContext.getImageData(0, 0, columns, rows).data;
    const centerX = canvas.width / 2, centerY = canvas.height / 2;
    roseCells = [];
    roseScatter = [];
    roseFont = `${fontSize}px ${fontFamily}`;

    for (let i = 0; i < columns * rows; i++) {
      const offset = i * 4;
      if (pixels[offset + 3] < 28) continue;
      const red = pixels[offset], green = pixels[offset + 1], blue = pixels[offset + 2];
      const gray = Math.round(red * 0.299 + green * 0.587 + blue * 0.114);
      const shade = Math.max(1, Math.min(RAMP.length - 1, Math.round(gray / 255 * (RAMP.length - 1))));
      const lift = value => Math.min(255, Math.round(value * 1.3 + 20));
      roseCells.push({
        character: RAMP[shade],
        color: `rgb(${lift(red)} ${lift(green)} ${lift(blue)})`,
        x: (i % columns) * cellWidth,
        y: Math.floor(i / columns) * cellHeight
      });
      const x = (i % columns) * cellWidth, y = Math.floor(i / columns) * cellHeight;
      const angle = Math.atan2(y - centerY, x - centerX) + (random() - 0.5) * 1.3;
      const distance = Math.max(canvas.width, canvas.height) * (0.2 + random() * 0.48);
      roseScatter.push({ x: Math.cos(angle) * distance, y: Math.sin(angle) * distance });
    }
  }

  function prepareGather() {
    if (!targetFrame) return;
    gatherStartX = new Float32Array(targetFrame.shades.length);
    gatherStartY = new Float32Array(targetFrame.shades.length);
    for (let i = 0; i < targetFrame.shades.length; i++) {
      gatherStartX[i] = random() * canvas.width;
      gatherStartY[i] = random() * canvas.height;
    }
  }

  function resizeGrid() {
    const videoWidth = video.videoWidth || 848;
    const videoHeight = video.videoHeight || 480;
    const isMobile = MOBILE.matches;
    fontSize = isMobile ? 8 : 10;
    const desired = Math.round(window.innerWidth / (isMobile ? 6.2 : 5.2));
    columns = isMobile
      ? Math.max(58, Math.min(105, desired))
      : Math.max(120, Math.min(220, desired));
    rows = Math.max(1, Math.round(columns * videoHeight / videoWidth * 0.5));

    fontFamily = getComputedStyle(document.documentElement).getPropertyValue("--mono").trim() || "monospace";
    context.font = `${fontSize}px ${fontFamily}`;
    videoFont = context.font;
    cellWidth = context.measureText("M").width;
    cellHeight = fontSize * 1.2;
    canvas.width = Math.ceil(columns * cellWidth);
    canvas.height = Math.ceil(rows * cellHeight);
    sample.width = columns;
    sample.height = rows;
    colorCache.clear();
    currentFrame = null;
    targetFrame = null;
    contrastLow = contrastHigh = null;
    hasBrightnessBaseline = false;

    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth) {
      try {
        targetFrame = readVideoGrid();
        currentFrame = targetFrame;
      } catch (error) {
        console.warn("Waiting for the video frame before drawing.", error);
      }
    }
    buildRose();
    if (phase === "assemble") prepareGather();
  }

  function readVideoGrid() {
    if (!video.videoWidth || !video.videoHeight) return currentFrame;
    sampleContext.drawImage(video, 0, 0, video.videoWidth, video.videoHeight, 0, 0, columns, rows);
    const pixels = sampleContext.getImageData(0, 0, columns, rows).data;
    const grayscale = new Uint8Array(columns * rows);
    const colors = new Uint32Array(columns * rows);
    const histogram = new Uint32Array(256);
    let visiblePixels = 0, brightness = 0;

    for (let i = 0; i < grayscale.length; i++) {
      const offset = i * 4;
      const red = pixels[offset], green = pixels[offset + 1], blue = pixels[offset + 2];
      const gray = Math.round(red * 0.299 + green * 0.587 + blue * 0.114);
      grayscale[i] = gray;
      colors[i] = red << 16 | green << 8 | blue;
      brightness += gray;
      if (gray > 12) { histogram[gray]++; visiblePixels++; }
    }
    brightness /= grayscale.length;
    const isDark = hasBrightnessBaseline && brightness < averageBrightness * 0.4;
    if (isDark && currentFrame) return currentFrame;
    averageBrightness = hasBrightnessBaseline ? averageBrightness * 0.95 + brightness * 0.05 : brightness;
    hasBrightnessBaseline = true;
    if (contrastLow === null && visiblePixels) {
      contrastLow = percentile(histogram, visiblePixels, 0.02);
      contrastHigh = percentile(histogram, visiblePixels, 0.96);
    }
    const low = contrastLow ?? 0, high = contrastHigh ?? 255;
    const shades = new Uint8Array(grayscale.length);
    for (let i = 0; i < shades.length; i++) {
      const shade = Math.max(0, Math.min(RAMP.length - 1,
        Math.round((grayscale[i] - low) / Math.max(high - low, 1) * (RAMP.length - 1))));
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
    clearCanvas(); context.font = roseFont; context.textBaseline = "top";
    for (const cell of roseCells) { context.fillStyle = cell.color; context.fillText(cell.character, cell.x, cell.y); }
  }
  function drawScatteringRose(progress) {
    clearCanvas();
    const eased = progress * progress * (3 - 2 * progress);
    context.font = roseFont; context.textBaseline = "top";
    for (let i = 0; i < roseCells.length; i++) {
      const cell = roseCells[i], scatter = roseScatter[i];
      context.globalAlpha = 1 - eased;
      context.fillStyle = cell.color;
      context.fillText(cell.character, cell.x + scatter.x * eased, cell.y + scatter.y * eased);
    }
    context.globalAlpha = 1;
  }
  function drawVideoGrid(frame) {
    if (!frame) return;
    clearCanvas(); context.font = videoFont; context.textBaseline = "top";
    for (let i = 0; i < frame.shades.length; i++) {
      const shade = frame.shades[i];
      if (!shade) continue;
      context.fillStyle = colorForPixel(frame.colors[i]);
      context.fillText(RAMP[shade], (i % columns) * cellWidth, Math.floor(i / columns) * cellHeight);
    }
  }
  function drawAssemblingImage(progress) {
    if (!targetFrame) { drawRose(); return; }
    clearCanvas();
    const eased = 1 - (1 - progress) ** 3;
    context.font = videoFont; context.textBaseline = "top";
    context.globalAlpha = 0.35 + progress * 0.65;
    for (let i = 0; i < targetFrame.shades.length; i++) {
      const shade = targetFrame.shades[i];
      if (!shade) continue;
      context.fillStyle = colorForPixel(targetFrame.colors[i]);
      const targetX = (i % columns) * cellWidth, targetY = Math.floor(i / columns) * cellHeight;
      context.fillText(RAMP[shade], gatherStartX[i] + (targetX - gatherStartX[i]) * eased,
        gatherStartY[i] + (targetY - gatherStartY[i]) * eased);
    }
    context.globalAlpha = 1;
  }

  function animate(now) {
    requestAnimationFrame(animate);
    if (document.hidden || now - lastDraw < (MOBILE.matches ? 50 : 33)) return;
    lastDraw = now;
    if (phase === "rose") {
      drawRose();
      if (targetFrame && now - phaseStartedAt >= ROSE_HOLD) {
        phase = "scatter"; phaseStartedAt = now;
      }
    } else if (phase === "scatter") {
      const progress = Math.min(1, (now - phaseStartedAt) / ROSE_SCATTER);
      drawScatteringRose(progress);
      if (progress >= 1) { phase = "assemble"; phaseStartedAt = now; prepareGather(); }
    } else if (phase === "assemble") {
      const progress = Math.min(1, (now - phaseStartedAt) / IMAGE_ASSEMBLY);
      drawAssemblingImage(progress);
      if (progress >= 1) {
        phase = "video"; phaseStartedAt = now; video.currentTime = 0;
        const playPromise = video.play();
        if (playPromise) playPromise.catch(error => console.warn("Video playback was blocked:", error));
      }
    } else if (phase === "video" && now - lastVideoFrame >= (MOBILE.matches ? 1000 / 12 : 1000 / 20)) {
      lastVideoFrame = now;
      try { drawVideoGrid(readVideoGrid()); }
      catch (error) { console.warn("Could not read video frame:", error); }
    }
  }

  video.addEventListener("loadedmetadata", resizeGrid);
  roseImage.addEventListener("load", buildRose);
  roseImage.addEventListener("error", () => console.error("The rose illustration could not be loaded."));
  video.addEventListener("loadeddata", () => {
    try {
      targetFrame = readVideoGrid();
      currentFrame = targetFrame;
      if (!animationStarted) {
        animationStarted = true;
        video.pause();
        requestAnimationFrame(animate);
      }
    } catch (error) { console.error("Could not prepare the first video frame:", error); }
  });
  video.addEventListener("error", () => console.error("The ASCII background video could not be loaded."));
  window.addEventListener("resize", resizeGrid, { passive: true });
  window.addEventListener("orientationchange", () => setTimeout(resizeGrid, 150), { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && phase === "video" && video.paused) {
      const playPromise = video.play();
      if (playPromise) playPromise.catch(() => {});
    }
  });

  resizeGrid();
  // Start the animation loop once the video has supplied a usable frame.
  // A fallback keeps the rose visible if the video takes longer to load.
  requestAnimationFrame(function waitForVideo() {
    if (animationStarted) return;
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth) {
      try {
        targetFrame = readVideoGrid(); currentFrame = targetFrame;
        animationStarted = true; video.pause(); requestAnimationFrame(animate);
      } catch (_) { requestAnimationFrame(waitForVideo); }
    } else {
      drawRose();
      requestAnimationFrame(waitForVideo);
    }
  });
})();
