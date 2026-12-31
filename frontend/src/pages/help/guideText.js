/**
 * Builds the downloadable plain-text version of the /help hub from the same
 * data that renders the page (helpContent.js + helpMedia.js), so the two never
 * drift. Run: node tools/help_media/export_guide.mjs
 */
import {
  BRANDING_RULES,
  DEFAULT_CONFIG,
  DOWNLOAD_GUIDE,
  EDITOR_TABS,
  GALLERY_GUIDE,
  HELP_UPDATED,
  LETTERS,
  MOBILE_GUIDE,
  RESULT_ACTIONS,
  SUPPORT_LINKS,
  WORKFLOW_STEPS,
  controlGroups,
  enhanceSteps,
  faqGroups,
  pricingNotes,
  quickFacts,
  trialRows,
} from "./helpContent.js";
import { DEMOS, DEMO_PLATFORM_LABEL } from "./helpMedia.js";

const WIDTH = 78;

function rule(char = "=") {
  return char.repeat(WIDTH);
}

function heading(text, char = "=") {
  return `${text.toUpperCase()}\n${rule(char)}`;
}

function subheading(text) {
  return `${text}\n${rule("-")}`;
}

function wrap(text, indent = "", width = WIDTH) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    if (!line.length) {
      line = word;
    } else if (`${line} ${word}`.length <= width - indent.length) {
      line += ` ${word}`;
    } else {
      lines.push(indent + line);
      line = word;
    }
  }
  if (line) lines.push(indent + line);
  return lines.join("\n");
}

function bullets(items, marker = "-") {
  return items
    .map((item) => {
      const text = String(item);
      return `${marker} ${wrap(text, "  ")}`;
    })
    .join("\n");
}

function numbered(items) {
  return items
    .map((item, index) => {
      const prefix = `${index + 1}. `;
      return `${prefix}${wrap(String(item), " ".repeat(prefix.length))}`;
    })
    .join("\n");
}

function keyValue(pairs) {
  return pairs
    .map(([key, value]) => `${key}:\n${wrap(value, "    ")}`)
    .join("\n");
}

