import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function readTemplate(relativePath: string): string {
  return readFileSync(join(__dirname, relativePath), "utf-8");
}

export interface TemplateFile {
  targetPath: string;
  content: string;
}

export function getSettingsTemplate(): TemplateFile {
  return {
    targetPath: "settings.json",
    content: readTemplate("settings.json"),
  };
}

export function getRulesTemplate(): TemplateFile {
  return {
    targetPath: "rules/trellis.md",
    content: readTemplate("rules/trellis.md"),
  };
}
