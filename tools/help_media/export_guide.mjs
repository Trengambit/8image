#!/usr/bin/env node
/**
 * Regenerate frontend/public/help/8image-help-guide.txt from the same content
 * modules that render /help (helpContent.js + helpMedia.js + guideText.js).
 *
 *   node tools/help_media/export_guide.mjs
 *
 * Run this after editing help copy so the downloadable guide stays in sync.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildGuideText } from "../../frontend/src/pages/help/guideText.js";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, "../../frontend/public/help");
mkdirSync(outDir, { recursive: true });
const outFile = resolve(outDir, "8image-help-guide.txt");

const text = buildGuideText();
if (!text || text.length < 5000) {
  throw new Error("Guide text looks unexpectedly short — refusing to overwrite.");
}
writeFileSync(outFile, text, "utf8");
const kb = (Buffer.byteLength(text, "utf8") / 1024).toFixed(1);
console.log(`Wrote ${outFile} (${kb} KB, ${text.split("\n").length} lines)`);
