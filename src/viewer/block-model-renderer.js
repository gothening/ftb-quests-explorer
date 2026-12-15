import { assetUrl } from "./resource-url.js";

const VIEW_DIRECTION = [1, 1, -1];
const ICON_SIZE = 128;
const PADDING = 8;
const SHADE = {
  up: 0,
  south: 0.12,
  north: 0.18,
  east: 0.28,
  west: 0.32,
  down: 0.5
};

// Corners are [x, y, z] fractions inside the element box paired with face UV
// fractions: (u0,v0), (u1,v0), (u1,v1), (u0,v1).
const FACE_CORNERS = {
  north: [[1, 1, 0], [0, 1, 0], [0, 0, 0], [1, 0, 0]],
  south: [[0, 1, 1], [1, 1, 1], [1, 0, 1], [0, 0, 1]],
  east: [[1, 1, 1], [1, 1, 0], [1, 0, 0], [1, 0, 1]],
  west: [[0, 1, 0], [0, 1, 1], [0, 0, 1], [0, 0, 0]],
  up: [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]],
  down: [[0, 0, 1], [1, 0, 1], [1, 0, 0], [0, 0, 0]]
};

const FACE_NORMALS = {
  north: [0, 0, -1],
  south: [0, 0, 1],
  east: [1, 0, 0],
  west: [-1, 0, 0],
  up: [0, 1, 0],
  down: [0, -1, 0]
};

const registry = new Map();
const dataUrls = new Map();
const failed = new Set();
const pending = new Set();
const textureCache = new Map();

function dot(left, right) {
  return left[0] * right[0] + left[1] * right[1] + left[2] * right[2];
}

function project(point) {
  return [
    -(point[0] + point[2]) * 0.70710678,
    (point[0] - 2 * point[1] - point[2]) * 0.40824829
  ];
}

function defaultUv(face, from, to) {
  const [x1, y1, z1] = from;
  const [x2, y2, z2] = to;
  switch (face) {
    case "north": return [16 - x2, 16 - y2, 16 - x1, 16 - y1];
    case "south": return [x1, 16 - y2, x2, 16 - y1];
    case "east": return [16 - z2, 16 - y2, 16 - z1, 16 - y1];
    case "west": return [z1, 16 - y2, z2, 16 - y1];
    case "up": return [x1, z1, x2, z2];
    case "down": return [x1, 16 - z2, x2, 16 - z1];
    default: return [0, 0, 16, 16];
  }
}

function rotatePoint(point, rotation) {
  if (!rotation || !Number.isFinite(Number(rotation.angle))) return point;
  const [ox, oy, oz] = Array.isArray(rotation.origin) ? rotation.origin : [8, 8, 8];
  const angle = Number(rotation.angle) * Math.PI / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const x = point[0] - ox;
  const y = point[1] - oy;
  const z = point[2] - oz;
  switch (rotation.axis) {
    case "x": return [x + ox, y * cos - z * sin + oy, y * sin + z * cos + oz];
    case "y": return [x * cos + z * sin + ox, y + oy, -x * sin + z * cos + oz];
    case "z": return [x * cos - y * sin + ox, x * sin + y * cos + oy, z + oz];
    default: return point;
  }
}

function rotateUv(u, v, rotation) {
  let ru = u;
  let rv = v;
  const steps = ((Math.round(Number(rotation ?? 0) / 90) % 4) + 4) % 4;
  for (let index = 0; index < steps; index++) {
    const nextU = rv;
    const nextV = 1 - ru;
    ru = nextU;
    rv = nextV;
  }
  return [ru, rv];
}

function resolveFaceTexture(textureRef, textures) {
  if (typeof textureRef !== "string" || !textureRef) return null;
  if (!textureRef.startsWith("#")) return textureRef;
  const key = textureRef.slice(1);
  const resolved = textures?.[key];
  return typeof resolved === "string" && !resolved.startsWith("#") ? resolved : null;
}

