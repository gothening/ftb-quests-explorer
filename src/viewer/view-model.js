import fs from "node:fs";
import path from "node:path";
import {
  mapNodesToObjects,
  normalizeId
} from "../core/model/common.js";
import {
  rewardDisplayName,
  taskDisplayName
} from "../core/model/display-name.js";
import { nodeToJs, serializeSnbt } from "../core/parser/snbt.js";
import {
  TextValue
} from "../core/model/translation.js";
import { resolveEntityFace } from "../core/resolve/entity-resolver.js";
import { resolveFluidIcon } from "../core/resolve/fluid-resolver.js";
import { collectTextComponentRefs } from "./ftb-text-components.js";

function publicEntityFace(face) {
  if (!face) return null;
  return {
    entityId: face.entityId,
    status: face.status,
    kind: face.kind,
    ref: face.ref ?? null,
    slice: face.slice ?? null,
    sourceType: face.sourceType ?? null,
    reason: face.reason ?? null
  };
}

const OVERRIDE_MODES = new Set(["USE_GLOBAL", "FORCE_ON", "FORCE_OFF"]);
const SILHOUETTE_MODES = new Set(["NONE", "UNTIL_AVAILABLE", "UNTIL_COMPLETED"]);

function finiteNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function entityMode(value, allowed, fallback) {
  const name = String(value ?? "").toUpperCase();
  return allowed.has(name) ? name : fallback;
}

// Mirrors the ftbquestsentityvis per-task kill/observation visual options
// (entity_vis_* fields written by KillTaskMixin / ObservationTaskMixin).
function publicEntityOptions(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (!Object.keys(raw).some((key) => key.startsWith("entity_vis_"))) return null;
  return {
    size: finiteNumber(raw.entity_vis_size, 1),
    offsetX: finiteNumber(raw.entity_vis_offset_x, 0),
    offsetY: finiteNumber(raw.entity_vis_offset_y, 0),
    rotation: finiteNumber(raw.entity_vis_rotation, 0),
    spinMode: entityMode(raw.entity_vis_spin_mode, OVERRIDE_MODES, "USE_GLOBAL"),
    idleMode: entityMode(raw.entity_vis_idle_mode, OVERRIDE_MODES, "USE_GLOBAL"),
    walkMode: entityMode(raw.entity_vis_walk_mode, OVERRIDE_MODES, "USE_GLOBAL"),
    silhouetteMode: entityMode(raw.entity_vis_silhouette_mode, SILHOUETTE_MODES, "NONE"),
    useAsQuestIcon: raw.entity_vis_use_as_quest_icon === true,
    nbt: typeof raw.entity_vis_nbt === "string" ? raw.entity_vis_nbt : ""
  };
}

// KillTask getAltIcon() uses `entity`; ObservationTask getAltIcon() uses
// `to_observe` only when observation_type is entity_type (block/other tasks
// keep their normal icon).
function taskEntityId(taskType, raw) {
  if (!raw || typeof raw !== "object") return null;
  if (taskType === "kill" && typeof raw.entity === "string") {
    return raw.entity.trim() || null;
  }
  if (
    taskType === "observation"
    && String(raw.observation_type ?? "").toLowerCase() === "entity_type"
    && typeof raw.to_observe === "string"
  ) {
    const entityId = raw.to_observe.trim();
    return entityId && !entityId.startsWith("#") ? entityId : null;
  }
  return null;
}

function publicFluidIcon(fluid) {
  if (!fluid) return null;
  return {
    fluidId: fluid.fluidId,
    status: fluid.status,
    sourceType: fluid.sourceType ?? null,
    ref: fluid.ref ?? null,
    reason: fluid.reason ?? null
  };
}

function textToJson(text) {
  if (!text) return null;
  const json = text.toJSON();
  return {
    ...json,
    plainText: json.resolvedText?.plainText ?? "",
    resolvedText: json.resolvedText
  };
}

function plainTextToJson(text, locale) {
  if (!text) return null;
  return textToJson(new TextValue({ resolvedValue: text, locale, resolvedLocale: locale }));
}

