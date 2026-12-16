import { assetUrl } from "./resource-url.js";
import { ENTITY_MODELS } from "./entity-models.js";

export const ENTITY_ICON_SIZE = 128;
const STATIC_YAW = 0.45;
const STATIC_TILT = Math.PI / 12;
const PADDING = 0.92;
const DEFAULT_OPTIONS = Object.freeze({
  size: 1,
  offsetX: 0,
  offsetY: 0,
  rotation: 0,
  silhouette: false
});
const LIGHT = (() => {
  const vector = [-0.35, 0.78, 0.52];
  const length = Math.hypot(...vector);
  return vector.map((value) => value / length);
})();

const MAX_PARALLEL_TEXTURES = 6;
const MAX_RENDER_ATTEMPTS = 3;
const RETRY_DELAY_MS = 900;
const registry = new Set();
const dataUrls = new Map();
const failed = new Set();
const pending = new Map();
const textureCache = new Map();
const textureQueue = [];
const inFlightImages = new Set();
const shadeCache = new WeakMap();
let activeTextures = 0;

function finiteOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function entityModelFor(entityId) {
  if (typeof entityId !== "string" || !entityId) return null;
  return ENTITY_MODELS.entities[entityId] ?? null;
}

export function hasEntityModel(entityId) {
  return Boolean(entityModelFor(entityId));
}

export function normalizeEntityOptions(options = {}) {
  return {
    size: Math.max(finiteOr(options?.size, DEFAULT_OPTIONS.size), 0.01),
    offsetX: finiteOr(options?.offsetX, DEFAULT_OPTIONS.offsetX),
    offsetY: finiteOr(options?.offsetY, DEFAULT_OPTIONS.offsetY),
    rotation: finiteOr(options?.rotation, DEFAULT_OPTIONS.rotation),
    silhouette: Boolean(options?.silhouette)
  };
}

function optionsKey(options) {
  const normalized = normalizeEntityOptions(options);
  return `${normalized.size}|${normalized.offsetX}|${normalized.offsetY}|${normalized.rotation}|${normalized.silhouette ? 1 : 0}`;
}

function modelBounds(model) {
  const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const layer of model?.layers ?? []) {
    for (const face of layer.faces ?? []) {
      for (let vertex = 0; vertex < 4; vertex++) {
        for (let axis = 0; axis < 3; axis++) {
          const value = face[vertex * 5 + axis];
          bounds[axis] = Math.min(bounds[axis], value);
          bounds[axis + 3] = Math.max(bounds[axis + 3], value);
        }
      }
    }
  }
  return bounds.every(Number.isFinite) ? bounds : null;
}

