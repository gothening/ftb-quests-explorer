import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { resolveEntityFace } from "../../src/core/resolve/entity-resolver.js";
import { resolveFluidIcon } from "../../src/core/resolve/fluid-resolver.js";
import { createResourceResolver } from "../../src/server/resource-resolver.js";
import { createItemResolver } from "../../src/core/resolve/item-resolver.js";
import { nodeToJs } from "../../src/core/parser/snbt.js";
import { loadActualBook, projectRoot } from "../helpers.mjs";

const sourceRoot = path.join(projectRoot, "source");
const resolver = createResourceResolver(sourceRoot, "1.21.1", { assetRoots: [sourceRoot] });

test("resolves a direct FTB Library face PNG", () => {
  const face = resolveEntityFace(resolver, "minecraft:slime");
  assert.equal(face.status, "resolved");
  assert.equal(face.kind, "image");
  assert.equal(face.ref, "ftblibrary:textures/faces/minecraft/slime.png");
});

test("resolves a mob-texture face through its JSON slice", () => {
  const face = resolveEntityFace(resolver, "minecraft:cave_spider");
  assert.equal(face.status, "resolved");
  assert.equal(face.kind, "mob_texture");
  assert.equal(face.ref, "minecraft:textures/entity/spider/cave_spider.png");
  assert.deepEqual(face.slice, { x: 40, y: 12, width: 8, height: 8 });
});

test("falls back to normal.png when an entity has no face config", () => {
  const face = resolveEntityFace(resolver, "minecraft:armor_stand");
  assert.equal(face.status, "fallback");
  assert.equal(face.ref, "ftblibrary:textures/faces/normal.png");
});

test("resolves fluid icons as still, then bucket, then water bucket", () => {
  const still = resolveFluidIcon(resolver, "enderio:fluid_nutrient_distillation_still");
  assert.equal(still.sourceType, "fluid-still");
  assert.equal(still.ref, "enderio:textures/block/nutrient_distillation_still.png");
  const bucket = resolveFluidIcon(resolver, "mekanismelements:helium");
  assert.equal(bucket.sourceType, "fluid-bucket");
  assert.equal(bucket.ref, "mekanismelements:textures/item/helium_bucket.png");
  const fallback = resolveFluidIcon(resolver, "mekanism:hydrogen");
  assert.equal(fallback.status, "fallback");
  assert.equal(fallback.ref, "minecraft:textures/item/water_bucket.png");
});

test("resolves custom icons from gui/sprites when the textures path misses", () => {
  const station = resolver.resolveImage("ad_astra:space_station");
  assert.ok(station);
  assert.equal(station.source.endsWith("space_station.png"), true);
  assert.ok(resolver.resolveImage("resourcefulconfig:cross"));
});

test("ftbquests:entity_face component icon resolves to an entity face", () => {
  const book = loadActualBook();
  const owner = [...book.quests, ...book.chapters]
    .find((entry) => typeof nodeToJs(entry.icon?.getComponent?.("ftbquests:entity_face")) === "string");
  assert.ok(owner);
  const itemResolver = createItemResolver(resolver, { locale: "zh_cn", fallbackLocale: "en_us" });
  const resolved = itemResolver.resolve(owner.icon);
  assert.equal(resolved.sourceType, "component-entity-face");
  assert.equal(resolved.status, "resolved");
  assert.equal(resolved.entityFace.entityId, "minecraft:armor_stand");
  assert.equal(resolved.iconRef, "ftblibrary:textures/faces/normal.png");
});
