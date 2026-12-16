const WATER_BUCKET = "minecraft:textures/item/water_bucket.png";

function parseFluidId(fluidId) {
  const value = String(fluidId ?? "").trim();
  if (!value) return null;
  const colon = value.indexOf(":");
  if (colon < 0) return { namespace: "minecraft", path: value };
  return {
    namespace: value.slice(0, colon).toLowerCase(),
    path: value.slice(colon + 1).replace(/^\/+/, "")
  };
}

function fluidBases(fluidPath) {
  const bases = [];
  const add = (value) => {
    if (value && !bases.includes(value)) bases.push(value);
  };
  add(fluidPath);
  let base = fluidPath;
  if (base.startsWith("still_")) base = base.slice("still_".length);
  if (base.startsWith("fluid_")) base = base.slice("fluid_".length);
  if (base.endsWith("_still")) base = base.slice(0, -"_still".length);
  add(base);
  return bases;
}

export function resolveFluidIcon(assetResolver, fluidId) {
  if (!assetResolver) return null;
  const parsed = parseFluidId(fluidId);
  if (!parsed) return null;
  const id = `${parsed.namespace}:${parsed.path}`;
  const bases = fluidBases(parsed.path);
  const candidates = [];
  for (const base of bases) candidates.push({ path: `textures/block/${base}_still.png`, sourceType: "fluid-still" });
  for (const base of bases) candidates.push({ path: `textures/item/${base}_bucket.png`, sourceType: "fluid-bucket" });
  for (const candidate of candidates) {
    const asset = assetResolver.resolveAsset(parsed.namespace, candidate.path);
    if (!asset) continue;
    return {
      fluidId: id,
      status: "resolved",
      sourceType: candidate.sourceType,
      ref: `${parsed.namespace}:${candidate.path}`,
      asset
    };
  }
  const fallback = assetResolver.resolveAsset("minecraft", "textures/item/water_bucket.png");
  if (fallback) {
    return {
      fluidId: id,
      status: "fallback",
      sourceType: "fluid-fallback",
      ref: WATER_BUCKET,
      reason: "no still or bucket texture for fluid; using water_bucket.png",
      asset: fallback
    };
  }
  return {
    fluidId: id,
    status: "missing",
    sourceType: "fluid-missing",
    ref: null,
    reason: "fluid texture not found"
  };
}
