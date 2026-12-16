import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Regenerates src/viewer/entity-models.js from the 1.21.1 vanilla client jar.
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const instanceRoot = process.env.FTBQ_INSTANCE_ROOT
  ? path.resolve(process.env.FTBQ_INSTANCE_ROOT)
  : path.resolve(projectRoot, "..");
const minecraftRoot = path.resolve(instanceRoot, "..", "..");
const versionJson = path.join(minecraftRoot, "versions", "1.21.1", "1.21.1.json");
const officialJar = path.join(minecraftRoot, "libraries", "net", "minecraft", "client", "1.21.1", "client-1.21.1-official.jar");
const sourceFile = path.join(projectRoot, "tools", "java", "EntityModelExtractor.java");
const outputFile = path.join(projectRoot, "src", "viewer", "entity-models.js");

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!fs.existsSync(versionJson)) fail(`1.21.1 version json not found: ${versionJson}`);
if (!fs.existsSync(officialJar)) fail(`Official client jar not found: ${officialJar}`);

const libraries = JSON.parse(fs.readFileSync(versionJson, "utf8")).libraries ?? [];
const classpath = [
  officialJar,
  ...libraries
    .map((library) => library.downloads?.artifact?.path)
    .filter(Boolean)
    .map((relative) => path.join(minecraftRoot, "libraries", relative))
    .filter((file) => fs.existsSync(file))
].join(path.delimiter);

function findJdk21() {
  const candidates = [process.env.JAVA_HOME, process.env.JDK21_HOME].filter(Boolean);
  for (const base of [
    "C:/Program Files/Eclipse Adoptium",
    "C:/Program Files/Java",
    "/usr/lib/jvm",
    "/Library/Java/JavaVirtualMachines"
  ]) {
    if (!fs.existsSync(base)) continue;
    for (const entry of fs.readdirSync(base)) {
      if (entry.includes("21")) candidates.push(path.join(base, entry));
    }
  }
  for (const home of candidates) {
    const javac = path.join(home, "bin", process.platform === "win32" ? "javac.exe" : "javac");
    if (!fs.existsSync(javac)) continue;
    const version = spawnSync(javac, ["-version"], { encoding: "utf8" });
    if (`${version.stdout}${version.stderr}`.includes(" 21.")) return home;
  }
  return null;
}

const jdk = findJdk21();
if (!jdk) fail("JDK 21 not found; set JAVA_HOME to a JDK 21 installation.");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "entity-model-extractor-"));
try {
  const javac = path.join(jdk, "bin", process.platform === "win32" ? "javac.exe" : "javac");
  const java = path.join(jdk, "bin", process.platform === "win32" ? "java.exe" : "java");
  const compile = spawnSync(javac, ["-proc:none", "-encoding", "UTF-8", "-cp", classpath, "-d", tempDir, sourceFile], {
    stdio: "inherit"
  });
  if (compile.status !== 0) fail("javac failed");
  const run = spawnSync(java, ["-cp", `${tempDir}${path.delimiter}${classpath}`, "EntityModelExtractor", outputFile], {
    stdio: "inherit"
  });
  if (run.status !== 0) fail("EntityModelExtractor failed");
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}

console.log(`Wrote ${path.relative(projectRoot, outputFile)}`);
