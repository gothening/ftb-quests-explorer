const FACE_NAMESPACE = "ftblibrary";
const FALLBACK_FACE = "ftblibrary:textures/faces/normal.png";

// Vanilla entity ids that do not share their texture file's stem.
const ENTITY_TEXTURE_ALIASES = {
  "minecraft:elder_guardian": "textures/entity/guardian_elder.png",
  "minecraft:magma_cube": "textures/entity/slime/magmacube.png"
};

function parseEntityId(entityId) {
  const value = String(entityId ?? "").trim();
  if (!value) return null;
  const colon = value.indexOf(":");
  if (colon < 0) return { namespace: "minecraft", path: value };
  return {
    namespace: value.slice(0, colon).toLowerCase(),
    path: value.slice(colon + 1).replace(/^\/+/, "")
  };
}

function normalizeSlice(slice) {
  if (!slice || typeof slice !== "object") return null;
  const x = Number(slice.x);
  const y = Number(slice.y);
  const width = Number(slice.width);
  const height = Number(slice.height);
  if (![x, y, width, height].every(Number.isFinite)) return null;
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

function findMobTexture(assetResolver, namespace, entityPath) {
  const alias = ENTITY_TEXTURE_ALIASES[`${namespace}:${entityPath}`];
  const candidates = [];
  if (alias) candidates.push(alias);
  candidates.push(`textures/entity/${entityPath}.png`);
  for (const candidate of candidates) {
    const asset = assetResolver.resolveAsset(namespace, candidate);
    if (asset) return { path: candidate, asset };
  }
  const stem = entityPath.slice(entityPath.lastIndexOf("/") + 1);
  const indexed = assetResolver.findEntityTexture?.(namespace, stem)
    ?? assetResolver.findTextureByStem?.(namespace, stem);
  if (!indexed?.path?.startsWith("textures/entity/")) return null;
  const asset = assetResolver.resolveAsset(namespace, indexed.path);
  return asset ? { path: indexed.path, asset } : null;
}

export function resolveEntityFace(assetResolver, entityId) {
  if (!assetResolver) return null;
  const parsed = parseEntityId(entityId);
  if (!parsed) return null;
  const { namespace, path: entityPath } = parsed;
  const id = `${namespace}:${entityPath}`;
  const faceBase = `textures/faces/${namespace}/${entityPath}`;

  const facePng = assetResolver.resolveAsset(FACE_NAMESPACE, `${faceBase}.png`);
  if (facePng) {
    return {
      entityId: id,
      status: "resolved",
      kind: "image",
      ref: `${FACE_NAMESPACE}:${faceBase}.png`,
      slice: null,
      sourceType: "face-image",
      asset: facePng
    };
  }

  const faceJson = assetResolver.readJsonAsset?.(FACE_NAMESPACE, `${faceBase}.json`);
  if (faceJson) {
    if (typeof faceJson.texture === "string" && faceJson.texture.trim()) {
      const asset = assetResolver.resolveImage?.(faceJson.texture);
      if (asset) {
        return {
          entityId: id,
          status: "resolved",
          kind: "image",
          ref: faceJson.texture,
          slice: null,
          sourceType: "face-json-texture",
          asset
        };
      }
    }
    if (faceJson.use_mob_texture !== false) {
      const texture = findMobTexture(assetResolver, namespace, entityPath);
      if (texture) {
        return {
          entityId: id,
          status: "resolved",
          kind: "mob_texture",
          ref: `${namespace}:${texture.path}`,
          slice: normalizeSlice(faceJson.slice),
          sourceType: "mob-texture",
          asset: texture.asset
        };
      }
    }
  }

  const fallback = assetResolver.resolveAsset(FACE_NAMESPACE, "textures/faces/normal.png");
  if (fallback) {
    return {
      entityId: id,
      status: "fallback",
      kind: "image",
      ref: FALLBACK_FACE,
      slice: null,
      sourceType: "face-fallback",
      reason: "no face texture for entity; using normal.png",
      asset: fallback
    };
  }
  return {
    entityId: id,
    status: "missing",
    kind: "image",
    ref: null,
    slice: null,
    sourceType: "face-missing",
    reason: "entity face asset not found"
  };
}
