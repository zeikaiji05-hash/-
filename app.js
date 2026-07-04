const viewport = document.querySelector("#viewport");
const contentLayer = document.querySelector("#contentLayer");
const selectionBox = document.querySelector("#selectionBox");
const dropHint = document.querySelector("#dropHint");
const fileInput = document.querySelector("#fileInput");
const importButton = document.querySelector("#importButton");
const arrangeButton = document.querySelector("#arrangeButton");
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
};

const dragThreshold = 5;
const minZoom = 0.12;
const maxZoom = 5;
const defaultWidth = 260;
const arrangeGap = 28;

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
  video.muted = true;
  video.play().then(() => {
    item.element.classList.add("is-playing");
    state.activeVideo = video;
  }).catch(() => {
    item.element.classList.remove("is-playing");
  });
}

function removeItem(item) {
  if (item.kind === "video" && state.activeVideo === item.video) {
    state.activeVideo = null;
  }

  if (item.kind === "video") {
    item.video.pause();
  }

  URL.revokeObjectURL(item.objectUrl);
  item.element.remove();
  state.items = state.items.filter((candidate) => candidate !== item);
  state.selectedIds.delete(item.id);
  updateEmptyState();
  syncSelectionClasses();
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

function createMediaCard(file, index) {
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
    x: start.x + index * 34,
    y: start.y + index * 34,
    width: defaultWidth,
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

  const name = document.createElement("div");
  name.className = "video-name";
  name.title = file.name;
  name.textContent = file.name;

  const deleteButton = document.createElement("button");
  deleteButton.className = "delete-button";
  deleteButton.type = "button";
  deleteButton.title = "删除";
  deleteButton.setAttribute("aria-label", `删除 ${file.name}`);
  deleteButton.textContent = "x";

  wrap.append(media);
  meta.append(name, deleteButton);
  card.append(wrap, meta);
  contentLayer.append(card);

  item.element = card;
  state.items.push(item);

  if (kind === "video") {
    media.addEventListener("loadedmetadata", () => {
      if (media.videoWidth > 0 && media.videoHeight > 0) {
        wrap.style.aspectRatio = `${media.videoWidth} / ${media.videoHeight}`;
        item.height = item.width * (media.videoHeight / media.videoWidth) + 34;
      }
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
        item.height = item.width * (media.naturalHeight / media.naturalWidth) + 34;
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

  card.addEventListener("pointerdown", (event) => startCardDrag(event, item));
  setCardPosition(item);
  updateEmptyState();
}

function addFiles(files) {
  const mediaFiles = Array.from(files).filter((file) => getFileKind(file));

  if (mediaFiles.length === 0) {
    return;
  }

  mediaFiles.forEach((file, index) => createMediaCard(file, index));
}

function selectedItems() {
  return state.items.filter((item) => state.selectedIds.has(item.id));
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
    }
  }

  if (pointerMode === "pan") {
    viewport.classList.remove("is-panning");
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

  const bounds = itemBounds();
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

function arrangeItems() {
  if (state.items.length === 0) {
    return;
  }

  const targetWidth = defaultWidth;
  const maxColumns = Math.max(1, Math.floor((viewport.clientWidth - 96) / (targetWidth + arrangeGap)));
  const columns = Math.max(1, Math.min(maxColumns, Math.ceil(Math.sqrt(state.items.length))));
  const rect = viewport.getBoundingClientRect();
  const center = screenToWorld(
    rect.left + viewport.clientWidth / 2,
    rect.top + viewport.clientHeight / 2,
  );
  const rows = [];

  state.items.forEach((item, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    item.width = targetWidth;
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

  state.items.forEach((item) => {
    const row = rows[item.arrangeRow];
    item.x = originX + item.arrangeColumn * (targetWidth + arrangeGap);
    item.y = originY + row.y;
    delete item.arrangeColumn;
    delete item.arrangeRow;
    setCardPosition(item);
  });

  clearSelection();
  fitToView();
}

function clearCanvas() {
  pauseAllExcept();
  state.items.forEach((item) => {
    URL.revokeObjectURL(item.objectUrl);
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

arrangeButton.addEventListener("click", arrangeItems);
fitButton.addEventListener("click", fitToView);
clearButton.addEventListener("click", clearCanvas);

viewport.addEventListener("pointerdown", startPan);
viewport.addEventListener("contextmenu", (event) => event.preventDefault());
window.addEventListener("pointermove", handlePointerMove);
window.addEventListener("pointerup", endPointer);
window.addEventListener("pointercancel", endPointer);
viewport.addEventListener("wheel", handleWheel, { passive: false });

window.addEventListener("keydown", (event) => {
  if (event.code === "Space" && !event.repeat) {
    event.preventDefault();
    fitToView();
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
  state.items.forEach((item) => URL.revokeObjectURL(item.objectUrl));
});

applyViewTransform();
updateEmptyState();