function localizedTypeName(itemResolver, category, type, fallback) {
  const lower = String(type ?? "").toLowerCase();
  const colon = lower.indexOf(":");
  const keys = colon < 0
    ? [`ftbquests.${category}.ftbquests.${lower}`]
    : [`${lower.slice(0, colon)}.${category}.${lower.slice(colon + 1)}`, `ftbquests.${category}.ftbquests.${lower}`];
  for (const key of keys) {
    const translated = itemResolver?.translateKey?.(key);
    if (translated) return translated;
  }
  return fallback;
}

function firstTaskFallbackTitle(quest, itemResolver) {
  // Mirrors FTBQ Quest.getAltTitle(): the first task's title, where a task
  // without a custom title falls back to its alt title.
  const task = quest.tasks[0];
  if (!task) return itemResolver?.translateKey?.("ftbquests.unnamed") ?? null;
  if (task.title && !task.title.missing) {
    const titleJson = textToJson(task.title);
    if (titleJson?.plainText) return titleJson.plainText;
  }
  const type = String(task.type ?? "item").toLowerCase();
  const translate = (key) => itemResolver?.translateKey?.(key) ?? null;
  const raw = task.raw ? nodeToJs(task.raw) ?? {} : {};
  if (type === "item") {
    const stack = task.item ?? task.icon;
    if (stack?.id) {
      const resolution = itemResolver?.resolve(stack);
      if (resolution?.displayName) return resolution.displayName;
    }
  } else if (type === "kill") {
    if (typeof raw.entity === "string") {
      const [namespace, ...rest] = raw.entity.split(":");
      const entityName = rest.length > 0 ? translate(`entity.${namespace}.${rest.join(":")}`) : null;
      if (entityName) {
        const template = translate("ftbquests.task.ftbquests.kill.title");
        return template
          ? template.replace("%s", String(raw.value ?? 1)).replace("%s", entityName)
          : entityName;
      }
    }
  } else if (type === "fluid") {
    const fluidId = typeof raw.fluid?.id === "string" ? raw.fluid.id : null;
    if (fluidId) {
      const colon = fluidId.indexOf(":");
      const namespace = colon < 0 ? "minecraft" : fluidId.slice(0, colon);
      const path = colon < 0 ? fluidId : fluidId.slice(colon + 1);
      const fluidName = translate(`fluid_type.${namespace}.${path}`)
        ?? translate(`fluid.${namespace}.${path}`)
        ?? translate(`block.${namespace}.${path}`);
      if (fluidName) return fluidName;
    }
  } else if (type === "advancement" && typeof raw.advancement === "string") {
    const colon = raw.advancement.indexOf(":");
    const namespace = colon < 0 ? "minecraft" : raw.advancement.slice(0, colon);
    const path = (colon < 0 ? raw.advancement : raw.advancement.slice(colon + 1)).replaceAll("/", ".");
    const title = translate(`advancements.${namespace}.${path}.title`);
    if (title) return title;
  }
  return translate(`ftbquests.task.ftbquests.${type}`) ?? taskDisplayName(type);
}

function questTitleJson(quest, itemResolver, locale, cache) {
  if (!quest.title?.missing || !itemResolver) return textToJson(quest.title);
  if (cache.has(quest.id)) return cache.get(quest.id);
  const fallback = firstTaskFallbackTitle(quest, itemResolver);
  const title = fallback ? plainTextToJson(fallback, locale) : textToJson(quest.title);
  cache.set(quest.id, title);
  return title;
}

function itemToJson(item, itemResolver = null) {
  if (!item) return null;
  const resolved = itemResolver?.resolve(item) ?? null;
  const resolution = resolved
    ? {
      itemId: resolved.itemId,
      namespace: resolved.namespace,
      displayName: resolved.displayName,
      nameSource: resolved.nameSource,
      nameLocale: resolved.nameLocale,
      translationKey: resolved.translationKey,
      componentId: resolved.componentId,
      status: resolved.status,
      reason: resolved.reason,
      sourceType: resolved.sourceType,
      sourceMod: resolved.sourceMod,
      modelPath: resolved.modelPath,
      modelPaths: resolved.modelPaths,
      models: resolved.models,
      texturePath: resolved.texturePath,
      texture: resolved.texture,
      textureKey: resolved.textureKey,
      blockModel: resolved.blockModel ?? null,
      iconRef: resolved.iconRef ?? null,
      entityFace: publicEntityFace(resolved.entityFace)
    }
    : null;
  return {
    ...item.toJSON(),
    components: item.components ? mapNodesToObjects(item.components) : null,
    raw: item.raw ? nodeToJs(item.raw) : null,
    resolution
  };
}

