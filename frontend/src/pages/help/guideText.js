/**
 * Builds the downloadable plain-text version of the /help hub from the same
 * data that renders the page (helpContent.js + helpMedia.js), so the two never
 * drift. Run: node tools/help_media/export_guide.mjs
 */
import {
  ACCOUNT_STEPS,
  BRANDING_RULES,
  BRANDING_STEPS,
  COMMUNITY_STEPS,
  DEFAULT_CONFIG,
  DOWNLOAD_CHOICES,
  DOWNLOAD_GUIDE,
  EDITOR_TABS,
  GALLERY_GUIDE,
  HELP_UPDATED,
  LETTERS,
  MOBILE_GUIDE,
  RENDER_TIP,
  RESULT_ACTIONS,
  SUPPORT_LINKS,
  WORKFLOW_STEPS,
  controlGroups,
  enhanceSteps,
  faqGroups,
  pricingNotes,
  quickFacts,
  trialRows,
  uploadTips,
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

function withPrefix(prefix, text) {
  return prefix + wrap(text, " ".repeat(prefix.length)).trimStart();
}

function bullets(items) {
  return items.map((item) => withPrefix("- ", item)).join("\n");
}

function numbered(items) {
  return items.map((item, index) => withPrefix(`${index + 1}. `, item)).join("\n");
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
  out.push(wrap("Watch the seven demos on the Help page or read their transcripts below. This guide also includes the control reference and answers to common questions."));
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
  out.push(subheading("Your first photo in four steps"));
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
    out.push(withPrefix("    Free trial: ", row.trial));
    out.push(withPrefix("    Paid tokens: ", row.paid));
  }
  out.push("");
  out.push(subheading("Create an account"));
  out.push(numbered(ACCOUNT_STEPS));
  out.push("");
  out.push(subheading("What makes a good upload?"));
  out.push(bullets(uploadTips(c)));
  out.push("");
  out.push(wrap(`Wait for the upload to finish. ${RENDER_TIP}`));
  out.push("");

  // ── Demos ─────────────────────────────────────────────────────────────
  out.push(heading("02  Watch the demos"));
  out.push(wrap(LETTERS.demos.intro));
  out.push("");
  out.push(
    wrap(
      "Times refer to the recordings. Your own uploads and enhancements may take longer. If a video won’t play, choose GIF or follow the steps here."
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
      out.push(withPrefix(`  ${line.at}  `, line.text));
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
    out.push(withPrefix(`${index + 1}. `, `${action.label} — ${action.summary}`));
    out.push(wrap(action.detail, "   "));
  });
  out.push("");
  out.push(
    wrap(
      "For help with a photo action, hover over the question mark next to it, focus it with your keyboard or tap it. You’ll see what the button does before you choose it."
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
      "Choose Edit & download on a new paid or admin result or in My photos to start editing or continue a draft.",
      "On a saved photo, choose Edit to reopen the settings or Download to get another copy.",
      "Visitors can view and download Community photos. To edit your own image, open it in My photos.",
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
      "Drafts save automatically. Save photo in Finish confirms the version you can download or share. After a change, choose Save photo again. With a tab focused, use the arrow keys to switch tabs. Home and End take you to the first and last tabs. Esc closes the editor unless you’re typing in a field."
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
  out.push(numbered(BRANDING_STEPS));
  out.push("");
  out.push(
    wrap(
      "Save photo keeps your text, logo and style in your profile for next time. You can upload an SVG logo up to 512 KB. Check the placement in Finish before downloading your PNG. Other versions and Community posts leave out the branding."
    )
  );
  out.push("");

  // ── Download ──────────────────────────────────────────────────────────
  out.push(heading("06  Download & My photos"));
  out.push(wrap(LETTERS.download.intro));
  out.push("");
  out.push(subheading("Which download do I want?"));
  for (const [want, use] of DOWNLOAD_CHOICES) {
    out.push(`- ${want}`);
    out.push(wrap(use, "    "));
  }
  out.push("");
  for (const item of DOWNLOAD_GUIDE) {
    out.push(subheading(item.title));
    out.push(wrap(item.text));
    out.push("");
  }
  out.push(wrap(`Paid photos are available for ${c.historyRetentionDays} days after enhancement. Download trial files promptly.`));
  out.push("");

  // ── Gallery ───────────────────────────────────────────────────────────
  out.push(heading("07  Community & rewards"));
  out.push(wrap(GALLERY_GUIDE.intro));
  out.push("");
  for (const item of GALLERY_GUIDE.watch) {
    out.push(subheading(item.title));
    out.push(wrap(item.text));
    out.push("");
  }
  out.push(subheading("Share a photo and earn Community credit"));
  out.push(numbered(COMMUNITY_STEPS));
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
    const tokens = Number(pack.tokens).toLocaleString("en-US").padEnd(10, " ");
    const per = `$${perImage.toFixed(perImage < 0.1 ? 3 : 2)}`.padEnd(13, " ");
    out.push(`  ${label} ${price} ${tokens} ${per} ${pack.badge || ""}`.trimEnd());
  }
  out.push("");
  out.push(
    wrap(
      "Check current prices in the Pricing section or in Account → Tokens & billing before purchasing."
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
      out.push(withPrefix("- ", `${row.control}${where}${tags}`));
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
      out.push(withPrefix("Q: ", item.q));
      out.push(withPrefix("A: ", item.a));
      out.push("");
    }
  }

  // ── Support ───────────────────────────────────────────────────────────
  out.push(heading("12  Getting help"));
  out.push(
    wrap(
      "For help with billing, a photo or your account, contact support. Include your account email, what happened and the approximate time. To flag a Community post, choose Report abuse."
    )
  );
  out.push("");
  for (const link of SUPPORT_LINKS) {
    out.push(`${link.label} — ${link.hint}`);
    out.push(`    https://image.8thfloorhq.com${link.href}`);
  }
  out.push("");
  out.push("Watch the demos at https://image.8thfloorhq.com/help#demos");
  out.push("");

  return out.join("\n");
}

export default buildGuideText;
