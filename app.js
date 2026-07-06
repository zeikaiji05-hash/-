const viewport = document.querySelector("#viewport");
const contentLayer = document.querySelector("#contentLayer");
const selectionBox = document.querySelector("#selectionBox");
const dropHint = document.querySelector("#dropHint");
const fileInput = document.querySelector("#fileInput");
const importButton = document.querySelector("#importButton");
const textButton = document.querySelector("#textButton");
const arrangeButton = document.querySelector("#arrangeButton");
const toggleMetaButton = document.querySelector("#toggleMetaButton");
const fitButton = document.querySelector("#fitButton");
const clearButton = document.querySelector("#clearButton");

const state = {
  items: [],
  selectedIds: new Set(),
  panX: 0,
  panY: 0,
  zoom: 1,
  nextId: 1,
  activeVideo: null,
  history: [],
  clipboard: [],
  metaHidden: false,
};

const dragThreshold = 5;
const minZoom = 0.12;
const maxZoom = 5;
const defaultWidth = 260;
const arrangeGap = 28;
const maxHistory = 80;
const defaultTextFontSize = 15;
const minTextFontSize = 9;
const maxTextFontSize = 160;

let pointerMode = null;
let dragSession = null;

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function applyViewTransform() {
  contentLayer.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
}

function updateEmptyState() {
  dropHint.classList.toggle("is-hidden", state.items.length > 0);
}

function updateMetaVisibility() {
  document.body.classList.toggle("meta-hidden", state.metaHidden);
  toggleMetaButton.textContent = state.metaHidden ? "显示信息" : "隐藏信息";
}

function viewportPoint(clientX, clientY) {
  const rect = viewport.getBoundingClientRect();
  return {
    x: clientX - rect.left,
    y: clientY - rect.top,
  };
}

function screenToWorld(clientX, clientY) {
  const point = viewportPoint(clientX, clientY);
  return {
    x: (point.x - state.panX) / state.zoom,
    y: (point.y - state.panY) / state.zoom,
  };
}

function getItemHeight(item) {
  return item.element.offsetHeight || item.height || item.width * 0.62;
}

function setCardPosition(item) {
  item.element.style.left = `${item.x}px`;
  item.element.style.top = `${item.y}px`;
  item.element.style.width = `${item.width}px`;
  if (item.kind === "text" && item.height) {
    item.element.style.height = `${item.height}px`;
  }
}

function snapshotItems(items = state.items) {
  return items.map((item) => ({
    id: item.id,
    x: item.x,
    y: item.y,
    width: item.width,
    height: item.kind === "text" ? item.height : null,
    fontSize: item.kind === "text" ? item.fontSize : null,
    text: item.kind === "text" ? item.textBody.textContent : null,
  }));
}

function pushHistory(action) {
  state.history.push(action);
  if (state.history.length > maxHistory) {
    state.history.shift();
  }
}

function restoreSnapshots(snapshots) {
  snapshots.forEach((snapshot) => {
    const item = state.items.find((candidate) => candidate.id === snapshot.id);
    if (!item) {
      return;
    }

    item.x = snapshot.x;
    item.y = snapshot.y;
    item.width = snapshot.width;
    if (item.kind === "text" && snapshot.height !== null) {
      item.height = snapshot.height;
    }
    if (item.kind === "text" && snapshot.fontSize !== null) {
      item.fontSize = snapshot.fontSize;
      item.textBody.style.fontSize = `${item.fontSize}px`;
    }
    if (item.kind === "text" && snapshot.text !== null) {
      item.textBody.textContent = snapshot.text;
    }
    setCardPosition(item);
    if (item.kind === "text") {
      fitTextToBox(item);
    }
  });
}