// Orthographic static three-quarter view (matches the FaceIcon style of a
// tilted, slightly turned model). Returns sorted, back-face culled quads in
// screen pixels (y down) with texture UVs.
export function computeEntityMesh(model, options = {}) {
  const bounds = modelBounds(model);
  if (!bounds) return null;
  const width = Math.max(1, Math.round(finiteOr(options.width, ENTITY_ICON_SIZE)));
  const height = Math.max(1, Math.round(finiteOr(options.height, ENTITY_ICON_SIZE)));
  const normalized = normalizeEntityOptions(options);
  const yaw = STATIC_YAW + normalized.rotation * Math.PI / 180;
  const tilt = STATIC_TILT;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  const centerX = (bounds[0] + bounds[3]) / 2;
  const centerY = (bounds[1] + bounds[4]) / 2;
  const centerZ = (bounds[2] + bounds[5]) / 2;
  const extentXZ = Math.max(bounds[3] - bounds[0], bounds[5] - bounds[2], 1e-6);
  const extentY = Math.max(bounds[4] - bounds[1], 1e-6);
  const scale = Math.min(width / extentXZ, height / extentY) * PADDING * normalized.size;
  const originX = width / 2 + normalized.offsetX * width;
  const originY = height / 2 - normalized.offsetY * height;

  const faces = [];
  let layerIndex = 0;
  for (const layer of model.layers ?? []) {
    for (const face of layer.faces ?? []) {
      const vertices = [];
      let depth = 0;
      for (let vertex = 0; vertex < 4; vertex++) {
        const x = (face[vertex * 5] - centerX) * scale;
        const y = (face[vertex * 5 + 1] - centerY) * scale;
        const z = (face[vertex * 5 + 2] - centerZ) * scale;
        const rotatedX = x * cosY + z * sinY;
        const rotatedZ = -x * sinY + z * cosY;
        const tiltedY = y * cosT - rotatedZ * sinT;
        const tiltedZ = y * sinT + rotatedZ * cosT;
        vertices.push([rotatedX, tiltedY, tiltedZ, face[vertex * 5 + 3], face[vertex * 5 + 4]]);
        depth += tiltedZ;
      }
      depth /= 4;
      // Screen-space signed area in y-up coordinates: CCW faces the camera.
      const facing = (vertices[1][0] - vertices[0][0]) * (vertices[3][1] - vertices[0][1])
        - (vertices[1][1] - vertices[0][1]) * (vertices[3][0] - vertices[0][0]);
      if (facing <= 0) continue;
      const edge1 = [
        vertices[1][0] - vertices[0][0],
        vertices[1][1] - vertices[0][1],
        vertices[1][2] - vertices[0][2]
      ];
      const edge3 = [
        vertices[3][0] - vertices[0][0],
        vertices[3][1] - vertices[0][1],
        vertices[3][2] - vertices[0][2]
      ];
      let nx = edge1[1] * edge3[2] - edge1[2] * edge3[1];
      let ny = edge1[2] * edge3[0] - edge1[0] * edge3[2];
      let nz = edge1[0] * edge3[1] - edge1[1] * edge3[0];
      const normalLength = Math.hypot(nx, ny, nz) || 1;
      nx /= normalLength;
      ny /= normalLength;
      nz /= normalLength;
      if (nz < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const light = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
      const shade = Math.round((1 - (0.58 + 0.42 * light)) * 24) / 24;
      faces.push({
        layer: layerIndex,
        texture: layer.texture,
        depth,
        shade,
        points: vertices.map((vertex) => [
          originX + vertex[0],
          originY - vertex[1],
          vertex[3],
          vertex[4]
        ])
      });
    }
    layerIndex++;
  }
  faces.sort((left, right) => left.depth - right.depth);
  return { width, height, scale, faces };
}

// Affine transform mapping texture pixel coordinates to the projected quad,
// built from the texture-space origin corner and its two neighbours.
export function textureAffine(q0, q1, q3, s0, s1, s3) {
  const det = (s1[0] - s0[0]) * (s3[1] - s0[1]) - (s3[0] - s0[0]) * (s1[1] - s0[1]);
  if (Math.abs(det) < 1e-9) return null;
  const a = ((q1[0] - q0[0]) * (s3[1] - s0[1]) - (q3[0] - q0[0]) * (s1[1] - s0[1])) / det;
  const b = ((q1[1] - q0[1]) * (s3[1] - s0[1]) - (q3[1] - q0[1]) * (s1[1] - s0[1])) / det;
  const c = ((q3[0] - q0[0]) * (s1[0] - s0[0]) - (q1[0] - q0[0]) * (s3[0] - s0[0])) / det;
  const d = ((q3[1] - q0[1]) * (s1[0] - s0[0]) - (q1[1] - q0[1]) * (s3[0] - s0[0])) / det;
  const e = q0[0] - a * s0[0] - c * s0[1];
  const f = q0[1] - b * s0[0] - d * s0[1];
  return [a, b, c, d, e, f];
}

function shadeTexture(image, alpha) {
  if (alpha <= 0 || typeof document === "undefined") return image;
  let shades = shadeCache.get(image);
  if (!shades) {
    shades = new Map();
    shadeCache.set(image, shades);
  }
  const key = Math.round(alpha * 40);
  if (shades.has(key)) return shades.get(key);
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d");
  if (!context) return image;
  context.drawImage(image, 0, 0);
  context.globalCompositeOperation = "source-atop";
  context.fillStyle = `rgba(0,0,0,${key / 40})`;
  context.fillRect(0, 0, canvas.width, canvas.height);
  shades.set(key, canvas);
  return canvas;
}

export function drawEntityMesh(context, mesh, images, options = {}) {
  if (!mesh) return;
  const silhouette = Boolean(options.silhouette);
  context.save();
  context.imageSmoothingEnabled = false;
  for (const face of mesh.faces) {
    context.save();
    context.beginPath();
    context.moveTo(face.points[0][0], face.points[0][1]);
    for (let index = 1; index < face.points.length; index++) {
      context.lineTo(face.points[index][0], face.points[index][1]);
    }
    context.closePath();
    if (silhouette) {
      context.fillStyle = "#000";
      context.fill();
      context.restore();
      continue;
    }
    const image = images.get(face.texture);
    if (!image) {
      context.restore();
      continue;
    }
    const imageWidth = image.naturalWidth || image.width || 64;
    const imageHeight = image.naturalHeight || image.height || 64;
    const texturePoint = (point) => [point[2] * imageWidth, point[3] * imageHeight];
    const affine = textureAffine(
      [face.points[0][0], face.points[0][1]],
      [face.points[1][0], face.points[1][1]],
      [face.points[3][0], face.points[3][1]],
      texturePoint(face.points[0]),
      texturePoint(face.points[1]),
      texturePoint(face.points[3])
    );
    if (!affine) {
      context.restore();
      continue;
    }
    const painted = shadeTexture(image, face.shade);
    context.clip();
    context.setTransform(affine[0], affine[1], affine[2], affine[3], affine[4], affine[5]);
    context.imageSmoothingEnabled = false;
    context.drawImage(painted, 0, 0);
    context.restore();
  }
  context.restore();
}

function pumpTextureQueue() {
  while (activeTextures < MAX_PARALLEL_TEXTURES && textureQueue.length > 0) {
    const task = textureQueue.shift();
    activeTextures++;
    const image = new Image();
    // Keep the detached Image object alive until it settles; otherwise a
    // pending load can be collected and never fire onload/onerror.
    inFlightImages.add(image);
    const settle = (loaded) => {
      if (!inFlightImages.delete(image)) return;
      activeTextures--;
      if (loaded) {
        task.resolve(image);
      } else {
        textureCache.delete(task.ref);
        task.reject(new Error(`Entity texture failed to load: ${task.ref}`));
      }
      pumpTextureQueue();
    };
    image.onload = () => settle(true);
    image.onerror = () => settle(false);
    image.src = assetUrl(task.ref);
  }
}

function loadTexture(ref) {
  if (textureCache.has(ref)) return textureCache.get(ref);
  const promise = new Promise((resolve, reject) => {
    if (typeof Image === "undefined") {
      reject(new Error("Image is unavailable"));
      return;
    }
    textureQueue.push({ ref, resolve, reject });
    pumpTextureQueue();
  });
  textureCache.set(ref, promise);
  return promise;
}

async function renderEntityModel(model, options, width, height) {
  if (typeof document === "undefined") return null;
  const textureRefs = [...new Set((model.layers ?? []).map((layer) => layer.texture))];
  if (textureRefs.length === 0) return null;
  const loaded = await Promise.all(textureRefs.map((ref) => loadTexture(ref)));
  const images = new Map(textureRefs.map((ref, index) => [ref, loaded[index]]));
  const mesh = computeEntityMesh(model, { ...options, width, height });
  if (!mesh || mesh.faces.length === 0) return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  drawEntityMesh(context, mesh, images, options);
  try {
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

function cacheKeyFor(entityId, options, width, height) {
  const w = Math.max(1, Math.round(finiteOr(width, ENTITY_ICON_SIZE)));
  const h = Math.max(1, Math.round(finiteOr(height, ENTITY_ICON_SIZE)));
  return `${entityId}|${optionsKey(options)}|${w}x${h}`;
}

export function registerEntityModels(model) {
  registry.clear();
  dataUrls.clear();
  failed.clear();
  for (const job of pending.values()) {
    if (job.timer) clearTimeout(job.timer);
  }
  pending.clear();
  for (const entityId of Object.keys(model?.entityFaces ?? {})) {
    if (hasEntityModel(entityId)) registry.add(entityId);
  }
}

export function entityModelDataUrl(entityId, options = null, width = ENTITY_ICON_SIZE, height = ENTITY_ICON_SIZE) {
  if (!hasEntityModel(entityId)) return null;
  return dataUrls.get(cacheKeyFor(entityId, options, width, height)) ?? null;
}

function retryOrFail(key, job, start) {
  if (pending.get(key) !== job) return;
  if (job.attempts < MAX_RENDER_ATTEMPTS) {
    job.timer = setTimeout(() => {
      job.timer = null;
      start();
    }, RETRY_DELAY_MS * job.attempts);
    return;
  }
  pending.delete(key);
  failed.add(key);
}

export function ensureEntityModel(entityId, options = null, width = ENTITY_ICON_SIZE, height = ENTITY_ICON_SIZE, onReady = null) {
  const model = entityModelFor(entityId);
  if (!model) return null;
  const normalized = normalizeEntityOptions(options);
  const w = Math.max(1, Math.round(finiteOr(width, ENTITY_ICON_SIZE)));
  const h = Math.max(1, Math.round(finiteOr(height, ENTITY_ICON_SIZE)));
  const key = cacheKeyFor(entityId, normalized, w, h);
  const cached = dataUrls.get(key);
  if (cached) return cached;
  if (failed.has(key)) return null;
  let job = pending.get(key);
  if (job) {
    if (onReady) job.listeners.add(onReady);
    return null;
  }
  job = { listeners: new Set(), attempts: 0, timer: null };
  if (onReady) job.listeners.add(onReady);
  const start = () => {
    if (pending.get(key) !== job) return;
    job.attempts++;
    job.promise = renderEntityModel(model, normalized, w, h)
      .then((dataUrl) => {
        if (pending.get(key) !== job) return;
        if (dataUrl) {
          dataUrls.set(key, dataUrl);
          return;
        }
        retryOrFail(key, job, start);
      })
      .catch(() => retryOrFail(key, job, start))
      .finally(() => {
        if (pending.get(key) !== job || !dataUrls.has(key)) return;
        pending.delete(key);
        for (const listener of job.listeners) listener();
      });
  };
  pending.set(key, job);
  start();
  return null;
}

export function prepareEntityModels(onReady) {
  for (const entityId of registry) {
    ensureEntityModel(entityId, DEFAULT_OPTIONS, ENTITY_ICON_SIZE, ENTITY_ICON_SIZE, onReady);
  }
}
