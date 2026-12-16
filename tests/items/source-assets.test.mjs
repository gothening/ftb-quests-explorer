import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  projectRoot
} from "../helpers.mjs";

const sourceRoot = path.join(projectRoot, "source");
const manifestPath = path.join(sourceRoot, "manifest.json");
const assetManifestPath = path.join(sourceRoot, "assets", "manifest.json");

test("source manifest records the real quest statistics without a local absolute path", () => {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.sourceInstance, "[开拓者日志]As We Trailblaze 0.0.7");
  assert.equal(manifest.statistics.snbtFiles, 75);
  assert.equal(manifest.statistics.chapters, 30);
  assert.equal(manifest.statistics.quests, 2929);
  assert.equal(manifest.statistics.tasks, 3524);
  assert.equal(manifest.statistics.rewards, 1981);
  assert.equal(manifest.statistics.questLinks, 11);
  assert.equal(manifest.statistics.rewardTables, 13);
  assert.equal(manifest.statistics.translations, 1947);
  assert.equal(JSON.stringify(manifest).includes("D:\\\\"), false);
  assert.equal(manifest.files.some((file) => file.path === "quests/data.snbt"), true);
});

test("source asset manifest records resolved and missing item provenance", () => {
  const manifest = JSON.parse(fs.readFileSync(assetManifestPath, "utf8"));
  assert.equal(Array.isArray(manifest.items), true);
  assert.equal(manifest.items.length, 2963);

  const iron = manifest.items.find((item) => item.itemId === "minecraft:iron_ingot");
  assert.equal(iron.status, "resolved");
  assert.equal(iron.displayName, "铁锭");
  assert.equal(iron.nameSource, "language");
  assert.equal(iron.texturePath, "minecraft:textures/item/iron_ingot.png");
  assert.equal(iron.modelPath, "models/item/iron_ingot.json");

  const missing = manifest.items.find((item) => item.status === "missing");
  assert.ok(missing);
  assert.equal(missing.texturePath, null);
  assert.equal(typeof missing.reason, "string");
});
