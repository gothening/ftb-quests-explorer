import test from "node:test";
import assert from "node:assert/strict";
import {
  renderMinecraftText,
  setMissingTranslationDiagnostics
} from "../../src/viewer/minecraft-text-renderer.js";
import { parseFtbComponent } from "../../src/viewer/ftb-text-components.js";

test("renders legacy colors and formatting without leaving raw section codes", () => {
  const html = renderMinecraftText({
    resolvedText: {
      raw: "&6gold&r &lbold",
      plainText: "gold bold"
    }
  });
  assert.equal(html.includes("&6"), false);
  assert.equal(html.includes("font-weight:700"), true);
  assert.equal(html.includes("color:#FFAA00"), true);
});

test("renders hex colors", () => {
  const html = renderMinecraftText({
    resolvedText: {
      raw: "&#12AB34hex",
      plainText: "hex"
    }
  });
  assert.equal(html.includes("#12AB34"), true);
});

test("renders JSON text and click events", () => {
  const html = renderMinecraftText({
    resolvedText: {
      json: [{ text: "page", color: "green", clickEvent: { action: "change_page", value: "ABC" } }],
      plainText: "page"
    }
  });
  assert.equal(html.includes("data-click-action=\"change_page\""), true);
  assert.equal(html.includes("page"), true);
});

test("hides missing translation output by default and enables it in diagnostic mode", () => {
  const value = {
    translationKey: "quest.MISSING.title",
    missing: true,
    resolvedText: {
      raw: "",
      plainText: ""
    }
  };
  assert.equal(renderMinecraftText(value).includes("[Missing translation]"), false);

  setMissingTranslationDiagnostics(true);
  try {
    const diagnosticHtml = renderMinecraftText(value);
    assert.equal(diagnosticHtml.includes("[Missing translation]"), true);
    assert.equal(diagnosticHtml.includes("quest.MISSING.title"), true);
  } finally {
    setMissingTranslationDiagnostics(false);
  }
});

test("renders a resolved JSON translation component", () => {
  const html = renderMinecraftText({
    resolvedText: {
      resolvedJson: {
        _resolvedTranslation: "Fallback value"
      },
      plainText: "Fallback value"
    }
  });
  assert.equal(html.includes("Fallback value"), true);
});

test("renders FTB Library embedded image and pagebreak components", () => {
  const html = renderMinecraftText({
    resolvedText: {
      raw: "before {image:ftblibrary:icons/bin width:32 height:32 align:left click_action:none:} {image:_trailblazer:textures/quests/danheng.png width:200 height:100 fit:true} {@pagebreak} after",
      plainText: "before after"
    }
  });
  assert.equal(html.includes("class=\"mc-image mc-align-left\""), true);
  assert.equal(html.includes("width:32px;height:32px;object-fit:fill"), true);
  assert.equal(html.includes("width:200px;height:100px;object-fit:contain"), true);
  assert.equal(html.includes("api/asset?ref=ftblibrary%3Atextures%2Ficons%2Fbin.png"), true);
  assert.equal(html.includes("<hr class=\"ftbq-pagebreak\">"), true);
  assert.equal(html.includes("{image:"), false);
});

test("renders entity components as model placeholders when a 3D model exists and keeps unknown braces as text", () => {
  const html = renderMinecraftText({
    resolvedText: {
      raw: "{entity:minecraft:allay ent_size:0.3 width:100 height:80 align:center} and {unknown:value}",
      plainText: "and"
    }
  });
  assert.equal(html.includes("data-entity-face=\"minecraft:allay\""), true);
  assert.equal(html.includes("data-entity-model=\"minecraft:allay\""), true);
  assert.equal(html.includes("class=\"mc-entity-face mc-align-center mc-entity-model\""), true);
  assert.equal(html.includes("data-entity-width=\"200\""), true);
  assert.equal(html.includes("data-entity-height=\"160\""), true);
  assert.equal(html.includes("&quot;size&quot;:0.3"), true);
  assert.equal(html.includes("width:100px;height:80px"), true);
  assert.equal(html.includes("{unknown:value}"), true);
});

test("keeps entity components without a 3D model on the entity face image", () => {
  const html = renderMinecraftText({
    resolvedText: {
      raw: "{entity:minecraft:polar_bear width:64 height:64 align:left}",
      plainText: ""
    }
  });
  assert.equal(html.includes("class=\"mc-entity-face mc-align-left\""), true);
  assert.equal(html.includes("data-entity-model"), false);
});

test("parses ftbquestsentityvis entity component properties", () => {
  const parsed = parseFtbComponent(
    "{entity:minecraft:pig ent_size:1.5 off_x:0.25 off_y:-0.5 rot:45 spin:FORCE_ON idle:FORCE_OFF walk:BOGUS silhouette:true nbt:eyJhIjoxfQ width:120 height:90 align:right}"
  );
  assert.equal(parsed.component.type, "entity");
  assert.equal(parsed.component.entityId, "minecraft:pig");
  assert.equal(parsed.component.size, 1.5);
  assert.equal(parsed.component.offsetX, 0.25);
  assert.equal(parsed.component.offsetY, -0.5);
  assert.equal(parsed.component.rotation, 45);
  assert.equal(parsed.component.spinMode, "FORCE_ON");
  assert.equal(parsed.component.idleMode, "FORCE_OFF");
  assert.equal(parsed.component.walkMode, "USE_GLOBAL");
  assert.equal(parsed.component.silhouette, true);
  assert.equal(parsed.component.nbt, "{\"a\":1}");
  assert.equal(parsed.component.width, 120);
  assert.equal(parsed.component.height, 90);
  assert.equal(parsed.component.align, "right");
});
