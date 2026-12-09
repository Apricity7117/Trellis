/**
 * Antigravity templates
 *
 * Directory structure:
 *   antigravity/
 *   └── hooks.json   # Hooks configuration (named hook "trellis" with SessionStart)
 */

import { createTemplateReader } from "../template-utils.js";

const { getConfig } = createTemplateReader(import.meta.url);

export const getHooksConfig = (): string => getConfig("hooks.json");