function fitTextToBox(item) {
  if (item.kind !== "text" || item.textBody.isContentEditable) {
    return;
  }

  const box = item.textBody;
  const availableWidth = Math.max(20, box.clientWidth);
  const availableHeight = Math.max(20, box.clientHeight);
  let low = minTextFontSize;
  let high = maxTextFontSize;
  let best = low;

  box.style.fontSize = `${low}px`;

  for (let i = 0; i < 12; i += 1) {
    const mid = (low + high) / 2;
    box.style.fontSize = `${mid}px`;
    const fits = box.scrollWidth <= availableWidth + 1 && box.scrollHeight <= availableHeight + 1;

    if (fits) {
      best = mid;
      low = mid;
    } else {
      high = mid;
    }
  }

  item.fontSize = best;
  box.style.fontSize = `${best}px`;
}

function undoLastAction() {
  const action = state.history.pop();
  if (!action) {
    return;
  }

  if (action.type === "move" || action.type === "arrange" || action.type === "edit-text") {
    restoreSnapshots(action.before);
    return;
  }

  if (action.type === "delete") {
    restoreDeletedItem(action.item, action.index);
  }
}

function syncSelectionClasses() {
  state.items.forEach((item) => {
    item.element.classList.toggle("is-selected", state.selectedIds.has(item.id));
  });
}

function clearSelection() {
  state.selectedIds.clear();
  syncSelectionClasses();
}

function selectOnly(item) {
  state.selectedIds.clear();
  state.selectedIds.add(item.id);
  syncSelectionClasses();
}

function setSelectionFromScreenRect(rect) {
  state.selectedIds.clear();

  state.items.forEach((item) => {
    const itemRect = item.element.getBoundingClientRect();
    const intersects = !(
      itemRect.right < rect.left ||
      itemRect.left > rect.right ||
      itemRect.bottom < rect.top ||
      itemRect.top > rect.bottom
    );

    if (intersects) {
      state.selectedIds.add(item.id);
    }
  });

  syncSelectionClasses();
}

function pauseAllExcept(exceptVideo = null) {
  state.items.forEach((item) => {
    if (item.kind === "video" && item.video !== exceptVideo) {
      item.video.pause();
      item.element.classList.remove("is-playing");
    }
  });
}

function togglePlayback(item) {
  if (item.kind !== "video") {
    selectOnly(item);
    return;
  }

  const video = item.video;

  if (!video.paused) {
    video.pause();
    item.element.classList.remove("is-playing");
    if (state.activeVideo === video) {
      state.activeVideo = null;
    }
    return;
  }

  pauseAllExcept(video);
  video.loop = true;
  video.play().then(() => {
    item.element.classList.add("is-playing");
    state.activeVideo = video;
  }).catch(() => {
    item.element.classList.remove("is-playing");
  });
}

function setSoundButtonState(button, video) {
  button.title = video.muted ? "开启声音" : "关闭声音";
  button.setAttribute("aria-label", button.title);
  button.innerHTML = video.muted ? mutedSpeakerIcon() : speakerIcon();
}

function mutedSpeakerIcon() {
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"></path><path d="m17 9 4 4m0-4-4 4"></path></svg>';
}

function speakerIcon() {
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"></path><path d="M16 8.5a5 5 0 0 1 0 7"></path><path d="M18.5 6a8.5 8.5 0 0 1 0 12"></path></svg>';
}

function setProgressValue(progress, video) {
  if (!Number.isFinite(video.duration) || video.duration <= 0) {
    progress.value = "0";
    return;
  }

  progress.value = String(Math.round((video.currentTime / video.duration) * 1000));
}

function removeItem(item) {
  const index = state.items.indexOf(item);
  if (item.kind === "text") {
    pushHistory({
      type: "delete",
      item: serializeTextItem(item),
      index,
    });
  }

  if (item.kind === "video" && state.activeVideo === item.video) {
    state.activeVideo = null;
  }

  if (item.kind === "video") {
    item.video.pause();
  }

  if (item.objectUrl) {
    URL.revokeObjectURL(item.objectUrl);
  }
  item.element.remove();
  state.items = state.items.filter((candidate) => candidate !== item);
  state.selectedIds.delete(item.id);
  updateEmptyState();
  syncSelectionClasses();
}