function buildQuads(descriptor) {
  const quads = [];
  for (const element of descriptor.elements ?? []) {
    const from = Array.isArray(element.from) ? element.from.map(Number) : [0, 0, 0];
    const to = Array.isArray(element.to) ? element.to.map(Number) : [16, 16, 16];
    const rotation = element.rotation ?? null;
    const faces = element.faces ?? {};
    for (const [faceName, face] of Object.entries(faces)) {
      const corners = FACE_CORNERS[faceName];
      if (!corners) continue;
      const normal = FACE_NORMALS[faceName];
      if (dot(normal, VIEW_DIRECTION) <= 0) continue;
      const texture = resolveFaceTexture(face?.texture, descriptor.textures);
      if (!texture) continue;
      const uv = Array.isArray(face?.uv) && face.uv.length === 4
        ? face.uv.map(Number)
        : defaultUv(faceName, from, to);
      const [u0, v0, u1, v1] = uv;
      const points = corners.map(([fx, fy, fz]) => {
        const local = [
          from[0] + (to[0] - from[0]) * fx,
          from[1] + (to[1] - from[1]) * fy,
          from[2] + (to[2] - from[2]) * fz
        ];
        return rotatePoint(local, rotation);
      });
      const uvCorners = [
        [u0, v0],
        [u1, v0],
        [u1, v1],
        [u0, v1]
      ].map(([u, v]) => rotateUv(u / 16, v / 16, face?.rotation ?? 0));
      const centroid = [0, 1, 2].map((axis) => (
        (points[0][axis] + points[1][axis] + points[2][axis] + points[3][axis]) / 4
      ));
      quads.push({
        points: points.map(project),
        uvCorners,
        texture,
        shade: SHADE[faceName] ?? 0.2,
        depth: dot(centroid, VIEW_DIRECTION)
      });
    }
  }
  quads.sort((left, right) => left.depth - right.depth);
  return quads;
}

