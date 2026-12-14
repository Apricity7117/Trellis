import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export function getSettingsTemplate(): string {
  return readFileSync(join(__dirname, "settings.json"), "utf-8");
}
