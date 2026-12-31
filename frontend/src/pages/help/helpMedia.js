/**
 * Demo library metadata for /help.
 *
 * Each clip is recorded from the real 8image UI by tools/help_media/capture.py
 * (desktop: 1440×900, phone: 390×844 touch emulation). Files live in
 * frontend/public/help/ and are served from the built SPA, so everything works
 * offline with no CDN.
 *
 * `steps` and `transcript` are authored here. The beat timings and the short
 * live-caption lines are written into frontend/public/help/media-manifest.json
 * by the capture script; the page merges them in (and falls back to this file's
 * duration if the manifest isn't present).
 *
 * Phase 2 flow: Size → Crop → Adjust → Brand → Finalize. Finalize is the one
 * gate for Download final image, Original, Raw 8K and the Community share /
 * update action; the Community is view-and-download only.
 */

export const DEMOS = [
  {
    id: "enhance-desktop",
    platform: "desktop",
    chapter: "enhance",
    title: "Enhance a photo — then edit & finalize",
    summary:
      "Upload the valley sample, watch the render, then meet the two result actions: Edit & finalize and Compare. There is no direct download on a paid result.",
    duration: "0:18",
    poster: "/help/enhance-desktop-poster.jpg",
    webm: "/help/enhance-desktop.webm",
    gif: "/help/enhance-desktop.gif",
    steps: [
      "Open New photo (signed in) and choose the valley sample photo.",
      "Wait for “Photo ready ✓”, then click Enhance to 8K.",
      "Watch upload → render → fetch; the before/after result appears.",
      "Review the two actions: Edit & finalize and Compare — there is no direct download on a paid result.",
      "Open Compare for a side-by-side original vs enhanced check, then close it with Esc.",
    ],
    transcript: [
      { at: "0:00", text: "Enhance a photo — upload a phone photo and get a DSLR-quality 8K PNG." },
      { at: "0:02", text: "Choose a photo — JPEG, PNG, WebP or HEIC, up to 50 MB. Here, the valley sample." },
      { at: "0:04", text: "Click Enhance to 8K. One token is reserved; a failed render restores it." },
      { at: "0:12", text: "The result has just two actions: Edit & finalize and Compare. No direct download." },
      { at: "0:14", text: "Compare checks the original against the enhanced photo side by side. Esc closes it." },
    ],
  },
  {
    id: "editor-desktop",
    platform: "desktop",
    chapter: "editor",
    title: "The five-step editor, ending at Finalize",
    summary:
      "Open Edit & finalize from My photos and walk Size → Crop → Adjust → Brand → Finalize: a 1080 × 1080 target, four sliders with quick rows, branding, then the Finalize gate.",
    duration: "0:36",
    poster: "/help/editor-desktop-poster.jpg",
    webm: "/help/editor-desktop.webm",
    gif: "/help/editor-desktop.gif",
    steps: [
      "In My photos, choose Edit & finalize on a paid result.",
      "Size: pick Instagram Post (1:1 · 1080 × 1080 px) — the crop frame refits to that aspect.",
      "Crop: drag the frame inside the locked Size aspect.",
      "Adjust: nudge tilt, rotate and tilt side-to-side with the quick rows, then drag Rotate and Zoom. Four sliders, 0.1° steps.",
      "Brand: Add branding → Show logo → Quick position bottom-left.",
      "Finalize: review the final preview and summary, then press Finalize.",
      "Finalized: Download final image, Share with Community, Original and Raw 8K are unlocked.",
    ],
    transcript: [
      { at: "0:00", text: "Open My photos and choose Edit & finalize on a paid result." },
      { at: "0:04", text: "The editor opens on Size: one list sets the format, aspect and pixels." },
      { at: "0:07", text: "Pick Instagram Post: 1:1 at 1080 × 1080 px. The crop frame refits to that aspect." },
      { at: "0:10", text: "Crop is locked to the Size target's aspect — drag the frame to frame the shot." },
      { at: "0:13", text: "Adjust has four sliders: Tilt forward/back, Rotate, Tilt side-to-side and Zoom." },
      { at: "0:20", text: "Quick rows nudge each angle by −1°, −0.1°, +0.1° or +1°; 0° resets it. Values step in 0.1°." },
      { at: "0:23", text: "Brand: add branding, turn on Show logo, then place the block bottom-left." },
      { at: "0:29", text: "Finalize shows the final preview and a summary of target, adjustments and branding." },
      { at: "0:32", text: "Press Finalize to commit. Only then do the download and Community actions appear." },
      { at: "0:34", text: "Finalized: Download final image, Share with Community, Original and Raw 8K are unlocked." },
    ],
  },
  {
    id: "branding-logo-edge",
    platform: "desktop",
    chapter: "branding",
    title: "Logo-only branding & exact edges",
    summary:
      "Turn Show logo on, clear the text for a logo-only mark, size it down, drag it flush to the image edge, add a background box that stays inside — then Finalize.",
    duration: "0:28",
    poster: "/help/branding-logo-edge-poster.jpg",
    webm: "/help/branding-logo-edge.webm",
    gif: "/help/branding-logo-edge.gif",
    steps: [
      "My photos → Edit & finalize → Brand → Add branding.",
      "Logo → Show logo adds the mark; Content → clear the text: it is now logo-only.",
      "Size, weight & position → drag Size (overlay width) down to about 24% so the mark sits neatly in the corner.",
      "Quick position bottom-left: the block sits about 4% inside the corner.",
      "Drag the logo-only mark to the bottom-left corner: the visible ink touches the exact edge and never leaves the image.",
      "Style → Background box: Black. Drag again: the whole box stays fully inside the image.",
      "Finalize → Download final image includes the branding; Original, Raw 8K and the Community post stay clean.",
    ],
    transcript: [
      { at: "0:00", text: "From My photos, choose Edit & finalize." },
      { at: "0:04", text: "Open Brand and click Add branding." },
      { at: "0:05", text: "Logo → Show logo adds the built-in infinity mark beside the text." },
      { at: "0:07", text: "Clear the text and the mark becomes logo-only — no fallback domain." },
      { at: "0:10", text: "Scale it down with Size (overlay width) so the mark sits neatly in the corner." },
      { at: "0:13", text: "Quick position bottom-left aligns the block about 4% inside the corner." },
      { at: "0:15", text: "Drag it further: the visible ink reaches the exact image edge, never beyond." },
      { at: "0:18", text: "Add a Background box. Now the box is the visible block and stays fully inside." },
      { at: "0:22", text: "Finalize, then Download final image to bake branding in. Original, Raw 8K and the Community post stay clean." },
      { at: "0:26", text: "Finalized: logo and text scale together, and Download final image includes the branding." },
    ],
  },
  {
    id: "download-history",
    platform: "desktop",
    chapter: "download",
    title: "Finalize, then download the final image",
    summary:
      "My photos has no direct download for paid results: open Edit & finalize, press Finalize on the Finalize step, then Download final image — with Original and Raw 8K available alongside.",
    duration: "0:17",
    poster: "/help/download-history-poster.jpg",
    webm: "/help/download-history.webm",
    gif: "/help/download-history.gif",
    steps: [
      "Open My photos; paid results show a single Edit & finalize action.",
      "Choose Edit & finalize and open the Finalize tab — nothing downloads from My photos directly.",
      "Press Finalize: Download final image unlocks (your crop, tilt, zoom and branding included).",
      "Click Download final image → Download complete shows the file name, dimensions and size.",
      "Keep editing returns to the editor; Original and Raw 8K are the clean versions; Done closes the editor.",
    ],
    transcript: [
      { at: "0:00", text: "My photos holds each paid result. Its single action is Edit & finalize." },
      { at: "0:05", text: "Nothing downloads from My photos directly — Finalize is the gate." },
      { at: "0:08", text: "Finalized. Download final image is ready — your crop, tilt, zoom and branding included." },
      { at: "0:11", text: "Download complete shows the final file name, dimensions and size. Done closes; Keep editing returns." },
      { at: "0:14", text: "Back in the editor, Original and Raw 8K are the clean versions — Done closes the editor." },
    ],
  },
  {
    id: "gallery-desktop",
    platform: "desktop",
    chapter: "gallery",
    title: "Community: final edits, three free downloads",
    summary:
      "Browse /showcase signed out, newest first: peek at Before, drag the viewer slider, switch layouts and browse results. Cards carry a Photo by byline and Copy credit; every entry offers Original, Raw 8K and Final edit — there is no visitor Editing mode.",
    duration: "0:31",
    poster: "/help/gallery-desktop-poster.jpg",
    webm: "/help/gallery-desktop.webm",
    gif: "/help/gallery-desktop.gif",
    steps: [
      "Open /showcase signed out: approved Community photos, newest published first, showing the creator's final edit.",
      "Hover a card to reveal the original Before photo. Cards show a Photo by byline (or “Shared with the 8image Community”) and Copy credit.",
      "Click a card to open the fullscreen viewer and drag the orange comparison handle.",
      "Switch Before / After / Both, then choose Side by side.",
      "Every entry offers three free downloads: Original, Raw 8K and the Final edit. There is no Editing mode for visitors.",
      "Use Next to browse; Esc or the close button returns to the grid.",
    ],
    transcript: [
      { at: "0:00", text: "The Community shows approved photos newest first — here, the creator's final edit, with a Photo by byline and Copy credit." },
      { at: "0:06", text: "Hover a card to peek at the original Before photo." },
      { at: "0:08", text: "The viewer opens the creator's final edit — there is no Editing mode for visitors." },
      { at: "0:15", text: "Switch Before, After and Both — then choose Side by side." },
      { at: "0:19", text: "Every entry offers three free downloads: Original, Raw 8K and the Final edit." },
      { at: "0:22", text: "A download can open an optional “Using this photo?” prompt — pick a use type, add a note, or skip." },
      { at: "0:27", text: "The arrows browse other photos. Esc or the close button returns to the grid." },
    ],
  },
  {
    id: "mobile-editor",
    platform: "phone",
    chapter: "mobile",
    title: "The phone editor: five tabs and the red slider lock",
    summary:
      "A 390 × 844 touch recording: Size → Crop → Adjust → Brand → Finalize in bottom tabs, a collapsible controls sheet, locked red sliders unlocked by pressing again, fullscreen, touch-drag branding and Download final image.",
    duration: "0:41",
    poster: "/help/mobile-editor-poster.jpg",
    webm: "/help/mobile-editor.webm",
    gif: "/help/mobile-editor.gif",
    steps: [
      "In My photos on a phone, tap Edit & finalize.",
      "Five bottom tabs: Size, Crop, Adjust, Brand, Finalize. Pick Instagram Post 1080 × 1080 in Size; Crop frames inside that aspect.",
      "Collapse the controls sheet with its handle; tapping a tab reopens it.",
      "Adjust: a single swipe leaves a locked (red) slider unchanged.",
      "First tap shows “Press one more time to unlock”; press again, drag, release — it re-locks. +1° quick rows work with a tap.",
      "Tap the preview to enter fullscreen; tap it again to exit.",
      "Brand: Add branding → Show logo → Quick position → touch-drag the block to the edge.",
      "Finalize: review the final preview, press Finalize, then tap Download final image → Download complete.",
    ],
    transcript: [
      { at: "0:00", text: "On a phone, open My photos and tap Edit & finalize." },
      { at: "0:04", text: "Five tabs sit at the bottom: Size, Crop, Adjust, Brand and Finalize." },
      { at: "0:06", text: "Size sets the format and pixels — Instagram Post, 1080 × 1080. Crop frames inside that aspect." },
      { at: "0:09", text: "Tap the sheet handle to hide the controls; tapping a tab opens the sheet again." },
      { at: "0:11", text: "Adjust: sliders are locked red. A single swipe leaves the value alone." },
      { at: "0:12", text: "First tap: “Press one more time to unlock”. Press again, drag — release re-locks." },
      { at: "0:22", text: "Tap the preview for fullscreen; tap again (or the exit button) to return." },
      { at: "0:25", text: "Brand: add branding, turn on Show logo, then drag the block with a finger to the edge." },
      { at: "0:32", text: "Finalize: review the final preview and summary, then press Finalize." },
      { at: "0:36", text: "Finalized: Download final image, Share with Community, Original and Raw 8K are unlocked." },
      { at: "0:39", text: "Download complete. Edits after Finalize need Finalize again; releasing a slider re-locks it." },
    ],
  },
  {
    id: "submit-gallery",
    platform: "desktop",
    chapter: "gallery",
    title: "Share & update a Community post",
    summary:
      "From a finalized result, choose Share with Community in the Finalize step: consent, display name, caption, submit for review. Then update the same post via Finalize → Update Community post.",
    duration: "0:35",
    poster: "/help/submit-gallery-poster.jpg",
    webm: "/help/submit-gallery.webm",
    gif: "/help/submit-gallery.gif",
    steps: [
      "Open a finalized paid result: Edit & finalize → Finalize step → Share with Community.",
      "Read the consent note: the original, raw 8K and final edit (without branding) become public.",
      "Tick consent, add an optional display name (shown as “Photo by your name”) and caption, then submit for admin review.",
      "Approved customer posts earn 0.25 Community credit — 4 credits add 1 token.",
      "Owners can update: Edit & finalize → Finalize → Update Community post.",
      "Change the caption (or edit), tick consent and submit — the update goes back to pending review. No extra credit.",
    ],
    transcript: [
      { at: "0:00", text: "Share and update Community posts from the editor's Finalize step." },
      { at: "0:05", text: "On the Finalize step, Share with Community appears for an eligible finalized result." },
      { at: "0:08", text: "Read the consent note: the original, raw 8K and final edit without branding become public." },
      { at: "0:12", text: "Tick consent, add an optional display name and caption, then submit." },
      { at: "0:13", text: "An admin reviews it first. Approved customer posts earn 0.25 Community credit — four credits add a token." },
      { at: "0:21", text: "Owners can update an existing post: Edit & finalize → Finalize → Update Community post." },
      { at: "0:25", text: "Update Community post: the new final edit replaces the old one and goes back to review." },
      { at: "0:32", text: "Customer updates are hidden until an admin re-approves — and no extra credit is awarded." },
    ],
  },
];

export const DEMO_PLATFORM_LABEL = {
  desktop: "Desktop",
  phone: "Phone",
};

export const DEMO_BY_ID = Object.fromEntries(DEMOS.map((demo) => [demo.id, demo]));

export const DEMO_CHAPTERS = ["enhance", "editor", "branding", "download", "gallery", "mobile"];

/** Format seconds as m:ss for duration badges. */
export function formatClock(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function formatMegabytes(bytes) {
  const n = Number(bytes) || 0;
  if (!n) return "";
  return `${(n / (1024 * 1024)).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}