function loadTexture(ref) {
  if (textureCache.has(ref)) return textureCache.get(ref);
  const promise = new Promise((resolve, reject) => {
    if (typeof Image === "undefined") {
      reject(new Error("Image is unavailable"));
      return;
    }
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Texture failed to load: ${ref}`));
    image.src = assetUrl(ref);
  });
  textureCache.set(ref, promise);
  return promise;
}

function renderQuads(quads, images) {
  const canvas = document.createElement("canvas");
  canvas.width = ICON_SIZE;
  canvas.height = ICON_SIZE;
  const context = canvas.getContext("2d");
  if (!context) return null;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const quad of quads) {
    for (const [x, y] of quad.points) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  const spanX = Math.max(1e-6, maxX - minX);
  const spanY = Math.max(1e-6, maxY - minY);
  const scale = Math.min(
    (ICON_SIZE - PADDING * 2) / spanX,
    (ICON_SIZE - PADDING * 2) / spanY
  );
  const offsetX = (ICON_SIZE - spanX * scale) / 2 - minX * scale;
  const offsetY = (ICON_SIZE - spanY * scale) / 2 - minY * scale;

  const quadsWithImages = quads.map((quad) => ({
    ...quad,
    canvasPoints: quad.points.map(([x, y]) => [x * scale + offsetX, y * scale + offsetY])
  }));

  for (const quad of quadsWithImages) {
    const image = images.get(quad.texture);
    if (!image) continue;
    const width = image.naturalWidth || image.width || 16;
    const height = image.naturalHeight || image.height || 16;
    const [q0, q1, q2, q3] = quad.canvasPoints;
    const [c0, c1, c2, c3] = quad.uvCorners;
    const s0 = [c0[0] * width, c0[1] * height];
    const s1 = [c1[0] * width, c1[1] * height];
    const s3 = [c3[0] * width, c3[1] * height];
    const det = (s1[0] - s0[0]) * (s3[1] - s0[1]) - (s3[0] - s0[0]) * (s1[1] - s0[1]);
    if (Math.abs(det) < 1e-9) continue;
    const a = ((q1[0] - q0[0]) * (s3[1] - s0[1]) - (q3[0] - q0[0]) * (s1[1] - s0[1])) / det;
    const b = ((q1[1] - q0[1]) * (s3[1] - s0[1]) - (q3[1] - q0[1]) * (s1[1] - s0[1])) / det;
    const c = ((q3[0] - q0[0]) * (s1[0] - s0[0]) - (q1[0] - q0[0]) * (s3[0] - s0[0])) / det;
    const d = ((q3[1] - q0[1]) * (s1[0] - s0[0]) - (q1[1] - q0[1]) * (s3[0] - s0[0])) / det;
    const e = q0[0] - a * s0[0] - c * s0[1];
    const f = q0[1] - b * s0[0] - d * s0[1];
    context.save();
    context.beginPath();
    context.moveTo(q0[0], q0[1]);
    context.lineTo(q1[0], q1[1]);
    context.lineTo(q2[0], q2[1]);
    context.lineTo(q3[0], q3[1]);
    context.closePath();
    context.clip();
    context.setTransform(a, b, c, d, e, f);
    context.imageSmoothingEnabled = false;
    context.drawImage(image, 0, 0);
    context.setTransform(1, 0, 0, 1, 0, 0);
    if (quad.shade > 0) {
      context.fillStyle = `rgba(0,0,0,${quad.shade})`;
      context.fill();
    }
    context.restore();
  }
  return canvas;
}

async function renderBlockIcon(descriptor) {
  const quads = buildQuads(descriptor);
  if (quads.length === 0) return null;
  const textures = [...new Set(quads.map((quad) => quad.texture))];
  const loaded = await Promise.all(textures.map((ref) => loadTexture(ref)));
  const images = new Map(textures.map((ref, index) => [ref, loaded[index]]));
  const canvas = renderQuads(quads, images);
  if (!canvas) return null;
  try {
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

function registerItem(item) {
  const resolution = item?.resolution;
  if (!item?.id || !resolution?.blockModel || resolution.iconRef) return;
  if (!Array.isArray(resolution.blockModel.elements) || resolution.blockModel.elements.length === 0) return;
  if (!registry.has(item.id)) registry.set(item.id, resolution.blockModel);
}

export function registerBlockModels(model) {
  registry.clear();
  dataUrls.clear();
  failed.clear();
  pending.clear();
  if (!model) return;
  for (const chapter of model.chapters ?? []) registerItem(chapter.icon);
  for (const quest of model.quests ?? []) {
    registerItem(quest.icon);
    for (const task of quest.tasks ?? []) {
      registerItem(task.icon);
      registerItem(task.item);
    }
    for (const reward of quest.rewards ?? []) {
      registerItem(reward.icon);
      registerItem(reward.item);
    }
  }
  for (const table of model.rewardTables ?? []) {
    for (const entry of table.entries ?? []) {
      registerItem(entry.reward?.icon);
      registerItem(entry.reward?.item);
    }
  }
}

export function hasBlockModel(itemId) {
  return Boolean(itemId) && registry.has(itemId);
}

export function blockIconDataUrl(itemId) {
  return dataUrls.get(itemId) ?? null;
}

export function prepareBlockIcons(onReady) {
  for (const [itemId, descriptor] of registry) {
    if (dataUrls.has(itemId) || failed.has(itemId) || pending.has(itemId)) continue;
    pending.add(itemId);
    renderBlockIcon(descriptor)
      .then((dataUrl) => {
        if (dataUrl) dataUrls.set(itemId, dataUrl);
        else failed.add(itemId);
      })
      .catch(() => {
        failed.add(itemId);
      })
      .finally(() => {
        pending.delete(itemId);
        if (dataUrls.has(itemId)) onReady?.();
      });
  }
}