function serializeTextItem(item) {
  return {
    id: item.id,
    kind: "text",
    x: item.x,
    y: item.y,
    width: item.width,
    height: item.height,
    fontSize: item.fontSize,
    text: item.textBody.textContent,
  };
}

function restoreDeletedItem(serialized, index) {
  if (serialized.kind !== "text") {
    return;
  }

  createTextCard({
    id: serialized.id,
    x: serialized.x,
    y: serialized.y,
    width: serialized.width,
    height: serialized.height,
    fontSize: serialized.fontSize,
    text: serialized.text,
    index,
    skipHistory: true,
  });
}

function getFileKind(file) {
  if (file.type.startsWith("video/")) {
    return "video";
  }

  if (file.type.startsWith("image/")) {
    return "image";
  }

  return null;
}

function createMediaCard(file, index, options = {}) {
  const kind = getFileKind(file);
  if (!kind) {
    return;
  }

  const objectUrl = URL.createObjectURL(file);
  const rect = viewport.getBoundingClientRect();
  const start = screenToWorld(
    rect.left + viewport.clientWidth / 2,
    rect.top + viewport.clientHeight / 2,
  );

  const item = {
    id: state.nextId++,
    kind,
    file,
    objectUrl,
    x: options.x ?? start.x + index * 34,
    y: options.y ?? start.y + index * 34,
    width: options.width ?? defaultWidth,
    height: defaultWidth * 0.62 + 34,
    element: null,
    video: null,
  };

  const card = document.createElement("article");
  card.className = "video-card";
  card.dataset.id = String(item.id);

  const wrap = document.createElement("div");
  wrap.className = "video-wrap";

  const media = document.createElement(kind === "video" ? "video" : "img");
  media.src = objectUrl;

  if (kind === "video") {
    media.preload = "metadata";
    media.loop = true;
    media.muted = true;
    media.playsInline = true;
    item.video = media;
  } else {
    media.alt = file.name;
    media.draggable = false;
  }

  const meta = document.createElement("div");
  meta.className = "video-meta";
  meta.classList.toggle("has-controls", kind === "video");

  const name = document.createElement("div");
  name.className = "video-name";
  name.title = file.name;
  name.textContent = file.name;

  const controls = document.createElement("div");
  controls.className = "media-controls";

  let soundButton = null;
  let progress = null;

  if (kind === "video") {
    soundButton = document.createElement("button");
    soundButton.className = "sound-button";
    soundButton.type = "button";
    setSoundButtonState(soundButton, media);

    progress = document.createElement("input");
    progress.className = "video-progress";
    progress.type = "range";
    progress.min = "0";
    progress.max = "1000";
    progress.step = "1";
    progress.value = "0";
    progress.setAttribute("aria-label", `播放进度 ${file.name}`);
  }

  const deleteButton = document.createElement("button");
  deleteButton.className = "delete-button";
  deleteButton.type = "button";
  deleteButton.title = "删除";
  deleteButton.setAttribute("aria-label", `删除 ${file.name}`);
  deleteButton.textContent = "x";

  if (soundButton) {
    controls.append(soundButton);
  }
  controls.append(deleteButton);

  wrap.append(media);
  meta.append(name, controls);
  if (progress) {
    meta.append(progress);
  }
  card.append(wrap, meta);
  contentLayer.append(card);

  item.element = card;
  state.items.push(item);

  if (kind === "video") {
    media.addEventListener("loadedmetadata", () => {
      if (media.videoWidth > 0 && media.videoHeight > 0) {
        wrap.style.aspectRatio = `${media.videoWidth} / ${media.videoHeight}`;
        item.height = item.width * (media.videoHeight / media.videoWidth) + meta.offsetHeight;
      }
      setProgressValue(progress, media);
    });

    media.addEventListener("timeupdate", () => {
      setProgressValue(progress, media);
    });

    media.addEventListener("pause", () => {
      card.classList.remove("is-playing");
    });

    media.addEventListener("play", () => {
      card.classList.add("is-playing");
    });
  } else {
    media.addEventListener("load", () => {
      if (media.naturalWidth > 0 && media.naturalHeight > 0) {
        wrap.style.aspectRatio = `${media.naturalWidth} / ${media.naturalHeight}`;
        item.height = item.width * (media.naturalHeight / media.naturalWidth) + meta.offsetHeight;
      }
    });
  }

  deleteButton.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
  });

  deleteButton.addEventListener("click", (event) => {
    event.stopPropagation();
    removeItem(item);
  });

  if (soundButton && progress) {
    soundButton.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    });

    soundButton.addEventListener("click", (event) => {
      event.stopPropagation();
      media.muted = !media.muted;
      setSoundButtonState(soundButton, media);
    });

    progress.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    });

    progress.addEventListener("input", (event) => {
      event.stopPropagation();
      if (Number.isFinite(media.duration) && media.duration > 0) {
        media.currentTime = (Number(progress.value) / 1000) * media.duration;
      }
    });
  }

  card.addEventListener("pointerdown", (event) => startCardDrag(event, item));
  setCardPosition(item);
  requestAnimationFrame(() => fitTextToBox(item));
  updateEmptyState();
  return item;
}

