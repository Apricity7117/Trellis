import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export interface TemplateFile {
  targetPath: string;
  content: string;
}

export function getHooksConfig(): TemplateFile {
  return {
    targetPath: "config.json",
    content: readFileSync(join(__dirname, "config.json"), "utf-8"),
  };
}