function rawToJson(raw) {
  return raw ? nodeToJs(raw) : null;
}

function detectInstanceMetadata(questRoot) {
  let current = path.resolve(questRoot);
  let instanceRoot = null;
  for (let depth = 0; depth < 8; depth++) {
    if (fs.existsSync(path.join(current, "mods"))) {
      instanceRoot = current;
      break;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  let ftbQuestsVersion = null;
  if (instanceRoot) {
    const modsDirectory = path.join(instanceRoot, "mods");
    for (const file of fs.readdirSync(modsDirectory)) {
      if (!file.toLowerCase().includes("ftb-quests") || !file.toLowerCase().endsWith(".jar")) continue;
      const match = file.match(/(\d{4}\.\d+\.\d+(?:\.\d+)?)\.jar$/i);
      if (match) {
        ftbQuestsVersion = match[1];
        break;
      }
    }
  }

  return {
    instanceRoot,
    minecraftVersion: "1.21.1",
    ftbQuestsVersion
  };
}

function rewardToJson(reward, book, itemResolver = null) {
  const table = reward.tableId ? book.getRewardTable(reward.tableId) : null;
  const item = itemToJson(reward.item, itemResolver);
  return {
    id: reward.id,
    type: reward.type,
    questId: reward.questId,
    tableId: reward.tableId,
    rewardTableId: table?.id ?? null,
    rewardTableTitle: table ? textToJson(table.title) : null,
    weight: reward.weight,
    hasCustomTitle: reward.hasCustomTitle,
    displayName: item?.resolution?.displayName ?? localizedTypeName(itemResolver, "reward", reward.type, rewardDisplayName(reward.type)),
    title: textToJson(reward.title),
    item,
    icon: itemToJson(reward.icon, itemResolver),
    data: mapNodesToObjects(reward.raw),
    raw: rawToJson(reward.raw),
    unknownFields: [...reward.unknownFields.keys()],
    sourceFile: reward.sourceFile
  };
}

function taskToJson(task, book, itemResolver = null) {
  const item = itemToJson(task.item, itemResolver);
  const raw = task.raw ? nodeToJs(task.raw) : null;
  const assetResolver = itemResolver?.assetResolver ?? null;
  const taskType = String(task.type ?? "").toLowerCase();
  const entityId = taskEntityId(taskType, raw);
  const entityFace = entityId && assetResolver
    ? publicEntityFace(resolveEntityFace(assetResolver, entityId))
    : null;
  const entityOptions = entityId ? publicEntityOptions(raw) : null;
  const fluidIcon = taskType === "fluid" && typeof raw?.fluid?.id === "string" && assetResolver
    ? publicFluidIcon(resolveFluidIcon(assetResolver, raw.fluid.id))
    : null;
  const atlasMilestone = taskType === "trailblazer:atlas_milestone" ? {
    target: Math.max(1, finiteNumber(raw?.target, 1)),
    chapter: typeof raw?.chapter === "string" && raw.chapter.trim() ? raw.chapter.trim().toUpperCase() : null,
    countTag: typeof raw?.count_tag === "string" && raw.count_tag.trim() ? raw.count_tag.trim() : "atlas"
  } : null;
  return {
    id: task.id,
    type: task.type,
    questId: task.questId,
    optional: task.optional,
    hasCustomTitle: task.hasCustomTitle,
    displayName: item?.resolution?.displayName ?? localizedTypeName(itemResolver, "task", task.type, taskDisplayName(task.type)),
    title: textToJson(task.title),
    item,
    icon: itemToJson(task.icon, itemResolver),
    entityFace,
    entityOptions,
    fluidIcon,
    atlasMilestone,
    data: mapNodesToObjects(task.raw),
    raw: rawToJson(task.raw),
    rawSnbt: task.raw ? serializeSnbt(task.raw) : null,
    unknownFields: [...task.unknownFields.keys()],
    sourceFile: task.sourceFile
  };
}

function rewardTableToJson(table, book, itemResolver = null) {
  return {
    id: table.id,
    numericId: table.numericId,
    title: textToJson(table.title),
    order: table.order,
    lootSize: table.lootSize,
    emptyWeight: table.emptyWeight,
    hideTooltip: table.hideTooltip,
    useTitle: table.useTitle,
    sourceFile: table.sourceFile,
    unknownFields: [...table.unknownFields.keys()],
    entries: table.entries.map((entry) => ({
      id: entry.reward.id,
      weight: entry.weight,
      reward: rewardToJson(entry.reward, book, itemResolver)
    }))
  };
}

function questFallbackIcon(quest) {
  for (const task of quest.tasks) {
    if (task.icon) return task.icon;
    if (task.item) return task.item;
  }
  return null;
}

function questToJson(quest, book, chapter, itemResolver = null, locale = "zh_cn", titleCache = new Map()) {
  const dependencies = quest.dependencies.map((id) => {
    const target = book.getQuest(id);
    return {
      id,
      exists: Boolean(target),
      chapterId: target?.chapterId ?? null,
      title: target ? questTitleJson(target, itemResolver, locale, titleCache) : null
    };
  });
  const dependents = book.dependencyGraph.getDependents(quest.id).map((target) => ({
    id: target.id,
    chapterId: target.chapterId,
    title: questTitleJson(target, itemResolver, locale, titleCache)
  }));

  const effectiveIcon = quest.icon ?? questFallbackIcon(quest);
  return {
    id: quest.id,
    chapterId: quest.chapterId,
    sourceFile: quest.sourceFile,
    x: quest.x,
    y: quest.y,
    size: quest.size,
    shape: quest.shape,
    effectiveSize: quest.size > 0 ? quest.size : (chapter?.settings?.defaultQuestSize || 1),
    effectiveShape: quest.shape || chapter?.settings?.defaultQuestShape || "circle",
    icon: itemToJson(effectiveIcon, itemResolver),
    iconSource: quest.icon ? "explicit" : (effectiveIcon ? "first-task" : null),
    title: questTitleJson(quest, itemResolver, locale, titleCache),
    subtitle: textToJson(quest.subtitle),
    description: textToJson(quest.description),
    dependencies,
    dependents,
    depControlPoints: quest.depControlPoints,
    visibility: quest.visibility,
    settings: quest.settings,
    unknownFields: [...quest.unknownFields.keys()],
    raw: rawToJson(quest.raw),
    rawSnbt: quest.raw ? serializeSnbt(quest.raw) : null,
    tasks: quest.tasks.map((task) => taskToJson(task, book, itemResolver)),
    rewards: quest.rewards.map((reward) => rewardToJson(reward, book, itemResolver))
  };
}

function chapterFallbackIcon(chapter) {
  for (const quest of chapter.quests) {
    if (quest.icon) return quest.icon;
    for (const task of quest.tasks) {
      if (task.icon) return task.icon;
      if (task.item) return task.item;
    }
  }
  return null;
}

export function buildViewerModel(book, validation, options = {}) {
  const itemResolver = options.itemResolver ?? null;
  const locale = options.locale ?? book.metadata.locale ?? "zh_cn";
  const questTitleCache = new Map();
  const metadata = options.metadata
    ? {
      instanceRoot: null,
      minecraftVersion: "1.21.1",
      ftbQuestsVersion: null,
      ...options.metadata
    }
    : detectInstanceMetadata(book.metadata.root);
  const chapterMap = new Map(book.chapters.map((chapter) => [normalizeId(chapter.id), chapter]));

  const chapters = book.chapters.map((chapter) => {
    const fallbackIcon = chapterFallbackIcon(chapter);
    const explicitIcon = itemToJson(chapter.icon ?? fallbackIcon, itemResolver);
    // A custom icon whose texture was removed with its mod would leave the
    // chapter blank in the sidebar, so fall back to the first quest icon.
    const useFallback = Boolean(itemResolver && fallbackIcon)
      && explicitIcon?.resolution?.status !== "resolved";
    return {
      id: chapter.id,
      filename: chapter.filename,
      groupId: chapter.groupId,
      order: chapter.order,
      icon: useFallback ? itemToJson(fallbackIcon, itemResolver) : explicitIcon,
      iconSource: chapter.icon
        ? (useFallback ? "first-quest" : "explicit")
        : (fallbackIcon ? "first-quest" : null),
      title: textToJson(chapter.title),
      subtitle: textToJson(chapter.subtitle),
      sourceFile: chapter.sourceFile,
      settings: chapter.settings,
      unknownFields: [...chapter.unknownFields.keys()],
      questCount: chapter.quests.length,
      questIds: chapter.quests.map((quest) => quest.id),
      imageIds: chapter.images.map((image) => image.id),
      questLinkIds: chapter.questLinks.map((link) => link.id)
    };
  });

  // FTBQ orders chapters by order_index inside a group and shows the default
  // (ungrouped) group first; both are invisible unless mirrored here.
  const orderedChapterIds = (list) => [...list]
    .sort((left, right) => (left.order - right.order)
      || String(left.filename ?? "").localeCompare(String(right.filename ?? "")))
    .map((chapter) => chapter.id);
  const groups = book.chapterGroups.map((group) => ({
    id: group.id,
    title: textToJson(group.title),
    chapterIds: orderedChapterIds(group.chapters)
  }));
  const groupedChapterIds = new Set(groups.flatMap((group) => group.chapterIds));
  const ungroupedChapterIds = orderedChapterIds(
    chapters.filter((chapter) => !groupedChapterIds.has(chapter.id))
  );
  if (ungroupedChapterIds.length > 0) {
    groups.unshift({
      id: "",
      title: null,
      ungrouped: true,
      chapterIds: ungroupedChapterIds
    });
  }

  const quests = book.quests.map((quest) => questToJson(
    quest,
    book,
    chapterMap.get(normalizeId(quest.chapterId)),
    itemResolver,
    locale,
    questTitleCache
  ));
  const tasks = book.tasks.map((task) => taskToJson(task, book, itemResolver));
  const rewards = book.rewards.map((reward) => rewardToJson(reward, book, itemResolver));
  const rewardTables = book.rewardTables.map((table) => rewardTableToJson(table, book, itemResolver));
  const questLinks = book.questLinks.map((link) => {
    const target = book.getQuest(link.targetId);
    return {
      id: link.id,
      chapterId: book.chapters.find((chapter) => chapter.questLinks.includes(link))?.id ?? null,
      targetId: link.targetId,
      targetExists: Boolean(target),
      targetChapterId: target?.chapterId ?? null,
      targetTitle: target ? questTitleJson(target, itemResolver, locale, questTitleCache) : null,
      x: link.x,
      y: link.y,
      shape: link.shape,
      size: link.size,
      sourceFile: link.sourceFile,
      unknownFields: [...link.unknownFields.keys()],
      raw: rawToJson(link.raw)
    };
  });
  const images = book.images.map((image) => {
    const dependency = image.dependencyId ? book.getQuest(image.dependencyId) : null;
    return {
      id: image.id,
      chapterId: book.chapters.find((chapter) => chapter.images.includes(image))?.id ?? null,
      image: image.image,
      x: image.x,
      y: image.y,
      width: image.width,
      height: image.height,
      rotation: image.rotation,
      dependencyId: image.dependencyId,
      dependencyExists: Boolean(dependency),
      dependencyTitle: dependency ? questTitleJson(dependency, itemResolver, locale, questTitleCache) : null,
      settings: {
        clickAction: image.clickAction,
        dev: image.dev,
        corner: image.corner,
        positionLocked: image.positionLocked,
        textOnImage: image.textOnImage,
        textShadow: image.textShadow,
        textInset: image.textInset,
        textHorizontalAlign: image.textHorizontalAlign,
        textVerticalAlign: image.textVerticalAlign
      },
      sourceFile: image.sourceFile,
      unknownFields: [...image.unknownFields.keys()],
      raw: rawToJson(image.raw)
    };
  });

  const edges = book.dependencyGraph.edges.map((edge) => ({
    ...edge,
    fromChapterId: edge.fromChapterId,
    toChapterId: edge.toChapterId
  }));
  const translations = [...book.translations.entries()].map(([locale, table]) => ({
    locale,
    entries: [...table.entries.entries()].map(([key, entry]) => ({
      key,
      value: entry.value
    }))
  }));

  const assetResolver = itemResolver?.assetResolver ?? options.assetResolver ?? null;
  const entityIds = new Set();
  const addFace = (face) => {
    if (face?.entityId) entityIds.add(face.entityId);
  };
  const addTextEntities = (textValue) => {
    for (const id of collectTextComponentRefs(textValue).entities) entityIds.add(id);
  };
  for (const task of tasks) {
    addFace(task.entityFace);
    addFace(task.icon?.resolution?.entityFace);
    addFace(task.item?.resolution?.entityFace);
    addTextEntities(task.title);
  }
  for (const reward of rewards) {
    addFace(reward.icon?.resolution?.entityFace);
    addFace(reward.item?.resolution?.entityFace);
    addTextEntities(reward.title);
  }
  for (const table of rewardTables) {
    addTextEntities(table.title);
    for (const entry of table.entries) {
      addFace(entry.reward?.icon?.resolution?.entityFace);
      addFace(entry.reward?.item?.resolution?.entityFace);
    }
  }
  for (const quest of quests) {
    addFace(quest.icon?.resolution?.entityFace);
    addTextEntities(quest.title);
    addTextEntities(quest.subtitle);
    addTextEntities(quest.description);
    for (const task of quest.tasks) {
      addFace(task.entityFace);
      addFace(task.icon?.resolution?.entityFace);
      addFace(task.item?.resolution?.entityFace);
      addTextEntities(task.title);
    }
    for (const reward of quest.rewards) {
      addFace(reward.icon?.resolution?.entityFace);
      addFace(reward.item?.resolution?.entityFace);
      addTextEntities(reward.title);
    }
  }
  for (const chapter of chapters) {
    addFace(chapter.icon?.resolution?.entityFace);
    addTextEntities(chapter.title);
    addTextEntities(chapter.subtitle);
  }
  const entityFaces = {};
  if (assetResolver) {
    for (const entityId of [...entityIds].sort()) {
      const face = publicEntityFace(resolveEntityFace(assetResolver, entityId));
      if (face?.ref) entityFaces[entityId] = face;
    }
  }

  return {
    readonly: true,
    metadata: {
      root: book.metadata.root,
      version: book.data?.version ?? null,
      fallbackLocale: book.data?.fallbackLocale ?? null,
      locale: options.locale ?? book.metadata.locale ?? null,
      locales: [...book.translations.keys()],
      minecraftVersion: metadata.minecraftVersion,
      ftbQuestsVersion: metadata.ftbQuestsVersion,
      instanceRoot: metadata.instanceRoot,
      counts: {
        ...book.metadata.counts,
        translations: [...book.translations.entries()].reduce((sum, [, table]) => sum + table.size, 0)
      }
    },
    chapters,
    groups,
    quests,
    tasks,
    rewards,
    rewardTables,
    questLinks,
    images,
    edges,
    translations,
    entityFaces,
    diagnostics: validation.toJSON()
  };
}

export function createViewerIndex(model) {
  const chapterById = new Map(model.chapters.map((chapter) => [normalizeId(chapter.id), chapter]));
  const questById = new Map(model.quests.map((quest) => [normalizeId(quest.id), quest]));
  const taskById = new Map(model.tasks.map((task) => [normalizeId(task.id), task]));
  const rewardById = new Map(model.rewards.map((reward) => [normalizeId(reward.id), reward]));
  const rewardTableById = new Map(model.rewardTables.map((table) => [normalizeId(table.id), table]));

  return {
    chapterById,
    questById,
    taskById,
    rewardById,
    rewardTableById,
    model
  };
}
