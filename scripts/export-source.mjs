import { readdir, readFile, writeFile, stat } from "node:fs/promises";
import { join, relative, extname } from "node:path";

const root = process.cwd();
const output = join(root, "SOURCE_CODE.md");
const excludedDirs = new Set([".git", "node_modules", "dist", "build", ".webdev", "coverage", ".cache"]);
const excludedFiles = new Set(["SOURCE_CODE.md"]);
const allowed = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".json", ".css", ".html", ".sql", ".md",
  ".yml", ".yaml", ".toml", ".xml", ".svg", ".webmanifest", ".config", ".gitignore",
]);

async function collect(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") && ![".env.example", ".gitignore"].includes(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!excludedDirs.has(entry.name)) files.push(...await collect(full));
      continue;
    }
    if (excludedFiles.has(entry.name) || entry.name === ".env" || entry.name.startsWith(".env.") && entry.name !== ".env.example") continue;
    const extension = extname(entry.name);
    if (allowed.has(extension) || ["Dockerfile", "LICENSE", "README"].includes(entry.name)) {
      const info = await stat(full);
      if (info.size <= 1_000_000) files.push(full);
    }
  }
  return files.sort();
}

const files = await collect(root);
const sections = [
  "# Исходный код приложения «Дни рождения»\n\nЭтот файл сгенерирован командой `pnpm export:source`. Секреты, `.env`, `node_modules`, `dist` и бинарные файлы сюда не попадают. После изменений запустите эту команду снова.\n",
];
for (const file of files) {
  const rel = relative(root, file).replaceAll("\\", "/");
  const content = await readFile(file, "utf8");
  sections.push(`\n---\n\n## ${rel}\n\n\`\`\`text\n${content.replaceAll("```", "``\\`")}\n\`\`\`\n`);
}
await writeFile(output, sections.join("\n"), "utf8");
console.log(`Wrote ${relative(root, output)} from ${files.length} files`);
