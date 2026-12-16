import test from "node:test";
import assert from "node:assert/strict";
import {
  renderMinecraftText,
  setMissingTranslationDiagnostics
} from "../../src/viewer/minecraft-text-renderer.js";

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

test("renders entity components as entity face images and keeps unknown braces as text", () => {
  const html = renderMinecraftText({
    resolvedText: {
      raw: "{entity:minecraft:allay ent_size:0.3 width:100 height:80 align:center} and {unknown:value}",
      plainText: "and"
    }
  });
  assert.equal(html.includes("data-entity-face=\"minecraft:allay\""), true);
  assert.equal(html.includes("class=\"mc-entity-face mc-align-center\""), true);
  assert.equal(html.includes("width:100px;height:80px"), true);
  assert.equal(html.includes("{unknown:value}"), true);
});
