import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  resolveItemIconDetailed
} from "../../src/core/resolve/model-resolver.js";
import {
  createResourceResolver
} from "../../src/server/resource-resolver.js";
import {
  projectRoot
} from "../helpers.mjs";

const sourceRoot = path.join(projectRoot, "source");
const resolver = createResourceResolver(sourceRoot, "1.21.1", { assetRoots: [sourceRoot] });

test("resolves a vanilla item through model parent and texture variables", () => {
  const resolved = resolveItemIconDetailed(resolver, "minecraft:iron_ingot");
  assert.equal(resolved.status, "resolved");
  assert.equal(resolved.sourceType, "model");
  assert.equal(resolved.modelPath, "models/item/iron_ingot.json");
  assert.equal(resolved.modelPaths.includes("minecraft:models/item/generated.json"), true);
  assert.equal(resolved.texturePath, "minecraft:textures/item/iron_ingot.png");
});

test("resolves a block-backed mod item through its item and block model chain", () => {
  const resolved = resolveItemIconDetailed(resolver, "ae2:creative_energy_cell");
  assert.equal(resolved.status, "resolved");
  assert.equal(resolved.sourceType, "model");
  assert.equal(resolved.modelPaths.includes("ae2:models/block/creative_energy_cell.json"), true);
  assert.equal(resolved.texturePath, "ae2:textures/block/creative_energy_cell.png");
});

test("reports a missing static texture for a runtime-rendered model", () => {
  const resolved = resolveItemIconDetailed(resolver, "mekanism:creative_energy_cube");
  assert.equal(resolved.status, "missing");
  assert.equal(resolved.reason, "builtin model requires runtime rendering");
  assert.equal(resolved.texturePath, undefined);
});

test("exposes the full block model elements and resolved textures for block-backed items", () => {
  const resolved = resolveItemIconDetailed(resolver, "minecraft:furnace");
  assert.equal(resolved.status, "resolved");
  assert.equal(Array.isArray(resolved.blockModel?.elements), true);
  assert.equal(resolved.blockModel.elements.length > 0, true);
  assert.equal(Object.values(resolved.blockModel.textures).includes("minecraft:textures/block/furnace_front.png"), true);
});
