import { normalizeImageRef } from "../core/resolve/item-resolver.js";

function parseProperties(tokens) {
  const properties = {};
  for (const token of tokens) {
    const colon = token.indexOf(":");
    if (colon <= 0) continue;
    let value = token.slice(colon + 1);
    while (value.endsWith(":")) value = value.slice(0, -1);
    properties[token.slice(0, colon)] = value;
  }
  return properties;
}

function numberProperty(properties, key, fallback) {
  const value = Number(properties[key]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function parseComponent(inner) {
  const trimmed = inner.trim();
  if (trimmed === "@pagebreak") return { type: "pagebreak" };
  const tokens = trimmed.split(/\s+/);
  const first = tokens[0];
  const colon = first.indexOf(":");
  if (colon <= 0) return null;
  const type = first.slice(0, colon);
  const value = first.slice(colon + 1);
  if (!value) return null;
  if (type !== "image" && type !== "entity") return null;
  const properties = parseProperties(tokens.slice(1));
  const width = numberProperty(properties, "width", 100);
  const height = numberProperty(properties, "height", 100);
  const align = ["left", "center", "right"].includes(properties.align) ? properties.align : "center";
  if (type === "image") {
    const ref = normalizeImageRef(value);
    if (!ref) return null;
    const clickAction = properties.click_action && properties.click_action !== "none"
      ? properties.click_action
      : null;
    return {
      type: "image",
      rawRef: value,
      ref: ref.ref,
      width,
      height,
      align,
      fit: properties.fit === "true",
      clickAction
    };
  }
  return {
    type: "entity",
    entityId: value,
    width,
    height,
    align,
    size: Number(properties.ent_size) || null
  };
}

export function parseFtbComponent(source, start = 0) {
  if (source[start] !== "{") return null;
  const close = source.indexOf("}", start + 1);
  if (close < 0) return null;
  const component = parseComponent(source.slice(start + 1, close));
  if (!component) return null;
  return { component, end: close + 1 };
}

function collectStrings(value, output, depth = 0) {
  if (depth > 8 || value == null) return;
  if (typeof value === "string") {
    output.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) collectStrings(entry, output, depth + 1);
    return;
  }
  if (typeof value !== "object") return;
  for (const key of ["plainText", "rawText", "raw", "resolvedText", "resolvedJson", "json", "text", "extra", "with"]) {
    collectStrings(value[key], output, depth + 1);
  }
}

export function collectTextComponentRefs(textValue) {
  const strings = [];
  collectStrings(textValue, strings);
  const images = new Set();
  const entities = new Set();
  for (const text of strings) {
    if (!text.includes("{")) continue;
    for (const match of text.matchAll(/\{image:([^\s}]+)[^}]*\}/g)) {
      const normalized = normalizeImageRef(match[1]);
      if (normalized) images.add(normalized.ref);
    }
    for (const match of text.matchAll(/\{entity:([^\s}]+)[^}]*\}/g)) {
      entities.add(match[1]);
    }
  }
  return { images: [...images], entities: [...entities] };
}