function addFiles(files) {
  const mediaFiles = Array.from(files).filter((file) => getFileKind(file));

  if (mediaFiles.length === 0) {
    return;
  }

  mediaFiles.forEach((file, index) => createMediaCard(file, index));
}

function createTextCard(options = {}) {
  const rect = viewport.getBoundingClientRect();
  const start = screenToWorld(
    rect.left + viewport.clientWidth / 2,
    rect.top + viewport.clientHeight / 2,
  );

  const item = {
    id: options.id ?? state.nextId++,
    kind: "text",
    x: options.x ?? start.x,
    y: options.y ?? start.y,
    width: options.width ?? defaultWidth,
    height: options.height ?? 132,
    fontSize: options.fontSize ?? defaultTextFontSize,
    element: null,
    textBody: null,
  };

  state.nextId = Math.max(state.nextId, item.id + 1);

  const card = document.createElement("article");
  card.className = "video-card text-card";
  card.dataset.id = String(item.id);

  const body = document.createElement("div");
  body.className = "text-body";
  body.textContent = options.text ?? "双击编辑文字";
  body.style.fontSize = `${item.fontSize}px`;

  const resizeHandle = document.createElement("div");
  resizeHandle.className = "text-resize-handle";
  resizeHandle.title = "拖动调整文字框大小";

  const meta = document.createElement("div");
  meta.className = "video-meta";

  const name = document.createElement("div");
  name.className = "video-name";
  name.textContent = "文字标注";

  const controls = document.createElement("div");
  controls.className = "media-controls";

  const editButton = document.createElement("button");
  editButton.className = "edit-button";
  editButton.type = "button";
  editButton.title = "编辑文字";
  editButton.setAttribute("aria-label", "编辑文字");
  editButton.textContent = "编";

  const deleteButton = document.createElement("button");
  deleteButton.className = "delete-button";
  deleteButton.type = "button";
  deleteButton.title = "删除";
  deleteButton.setAttribute("aria-label", "删除文字标注");
  deleteButton.textContent = "x";

  controls.append(editButton, deleteButton);
  meta.append(name, controls);
  card.append(body, resizeHandle, meta);

  if (Number.isInteger(options.index) && options.index >= 0 && options.index < state.items.length) {
    state.items.splice(options.index, 0, item);
  } else {
    state.items.push(item);
  }
  contentLayer.append(card);

  item.element = card;
  item.textBody = body;

  editButton.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
  });

  editButton.addEventListener("click", (event) => {
    event.stopPropagation();
    startTextEditing(item);
  });

  body.addEventListener("pointerdown", (event) => {
    if (body.isContentEditable) {
      event.stopPropagation();
    }
  });

  body.addEventListener("dblclick", (event) => {
    event.stopPropagation();
    startTextEditing(item);
  });

  body.addEventListener("blur", () => {
    finishTextEditing(item);
  });

  body.addEventListener("keydown", (event) => {
    if (event.code === "Escape") {
      event.preventDefault();
      body.blur();
    }
  });

  deleteButton.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
  });

  deleteButton.addEventListener("click", (event) => {
    event.stopPropagation();
    removeItem(item);
  });

  resizeHandle.addEventListener("pointerdown", (event) => startTextResize(event, item));
  card.addEventListener("pointerdown", (event) => startCardDrag(event, item));
  setCardPosition(item);
  updateEmptyState();

  if (!options.skipHistory) {
    selectOnly(item);
    startTextEditing(item);
  }
  return item;
}