export function buildGuideText(config = DEFAULT_CONFIG) {
  const c = { ...DEFAULT_CONFIG, ...config };
  const out = [];

  out.push("8image — Help & tutorials (written guide)");
  out.push(rule());
  out.push(`Updated ${HELP_UPDATED}`);
  out.push("Web: https://image.8thfloorhq.com/help");
  out.push("");
  out.push(LETTERS.hero.title);
  out.push(wrap(LETTERS.hero.intro));
  out.push("");
  out.push("This file mirrors the public help page: the same quick start, walkthroughs,");
  out.push("demo transcripts, control reference and FAQ. Demo clips (WebM + GIF) live at");
  out.push("/help/ on the website; the text below is their complete alternative.");
  out.push("");

  // ── Contents ──────────────────────────────────────────────────────────
  out.push(heading("Contents"));
  const contents = [
    "Quick start",
    "Watch the demos",
    "Enhance a photo",
    "Inside the editor",
    "Branding & exact edges",
    "Download & My photos",
    "Community & rewards",
    "On your phone",
    "Pricing & account",
    "Every button, explained (control reference)",
    "Troubleshooting & FAQ",
    "Getting help",
  ];
  contents.forEach((label, index) => {
    out.push(`  ${String(index + 1).padStart(2, "0")}  ${label}`);
  });
  out.push("");

  // ── Quick start ───────────────────────────────────────────────────────
  out.push(heading("01  Quick start"));
  out.push(wrap(LETTERS.quickStart.intro));
  out.push("");
  out.push(subheading("The loop in four steps"));
  out.push(
    numbered(WORKFLOW_STEPS.map((step) => `${step.title} — ${step.text}`))
  );
  out.push("");
  out.push(subheading("Quick facts"));
  for (const fact of quickFacts(c)) {
    out.push(`${fact.label}: ${fact.value}`);
    out.push(wrap(fact.text, "    "));
  }
  out.push("");
  out.push(subheading("Free trial vs paid tokens"));
  for (const row of trialRows(c)) {
    out.push(`${row.label}`);
    out.push(wrap(row.trial, "    Free trial: "));
    out.push(wrap(row.paid, "    Paid tokens: "));
  }
  out.push("");
  out.push(subheading("Create an account"));
  out.push(
    numbered([
      "Create a free account with email and password — or continue with Google, GitHub, X or TikTok where shown.",
      "Verify your email if we ask; verifying unlocks your free-trial credits.",
      "You land on Enhance a photo (the New photo tab). Upload a picture and follow the walkthrough below.",
    ])
  );
  out.push("");
  out.push(subheading("What makes a good upload?"));
  out.push(
    bullets([
      "Sharp, well-lit photos work best. Avoid screenshots, heavy filters and text overlays.",
      `JPEG, PNG, WebP or HEIC/HEIF — up to ${c.maxUploadMb} MB. iPhone HEIC is converted on our server.`,
      "Very large photos are optimised before upload; the result is still a full 8K PNG.",
      "8image keeps faces, objects, text and composition the same and improves light, colour, clarity and texture. AI can still be imperfect — check your result.",
    ])
  );
  out.push("");
  out.push(
    wrap(
      "Rendering usually takes 30–90 seconds (1–3 minutes for larger photos) and continues if you close or refresh the tab. The result appears in My photos, and we email you when it is ready if email notifications are on. Failed or interrupted renders restore your token or free-trial credit automatically."
    )
  );
  out.push("");

  // ── Demos ─────────────────────────────────────────────────────────────
  out.push(heading("02  Watch the demos"));
  out.push(wrap(LETTERS.demos.intro));
  out.push("");
  out.push(
    wrap(
      "Every clip is a real recording of the 8image UI against a local mocked backend: muted, no audio track, WebM video with a GIF fallback and a poster image. Each clip has a play button and never autoplays. Timings below are from the recording; captions appear on the video while it plays."
    )
  );
  out.push("");
  for (const demo of DEMOS) {
    out.push(subheading(`${demo.title}  (${DEMO_PLATFORM_LABEL[demo.platform]} · ${demo.duration})`));
    out.push(wrap(demo.summary));
    out.push("Steps:");
    out.push(numbered(demo.steps));
    out.push("Transcript:");
    for (const line of demo.transcript) {
      out.push(`  ${line.at}  ${wrap(line.text, "       ").trimStart()}`);
    }
    out.push("");
  }

  // ── Enhance ───────────────────────────────────────────────────────────
  out.push(heading("03  Enhance a photo"));
  out.push(wrap(LETTERS.enhance.intro));
  out.push("");
  out.push(numbered(enhanceSteps(c).map((step) => `${step.title} — ${step.text}`)));
  out.push("");
  out.push(subheading("The result actions"));
  RESULT_ACTIONS.forEach((action, index) => {
    out.push(`${index + 1}. ${action.label} — ${action.summary}`);
    out.push(wrap(action.detail, "   "));
  });
  out.push("");
  out.push(
    wrap(
      "Note: paid and admin results no longer download or share directly from the result page or My photos card. Open Edit & finalize and press Finalize — the gate that unlocks Download final image, Original, Raw 8K and Share with Community / Update Community post. Free-trial results keep their direct Download watermarked 8K button and Compare."
    )
  );
  out.push("");

  // ── Editor ────────────────────────────────────────────────────────────
  out.push(heading("04  Inside the editor"));
  out.push(wrap(LETTERS.editor.intro));
  out.push("");
  out.push(subheading("How to open the editor"));
  out.push(
    bullets([
      "From a finished paid/admin result: click Edit & finalize. Your saved draft is restored — or a fresh edit the first time.",
      "From My photos: Edit & finalize on a My photos card or in the image preview.",
      "The Community is view-and-download only: there is no visitor Editing mode on Community photos any more.",
    ])
  );
  out.push("");
  for (const tab of EDITOR_TABS) {
    out.push(subheading(`${tab.n}. ${tab.label} — ${tab.tagline}`));
    out.push(bullets(tab.points));
    out.push("");
  }
  out.push(
    wrap(
      "The editor is a recipe, not a rewrite: every step stores editable settings and the uploaded photo and clean 8K result are never overwritten. Drafts auto-save while you edit; press Finalize to commit and reveal Download final image, Original, Raw 8K and Share with Community / Update Community post. Any later change hides those actions again until you press Finalize once more. There is no Save or Download button in the top bar or a bottom action bar. Keyboard: the editor is a modal dialog that keeps focus inside; with a tab focused, left/right arrows switch steps and Home/End jump to the ends. Esc closes the editor unless you are typing in a text field."
    )
  );
  out.push("");

  // ── Branding ──────────────────────────────────────────────────────────
  out.push(heading("05  Branding & exact edges"));
  out.push(wrap(LETTERS.branding.intro));
  out.push("");
  for (const ruleItem of BRANDING_RULES) {
    out.push(subheading(ruleItem.title));
    out.push(wrap(ruleItem.body));
    out.push("");
  }
  out.push(subheading("Put a logo-only mark in the exact corner — step by step"));
  out.push(
    numbered([
      "Result or My photos → Edit & finalize → Brand tab → Add branding.",
      "Logo → turn on Show logo. Content → clear the text. The infinity mark stays as a logo-only mark.",
      "Size, weight & position → drag Size (overlay width) down to about 24%, then Quick position bottom-left (about 4% inside the corner).",
      "Drag the mark into the corner: the visible ink reaches the exact edge and never goes past it.",
      "Optional: Style → Background box — the box becomes the visible block and stays fully inside the image.",
      "Finalize → Download final image to bake the branding in. Original, Raw 8K and the Community post stay unbranded.",
    ])
  );
  out.push("");
  out.push(
    wrap(
      "Your branding is remembered: signed-in text, logo and style are saved to your profile when you finalize or download and prefilled next time. Uploaded SVG logos (max 512 KB) are stored with your profile too. Branding is included in the Finalize preview and Download final image; it is stripped from the Community's final edit. The on-screen preview is downscaled for speed, but the downloaded PNG is rendered from the full-resolution 8K master with the same layout."
    )
  );
  out.push("");

  // ── Download ──────────────────────────────────────────────────────────
  out.push(heading("06  Download & My photos"));
  out.push(wrap(LETTERS.download.intro));
  out.push("");
  out.push(subheading("Which download do I want?"));
  const chooser = [
    ["Your final image — crop, tilt, rotate, zoom, Size target and branding (when on)", "Edit & finalize → Finalize → Download final image"],
    ["The clean, unedited 8K result", "Edit & finalize → Finalize → Raw 8K (or a Community viewer → Raw 8K)"],
    ["Your full-resolution source photo (EXIF/GPS stripped, orientation applied)", "Edit & finalize → Finalize → Original (or a Community viewer → Original)"],
    ["The creator's finalized edit without branding, from the Community", "Community viewer → Final edit"],
    ["The free-trial watermarked 8K (no editor or Finalize)", "Result or My photos → Download watermarked 8K"],
  ];
  for (const [want, use] of chooser) {
    out.push(`- If you want: ${want}`);
    out.push(wrap(use, "    Use: "));
  }
  out.push("");
  for (const item of DOWNLOAD_GUIDE) {
    out.push(subheading(item.title));
    out.push(wrap(item.text));
    out.push("");
  }

  // ── Gallery ───────────────────────────────────────────────────────────
  out.push(heading("07  Community & rewards"));
  out.push(wrap(GALLERY_GUIDE.intro));
  out.push("");
  for (const item of GALLERY_GUIDE.watch) {
    out.push(subheading(item.title));
    out.push(wrap(item.text));
    out.push("");
  }
  out.push(subheading("Sharing a photo with the Community — and earning credits"));
  out.push(
    numbered([
      "Finish a paid (or admin) enhancement. Free-trial results are not eligible.",
      "Choose Edit & finalize, make your edits, then press Finalize while the files are within their 14-day window.",
      "Choose Share with Community — or Update Community post when the photo is already shared.",
      "Read the consent note: the original, raw 8K and final edit (without branding) become public permanently. Tick the box, then optionally add a display name (shown as “Photo by your name”) and caption.",
      "Submit. An admin reviews it before it appears; the post then shows “pending review”, then “published”. Customer updates go back to review and are hidden until approved.",
      "Once approved, a non-admin post earns 0.25 Community credit; 4 credits add 1 token automatically. The post shows your finalized edit with branding stripped, alongside Original and Raw 8K. Updates don't earn extra credit.",
    ])
  );
  out.push("");
  out.push(subheading("Rights, privacy and removal"));
  out.push(bullets(GALLERY_GUIDE.rights));
  out.push("");

  // ── Mobile ────────────────────────────────────────────────────────────
  out.push(heading("08  On your phone"));
  out.push(wrap(MOBILE_GUIDE.intro));
  out.push("");
  for (const item of MOBILE_GUIDE.items) {
    out.push(subheading(item.title));
    out.push(wrap(item.text));
    out.push("");
  }

  // ── Pricing ───────────────────────────────────────────────────────────
  out.push(heading("09  Pricing & account"));
  out.push(wrap(LETTERS.pricing.intro));
  out.push("");
  for (const note of pricingNotes(c)) {
    out.push(subheading(note.title));
    out.push(wrap(note.text));
    out.push("");
  }
  out.push(subheading("Prepaid token packs (current defaults)"));
  out.push("  Pack      Price   Tokens     ≈ per image   Badge");
  for (const pack of c.tokenPacks || []) {
    const perImage = Number(pack.amount_usd) / Math.max(1, Number(pack.tokens));
    const label = String(pack.label || "Top-up").padEnd(9, " ");
    const price = `$${pack.amount_usd}`.padEnd(7, " ");
    const tokens = `${Number(pack.tokens).toLocaleString()} tokens`.padEnd(10, " ");
    const per = `$${perImage.toFixed(perImage < 0.1 ? 3 : 2)}`.padEnd(13, " ");
    out.push(`  ${label} ${price} ${tokens} ${per} ${pack.badge || ""}`);
  }
  out.push("");
  out.push(
    wrap(
      "The live prices on the landing page Pricing section and in Account → Tokens & billing are authoritative. Payments are handled by Stripe. Tokens never expire and are only consumed when an image is delivered."
    )
  );
  out.push("");

  // ── Control reference ─────────────────────────────────────────────────
  out.push(heading("10  Every button, explained"));
  out.push(wrap(LETTERS.reference.intro));
  out.push("");
  for (const group of controlGroups(c)) {
    out.push(subheading(group.title));
    out.push(wrap(group.intro));
    for (const row of group.rows) {
      const where = row.where ? ` [${row.where}]` : "";
      const tags = row.tags?.length ? ` (${row.tags.join(" + ")})` : "";
      out.push(`- ${row.control}${where}${tags}`);
      out.push(wrap(row.what, "    "));
    }
    out.push("");
  }

  // ── FAQ ───────────────────────────────────────────────────────────────
  out.push(heading("11  Troubleshooting & FAQ"));
  out.push(wrap(LETTERS.troubleshooting.intro));
  out.push("");
  for (const group of faqGroups(c)) {
    out.push(subheading(group.title));
    for (const item of group.items) {
      out.push(`Q: ${item.q}`);
      out.push(`A: ${wrap(item.a, "   ").trimStart()}`);
      out.push("");
    }
  }

  // ── Support ───────────────────────────────────────────────────────────
  out.push(heading("Getting help"));
  out.push(
    wrap(
      "If a button is not doing what this guide says, or you need a hand with billing, a submission or your data, send a message and include your account email and the approximate time. Account → Help in the Account hub also collects shortcuts to this guide, pricing help, Contact support and Report abuse. Reports about Community content go through Report abuse."
    )
  );
  out.push("");
  out.push("Contact support:   /contact");
  out.push("Report abuse:      /report-abuse");
  out.push("");
  for (const link of SUPPORT_LINKS) {
    out.push(`${link.label.padEnd(18, " ")} ${link.href}  — ${link.hint}`);
  }
  out.push("");
  out.push("Demo media: https://image.8thfloorhq.com/help/");
  out.push("This guide is generated from the same content as the help page.");
  out.push("");

  return out.join("\n");
}

export default buildGuideText;
