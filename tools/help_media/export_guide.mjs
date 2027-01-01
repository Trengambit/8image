#!/usr/bin/env node
/**
 * Regenerate frontend/public/help/8image-help-guide.txt from the same content
 * modules that render /help (helpContent.js + helpMedia.js + guideText.js).
 *
 *   node tools/help_media/export_guide.mjs
 *
 * Run this after editing help copy so the downloadable guide stays in sync.
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { DEMOS } from "../../frontend/src/pages/help/helpMedia.js";
import { buildGuideText } from "../../frontend/src/pages/help/guideText.js";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, "../../frontend/public/help");
mkdirSync(outDir, { recursive: true });
const outFile = resolve(outDir, "8image-help-guide.txt");

const text = buildGuideText();
if (!text || text.length < 5000) {
  throw new Error("Guide text looks unexpectedly short — refusing to overwrite.");
}
if (process.argv.includes("--check")) {
  const { demos } = JSON.parse(readFileSync(resolve(outDir, "media-manifest.json"), "utf8"));
  const clock = (seconds) => {
    const n = Math.round(seconds);
    return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
  };

  if (Object.keys(demos).length !== DEMOS.length) throw new Error("Demo count mismatch.");
  for (const demo of DEMOS) {
    const clip = demos[demo.id];
    if (!clip || demo.duration !== clock(clip.durationSec)) {
      throw new Error(`Check the recording and duration for ${demo.id}.`);
    }
    for (const key of ["webm", "gif", "poster"]) {
      const file = clip[key];
      if (demo[key] !== `/help/${file}` || statSync(resolve(outDir, file)).size !== clip[`${key}Bytes`]) {
        throw new Error(`Check the recorded ${key} for ${demo.id}.`);
      }
    }
    if (clip.captions.length !== demo.transcript.length || clip.captions.some((caption, i) =>
      caption.text !== demo.transcript[i].text || clock(caption.start) !== demo.transcript[i].at
    )) {
      throw new Error(`Sync the transcript and timestamps for ${demo.id} in helpMedia.js.`);
    }
  }
  if (readFileSync(outFile, "utf8").replace(/\r\n/g, "\n") !== text) {
    throw new Error("Stale Help guide. Run node tools/help_media/export_guide.mjs and commit the result.");
  }
  console.log(`Verified ${DEMOS.length} recordings, captions, timestamps and the written guide.`);
  process.exit(0);
}
writeFileSync(outFile, text, "utf8");
const kb = (Buffer.byteLength(text, "utf8") / 1024).toFixed(1);
console.log(`Wrote ${outFile} (${kb} KB, ${text.split("\n").length} lines)`);