function startTextEditing(item) {
  if (item.kind !== "text" || item.textBody.isContentEditable) {
    return;
  }

  item.editSnapshot = snapshotItems([item]);
  item.textBody.contentEditable = "true";
  item.textBody.focus();
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(item.textBody);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

function finishTextEditing(item) {
  if (item.kind !== "text" || !item.textBody.isContentEditable) {
    return;
  }

  item.textBody.contentEditable = "false";
  const before = item.editSnapshot;
  delete item.editSnapshot;
  fitTextToBox(item);

  if (before && before[0] && before[0].text !== item.textBody.textContent) {
    pushHistory({
      type: "edit-text",
      before,
    });
  }
}

function selectedItems() {
  return state.items.filter((item) => state.selectedIds.has(item.id));
}

function copySelection() {
  state.clipboard = selectedItems().map((item) => ({
    kind: item.kind,
    file: item.file ?? null,
    text: item.kind === "text" ? item.textBody.textContent : null,
    width: item.width,
    height: item.height,
    fontSize: item.kind === "text" ? item.fontSize : null,
  }));
}

function pasteClipboard() {
  if (state.clipboard.length === 0) {
    return;
  }

  const rect = viewport.getBoundingClientRect();
  const start = screenToWorld(
    rect.left + viewport.clientWidth / 2,
    rect.top + viewport.clientHeight / 2,
  );
  const created = [];

  state.clipboard.forEach((entry, index) => {
    const x = start.x + index * 28;
    const y = start.y + index * 28;

    if (entry.kind === "text") {
      const item = createTextCard({
        x,
        y,
        width: entry.width,
        height: entry.height,
        fontSize: entry.fontSize,
        text: entry.text,
        skipHistory: true,
      });
      created.push(item);
      return;
    }

    if (entry.file) {
      const item = createMediaCard(entry.file, index, {
        x,
        y,
        width: entry.width,
      });
      if (item) {
        created.push(item);
      }
    }
  });

  if (created.length > 0) {
    state.selectedIds = new Set(created.map((item) => item.id));
    syncSelectionClasses();
  }
}

function startCardDrag(event, item) {
  if (event.button !== 0) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();

  if (!state.selectedIds.has(item.id)) {
    selectOnly(item);
  }

  const movingItems = selectedItems();

  pointerMode = "card";
  dragSession = {
    item,
    pointerId: event.pointerId,
    startClientX: event.clientX,
    startClientY: event.clientY,
    before: snapshotItems(movingItems),
    items: movingItems.map((candidate) => ({
      item: candidate,
      startX: candidate.x,
      startY: candidate.y,
    })),
    moved: false,
  };

  movingItems.forEach((candidate) => candidate.element.classList.add("is-dragging"));
  item.element.setPointerCapture(event.pointerId);
}

function startTextResize(event, item) {
  if (event.button !== 0) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  selectOnly(item);
  pointerMode = "resize-text";
  dragSession = {
    item,
    pointerId: event.pointerId,
    startClientX: event.clientX,
    startClientY: event.clientY,
    startWidth: item.width,
    startHeight: item.height || getItemHeight(item),
    before: snapshotItems([item]),
    moved: false,
  };
  item.element.classList.add("is-dragging");
  item.element.setPointerCapture(event.pointerId);
}

function startPan(event) {
  if (event.target.closest(".video-card") || event.target.closest(".toolbar")) {
    return;
  }

  if (event.button === 0) {
    startSelection(event);
    return;
  }

  if (event.button !== 1 && event.button !== 2) {
    return;
  }

  event.preventDefault();
  pointerMode = "pan";
  dragSession = {
    pointerId: event.pointerId,
    startClientX: event.clientX,
    startClientY: event.clientY,
    startPanX: state.panX,
    startPanY: state.panY,
  };

  viewport.classList.add("is-panning");
  viewport.setPointerCapture(event.pointerId);
}

function startSelection(event) {
  event.preventDefault();
  pointerMode = "select";
  dragSession = {
    pointerId: event.pointerId,
    startClientX: event.clientX,
    startClientY: event.clientY,
    moved: false,
  };

  clearSelection();
  selectionBox.classList.add("is-visible");
  updateSelectionBox(event.clientX, event.clientY);
  viewport.setPointerCapture(event.pointerId);
}

function updateSelectionBox(clientX, clientY) {
  const start = viewportPoint(dragSession.startClientX, dragSession.startClientY);
  const current = viewportPoint(clientX, clientY);
  const left = Math.min(start.x, current.x);
  const top = Math.min(start.y, current.y);
  const width = Math.abs(current.x - start.x);
  const height = Math.abs(current.y - start.y);

  selectionBox.style.left = `${left}px`;
  selectionBox.style.top = `${top}px`;
  selectionBox.style.width = `${width}px`;
  selectionBox.style.height = `${height}px`;
}

function handlePointerMove(event) {
  if (!dragSession) {
    return;
  }

  const dx = event.clientX - dragSession.startClientX;
  const dy = event.clientY - dragSession.startClientY;

  if (pointerMode === "card") {
    const distance = Math.hypot(dx, dy);
    if (distance > dragThreshold) {
      dragSession.moved = true;
    }

    dragSession.items.forEach((entry) => {
      entry.item.x = entry.startX + dx / state.zoom;
      entry.item.y = entry.startY + dy / state.zoom;
      setCardPosition(entry.item);
    });
    return;
  }

  if (pointerMode === "pan") {
    state.panX = dragSession.startPanX + dx;
    state.panY = dragSession.startPanY + dy;
    applyViewTransform();
    return;
  }

  if (pointerMode === "resize-text") {
    if (Math.hypot(dx, dy) > dragThreshold) {
      dragSession.moved = true;
    }

    dragSession.item.width = Math.max(140, dragSession.startWidth + dx / state.zoom);
    dragSession.item.height = Math.max(88, dragSession.startHeight + dy / state.zoom);
    setCardPosition(dragSession.item);
    fitTextToBox(dragSession.item);
    return;
  }

  if (pointerMode === "select") {
    if (Math.hypot(dx, dy) > dragThreshold) {
      dragSession.moved = true;
    }

    updateSelectionBox(event.clientX, event.clientY);
    setSelectionFromScreenRect(selectionBox.getBoundingClientRect());
  }
}

function endPointer(event) {
  if (!dragSession || dragSession.pointerId !== event.pointerId) {
    return;
  }

  if (pointerMode === "card") {
    dragSession.items.forEach((entry) => entry.item.element.classList.remove("is-dragging"));

    if (!dragSession.moved) {
      togglePlayback(dragSession.item);
    } else {
      pushHistory({
        type: "move",
        before: dragSession.before,
      });
    }
  }

  if (pointerMode === "pan") {
    viewport.classList.remove("is-panning");
  }

  if (pointerMode === "resize-text") {
    dragSession.item.element.classList.remove("is-dragging");

    if (dragSession.moved) {
      pushHistory({
        type: "move",
        before: dragSession.before,
      });
    }
  }

  if (pointerMode === "select") {
    selectionBox.classList.remove("is-visible");

    if (!dragSession.moved) {
      clearSelection();
    }
  }

  pointerMode = null;
  dragSession = null;
}

function zoomAt(clientX, clientY, nextZoom) {
  const point = viewportPoint(clientX, clientY);
  const worldX = (point.x - state.panX) / state.zoom;
  const worldY = (point.y - state.panY) / state.zoom;

  state.zoom = clamp(nextZoom, minZoom, maxZoom);
  state.panX = point.x - worldX * state.zoom;
  state.panY = point.y - worldY * state.zoom;
  applyViewTransform();
}

function handleWheel(event) {
  event.preventDefault();
  const zoomFactor = Math.exp(-event.deltaY * 0.0012);
  zoomAt(event.clientX, event.clientY, state.zoom * zoomFactor);
}

function itemBounds(items = state.items) {
  return items.reduce((box, item) => {
    const height = getItemHeight(item);
    return {
      minX: Math.min(box.minX, item.x),
      minY: Math.min(box.minY, item.y),
      maxX: Math.max(box.maxX, item.x + item.width),
      maxY: Math.max(box.maxY, item.y + height),
    };
  }, {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  });
}

function fitToView() {
  if (state.items.length === 0) {
    state.zoom = 1;
    state.panX = 0;
    state.panY = 0;
    applyViewTransform();
    return;
  }

  fitToItems(state.items);
}

function fitToItems(items) {
  if (items.length === 0) {
    return;
  }

  const bounds = itemBounds(items);
  const padding = 72;
  const width = Math.max(bounds.maxX - bounds.minX, 1);
  const height = Math.max(bounds.maxY - bounds.minY, 1);
  const nextZoom = clamp(
    Math.min(
      (viewport.clientWidth - padding * 2) / width,
      (viewport.clientHeight - padding * 2) / height,
      1.6,
    ),
    minZoom,
    maxZoom,
  );

  state.zoom = nextZoom;
  state.panX = (viewport.clientWidth - width * nextZoom) / 2 - bounds.minX * nextZoom;
  state.panY = (viewport.clientHeight - height * nextZoom) / 2 - bounds.minY * nextZoom;
  applyViewTransform();
}

function activeOrSelectedVideoItem() {
  const active = state.items.find((item) => item.kind === "video" && item.video === state.activeVideo);
  if (active) {
    return active;
  }

  const selected = state.items.find((item) => item.kind === "video" && state.selectedIds.has(item.id));
  if (selected) {
    return selected;
  }

  return state.items.find((item) => item.kind === "video") || null;
}

function fitVideoToPlayerView() {
  const item = activeOrSelectedVideoItem();
  if (!item) {
    fitToView();
    return;
  }

  const mediaRatio = item.video.videoWidth > 0 && item.video.videoHeight > 0
    ? item.video.videoHeight / item.video.videoWidth
    : 9 / 16;
  const mediaHeight = item.width * mediaRatio;
  const paddingX = 28;
  const paddingTop = 24;
  const nextZoom = clamp(
    Math.min(
      (viewport.clientWidth - paddingX * 2) / item.width,
      (viewport.clientHeight - paddingTop * 2) / mediaHeight,
    ),
    minZoom,
    maxZoom,
  );

  state.zoom = nextZoom;
  state.panX = (viewport.clientWidth - item.width * nextZoom) / 2 - item.x * nextZoom;
  state.panY = paddingTop - item.y * nextZoom;
  selectOnly(item);
  applyViewTransform();
}

function arrangeItems() {
  if (state.items.length === 0) {
    return;
  }

  const targets = selectedItems().length > 0 ? selectedItems() : state.items;
  const before = snapshotItems(targets);
  const targetWidth = defaultWidth;
  const maxColumns = Math.max(1, Math.floor((viewport.clientWidth - 96) / (targetWidth + arrangeGap)));
  const columns = Math.max(1, Math.min(maxColumns, Math.ceil(Math.sqrt(targets.length))));
  const rect = viewport.getBoundingClientRect();
  const center = screenToWorld(
    rect.left + viewport.clientWidth / 2,
    rect.top + viewport.clientHeight / 2,
  );
  const rows = [];

  targets.forEach((item, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    if (item.kind !== "text") {
      item.width = targetWidth;
    }
    setCardPosition(item);

    if (!rows[row]) {
      rows[row] = {
        y: 0,
        height: 0,
      };
    }

    rows[row].height = Math.max(rows[row].height, getItemHeight(item));
    item.arrangeColumn = column;
    item.arrangeRow = row;
  });

  let totalHeight = 0;
  rows.forEach((row) => {
    row.y = totalHeight;
    totalHeight += row.height + arrangeGap;
  });
  totalHeight -= arrangeGap;

  const totalWidth = columns * targetWidth + (columns - 1) * arrangeGap;
  const originX = center.x - totalWidth / 2;
  const originY = center.y - totalHeight / 2;

  targets.forEach((item) => {
    const row = rows[item.arrangeRow];
    item.x = originX + item.arrangeColumn * (targetWidth + arrangeGap);
    item.y = originY + row.y;
    delete item.arrangeColumn;
    delete item.arrangeRow;
    setCardPosition(item);
  });

  fitToItems(targets);
  pushHistory({
    type: "arrange",
    before,
  });
}

function clearCanvas() {
  pauseAllExcept();
  state.items.forEach((item) => {
    if (item.objectUrl) {
      URL.revokeObjectURL(item.objectUrl);
    }
    item.element.remove();
  });
  state.items = [];
  state.selectedIds.clear();
  state.activeVideo = null;
  updateEmptyState();
}

importButton.addEventListener("click", () => {
  fileInput.value = "";
  fileInput.click();
});

fileInput.addEventListener("change", () => {
  addFiles(fileInput.files);
});

textButton.addEventListener("click", () => {
  createTextCard();
});

arrangeButton.addEventListener("click", arrangeItems);
toggleMetaButton.addEventListener("click", () => {
  state.metaHidden = !state.metaHidden;
  updateMetaVisibility();
});
fitButton.addEventListener("click", fitToView);
clearButton.addEventListener("click", clearCanvas);

viewport.addEventListener("pointerdown", startPan);
viewport.addEventListener("contextmenu", (event) => event.preventDefault());
window.addEventListener("pointermove", handlePointerMove);
window.addEventListener("pointerup", endPointer);
window.addEventListener("pointercancel", endPointer);
viewport.addEventListener("wheel", handleWheel, { passive: false });

window.addEventListener("keydown", (event) => {
  const isEditingText = event.target.closest?.(".text-body[contenteditable='true']");

  if ((event.ctrlKey || event.metaKey) && event.code === "KeyZ") {
    if (isEditingText) {
      return;
    }

    event.preventDefault();
    undoLastAction();
    return;
  }

  if ((event.ctrlKey || event.metaKey) && event.code === "KeyC") {
    if (isEditingText) {
      return;
    }

    event.preventDefault();
    copySelection();
    return;
  }

  if ((event.ctrlKey || event.metaKey) && event.code === "KeyV") {
    if (isEditingText) {
      return;
    }

    event.preventDefault();
    pasteClipboard();
    return;
  }

  if (isEditingText) {
    return;
  }

  if (event.code === "Space" && !event.repeat) {
    event.preventDefault();
    fitVideoToPlayerView();
  }

  if (event.code === "KeyA" && !event.repeat) {
    event.preventDefault();
    arrangeItems();
  }

  if (event.code === "Escape") {
    clearSelection();
  }
});

window.addEventListener("dragover", (event) => {
  event.preventDefault();
  viewport.classList.add("is-drag-over");
});

window.addEventListener("dragleave", (event) => {
  if (event.target === document.body || event.target === viewport) {
    viewport.classList.remove("is-drag-over");
  }
});

window.addEventListener("drop", (event) => {
  event.preventDefault();
  viewport.classList.remove("is-drag-over");
  addFiles(event.dataTransfer.files);
});

window.addEventListener("beforeunload", () => {
  state.items.forEach((item) => {
    if (item.objectUrl) {
      URL.revokeObjectURL(item.objectUrl);
    }
  });
});

applyViewTransform();
updateEmptyState();
updateMetaVisibility();
