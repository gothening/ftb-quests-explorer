import { assetUrl } from "./resource-url.js";

const FACE_SIZE = 128;
const registry = new Map();
const dataUrls = new Map();
const failed = new Set();
const pending = new Set();
const imageCache = new Map();

function loadImage(ref) {
  if (imageCache.has(ref)) return imageCache.get(ref);
  const promise = new Promise((resolve, reject) => {
    if (typeof Image === "undefined") {
      reject(new Error("Image is unavailable"));
      return;
    }
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Entity texture failed to load: ${ref}`));
    image.src = assetUrl(ref);
  });
  imageCache.set(ref, promise);
  return promise;
}

async function renderFace(face) {
  const slice = face?.slice;
  if (face?.kind !== "mob_texture" || !slice) return null;
  const image = await loadImage(face.ref);
  const canvas = document.createElement("canvas");
  canvas.width = FACE_SIZE;
  canvas.height = FACE_SIZE;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.imageSmoothingEnabled = false;
  context.drawImage(
    image,
    Number(slice.x) || 0,
    Number(slice.y) || 0,
    Number(slice.width) || 1,
    Number(slice.height) || 1,
    0,
    0,
    FACE_SIZE,
    FACE_SIZE
  );
  return canvas.toDataURL("image/png");
}

export function registerEntityFaces(model) {
  registry.clear();
  dataUrls.clear();
  failed.clear();
  pending.clear();
  imageCache.clear();
  for (const [entityId, face] of Object.entries(model?.entityFaces ?? {})) {
    registry.set(entityId, face);
  }
}

export function entityFaceDataUrl(entityId) {
  return dataUrls.get(entityId) ?? null;
}

export function prepareEntityFaces(onReady) {
  for (const [entityId, face] of registry) {
    if (face?.kind !== "mob_texture" || !face.slice) continue;
    if (dataUrls.has(entityId) || failed.has(entityId) || pending.has(entityId)) continue;
    pending.add(entityId);
    renderFace(face)
      .then((dataUrl) => {
        if (dataUrl) dataUrls.set(entityId, dataUrl);
        else failed.add(entityId);
      })
      .catch(() => {
        failed.add(entityId);
      })
      .finally(() => {
        pending.delete(entityId);
        if (dataUrls.has(entityId)) onReady?.();
      });
  }
}
