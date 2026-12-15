import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadQuestBook } from "../src/core/parser/ftbq-loader.js";

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const fixturesRoot = path.join(projectRoot, "fixtures", "ftbquests-2101");
export const realFixture = path.join(fixturesRoot, "real");
export const syntheticFixture = path.join(fixturesRoot, "synthetic");

function resolveActualQuestRoot() {
  const candidates = [
    process.env.FTBQ_QUEST_ROOT ? path.resolve(process.env.FTBQ_QUEST_ROOT) : null,
    path.resolve(projectRoot, "..", "config", "ftbquests", "quests"),
    path.join(projectRoot, "source", "quests")
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(path.join(candidate, "data.snbt"))) ?? candidates[0];
}

export const actualQuestRoot = resolveActualQuestRoot();

export function loadRealFixture(options = {}) {
  return loadQuestBook(realFixture, options);
}

export function loadSyntheticFixture(options = {}) {
  return loadQuestBook(syntheticFixture, options);
}

export function loadActualBook(options = {}) {
  return loadQuestBook(actualQuestRoot, options);
}
