import test from "node:test";
import assert from "node:assert/strict";
import { ENTITY_MODELS } from "../../src/viewer/entity-models.js";
import {
  computeEntityMesh,
  drawEntityMesh,
  entityModelFor,
  hasEntityModel,
  normalizeEntityOptions,
  textureAffine
} from "../../src/viewer/entity-model-renderer.js";

const zombie = () => ENTITY_MODELS.entities["minecraft:zombie"];

function faceRange(mesh, axis) {
  const values = mesh.faces.flatMap((face) => face.points.map((point) => point[axis]));
  return [Math.min(...values), Math.max(...values)];
}

function stubContext() {
  const calls = [];
  const context = {
    calls,
    save: () => calls.push("save"),
    restore: () => calls.push("restore"),
    beginPath: () => calls.push("beginPath"),
    moveTo: (x, y) => calls.push(["moveTo", x, y]),
    lineTo: (x, y) => calls.push(["lineTo", x, y]),
    closePath: () => calls.push("closePath"),
    clip: () => calls.push("clip"),
    fill: () => calls.push(["fill", context.fillStyle]),
    setTransform: (...values) => calls.push(["setTransform", ...values]),
    drawImage: (image, x, y) => calls.push(["drawImage", image, x, y])
  };
  return context;
}

test("entity model data covers the vanilla entities used by quest icons", () => {
  assert.equal(Object.keys(ENTITY_MODELS.entities).length, 35);
  const totalFaces = Object.values(ENTITY_MODELS.entities)
    .reduce((sum, model) => sum + model.layers.reduce((layerSum, layer) => layerSum + layer.faces.length, 0), 0);
  assert.equal(totalFaces, 2574);
  assert.equal(zombie().layers.reduce((sum, layer) => sum + layer.faces.length, 0), 42);
  assert.equal(ENTITY_MODELS.entities["minecraft:armor_stand"].layers[0].texture, "minecraft:textures/entity/armorstand/wood.png");
  assert.equal(ENTITY_MODELS.entities["minecraft:ender_dragon"].layers.length, 1);
  assert.deepEqual(
    ENTITY_MODELS.entities["minecraft:bogged"].layers.map((layer) => layer.texture),
    [
      "minecraft:textures/entity/skeleton/bogged.png",
      "minecraft:textures/entity/skeleton/bogged_overlay.png"
    ]
  );
  assert.equal(hasEntityModel("minecraft:zombie"), true);
  assert.equal(hasEntityModel("touhou_little_maid:maid"), false);
  assert.equal(entityModelFor(null), null);
});

test("normalizes entity visual options like the mod defaults", () => {
  assert.deepEqual(normalizeEntityOptions(), { size: 1, offsetX: 0, offsetY: 0, rotation: 0, silhouette: false });
  assert.deepEqual(
    normalizeEntityOptions({ size: 0, offsetX: "0.25", rotation: -15, silhouette: 1 }),
    { size: 0.01, offsetX: 0.25, offsetY: 0, rotation: -15, silhouette: true }
  );
});

test("projects and culls entity faces into a static three-quarter view", () => {
  const mesh = computeEntityMesh(zombie());
  assert.equal(mesh.width, 128);
  assert.equal(mesh.height, 128);
  assert.equal(mesh.faces.length, 21);
  assert.equal(mesh.faces.length < 42, true);
  for (const face of mesh.faces) {
    assert.equal(face.points.length, 4);
    for (const point of face.points) assert.equal(point.every(Number.isFinite), true);
    assert.equal(face.shade >= 0 && face.shade <= 0.5, true);
  }
  const [minX, maxX] = faceRange(mesh, 0);
  const [minY, maxY] = faceRange(mesh, 1);
  assert.equal(minX >= 0 && maxX <= 128, true);
  assert.equal(minY >= 0 && maxY <= 128, true);
});

test("applies size, offsets, rotation and render size to the mesh", () => {
  const base = computeEntityMesh(zombie());
  const [baseMinX, baseMaxX] = faceRange(base, 0);
  const [baseMinY] = faceRange(base, 1);

  const doubled = computeEntityMesh(zombie(), { size: 2 });
  const [doubleMinX, doubleMaxX] = faceRange(doubled, 0);
  assert.ok(Math.abs((doubleMaxX - doubleMinX) - (baseMaxX - baseMinX) * 2) < 0.2);

  const shifted = computeEntityMesh(zombie(), { offsetX: 0.25, offsetY: 0.5 });
  const [shiftedMinX, shiftedMaxX] = faceRange(shifted, 0);
  const [shiftedMinY] = faceRange(shifted, 1);
  assert.ok(Math.abs((shiftedMaxX - shiftedMinX) - (baseMaxX - baseMinX)) < 0.2);
  assert.ok(Math.abs((shiftedMinX - baseMinX) - 32) < 0.2);
  assert.ok(Math.abs((shiftedMinY - baseMinY) + 64) < 0.2);

  const rotated = computeEntityMesh(zombie(), { rotation: 90 });
  assert.equal(rotated.faces.length > 0, true);
  assert.notDeepEqual(rotated.faces[0].points[0], base.faces[0].points[0]);
  const [rotatedMinX, rotatedMaxX] = faceRange(rotated, 0);
  assert.equal(rotatedMinX >= 0 && rotatedMaxX <= 128, true);

  const wide = computeEntityMesh(zombie(), { width: 200, height: 100 });
  assert.deepEqual([wide.width, wide.height], [200, 100]);
  const [, wideMaxY] = faceRange(wide, 1);
  assert.equal(wideMaxY <= 100, true);
});

test("builds a texture-to-quad affine transform and rejects degenerate quads", () => {
  assert.deepEqual(textureAffine([0, 0], [10, 0], [0, 10], [0, 0], [1, 0], [0, 1]), [10, 0, 0, 10, 0, 0]);
  assert.equal(textureAffine([0, 0], [10, 0], [0, 10], [0, 0], [1, 1], [2, 2]), null);
});

test("draws textured faces, or a flat black silhouette when requested", () => {
  const mesh = computeEntityMesh(zombie());
  const images = new Map([[zombie().layers[0].texture, { width: 64, height: 64 }]]);

  const textured = stubContext();
  drawEntityMesh(textured, mesh, images, {});
  const draws = textured.calls.filter((call) => Array.isArray(call) && call[0] === "drawImage");
  const transforms = textured.calls.filter((call) => Array.isArray(call) && call[0] === "setTransform");
  assert.equal(draws.length, mesh.faces.length);
  assert.equal(transforms.length, mesh.faces.length);

  const silhouette = stubContext();
  drawEntityMesh(silhouette, mesh, images, { silhouette: true });
  const fills = silhouette.calls.filter((call) => Array.isArray(call) && call[0] === "fill");
  assert.equal(fills.length, mesh.faces.length);
  assert.equal(fills.every((call) => call[1] === "#000"), true);
  assert.equal(silhouette.calls.some((call) => Array.isArray(call) && call[0] === "drawImage"), false);
});
