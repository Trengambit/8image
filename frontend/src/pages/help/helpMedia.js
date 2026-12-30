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
 */

export const DEMOS = [
  {
    id: "enhance-desktop",
    platform: "desktop",
    chapter: "enhance",
    title: "Enhance a photo end to end",
    summary:
      "Upload the sample city-street photo, watch the render, then meet the four result actions and the Compare lightbox.",
    duration: "0:17",
    poster: "/help/enhance-desktop-poster.jpg",
    webm: "/help/enhance-desktop.webm",
    gif: "/help/enhance-desktop.gif",
    steps: [
      "Open Enhance (signed in) and choose the sample city-street photo.",
      "Wait for “Photo ready ✓”, then click Enhance to 8K.",
      "Watch upload → render → fetch; the before/after result and actions appear.",
      "Review the four actions: Submit to public gallery, Download 8K unedited, Editing mode and Compare.",
      "Open Compare for a side-by-side original vs enhanced check, then close it with Esc.",
    ],
    transcript: [
      { at: "0:00", text: "Enhance a photo — upload a phone photo and get a DSLR-quality 8K PNG." },
      { at: "0:02", text: "Choose a photo: JPEG, PNG, WebP or HEIC, up to 50 MB. The city-street sample is ready." },
      { at: "0:04", text: "Click Enhance to 8K. One token is reserved for a paid account; a failed render restores it." },
      { at: "0:10", text: "The render finishes and the before/after result appears with its actions." },
      { at: "0:12", text: "Submit to public gallery, Download 8K unedited, Editing mode and Compare." },
      { at: "0:13", text: "Compare opens the original and enhanced photo side by side. Esc closes it." },
    ],
  },
  {
    id: "editor-desktop",
    platform: "desktop",
    chapter: "editor",
    title: "The editor, tab by tab",
    summary:
      "Open Editing mode from History and walk Export size → Crop & ratio → Adjust → Branding, then save the recipe.",
    duration: "0:28",
    poster: "/help/editor-desktop-poster.jpg",
    webm: "/help/editor-desktop.webm",
    gif: "/help/editor-desktop.gif",
    steps: [
      "In History, click Editing mode on a paid result.",
      "Export size opens first: Max quality, Platform upload or Custom size.",
      "Crop & ratio: choose Instagram Post (1:1) — the crop frame fits the square.",
      "Export size: choose Platform upload to target 1080 × 1080.",
      "Adjust: drag Rotation, Zoom and Lean; the crop stays locked.",
      "Branding: Add branding, turn on Show logo, then use Quick position.",
      "Click Save — the editor closes and the recipe is stored in History.",
    ],
    transcript: [
      { at: "0:00", text: "Open History and choose Editing mode on a paid result." },
      { at: "0:04", text: "The editor opens on Export size: Max quality, Platform upload or Custom size." },
      { at: "0:06", text: "Crop & ratio: pick Instagram Post 1:1 and the orange frame fits the square." },
      { at: "0:09", text: "Back on Export size, Platform upload targets 1080 × 1080." },
      { at: "0:10", text: "Adjust: rotate, zoom and lean. The crop from the previous tab stays locked." },
      { at: "0:19", text: "Branding: Add branding, turn on Show logo and place the block bottom-left." },
      { at: "0:25", text: "Save closes the editor and stores the recipe in History. The clean 8K stays untouched." },
    ],
  },
  {
    id: "branding-logo-edge",
    platform: "desktop",
    chapter: "branding",
    title: "Logo-only branding & exact edges",
    summary:
      "Turn Show logo on, clear the text for a logo-only mark, size it down, drag it flush to the image edge, then add a background box and watch it stay inside.",
    duration: "0:22",
    poster: "/help/branding-logo-edge-poster.jpg",
    webm: "/help/branding-logo-edge.webm",
    gif: "/help/branding-logo-edge.gif",
    steps: [
      "History → Editing mode → Branding → Add branding.",
      "Logo → Show logo. Content → clear the text: the mark is now logo-only.",
      "Size, weight & position → drag Size (overlay width) down to about 24% so the mark sits neatly in the corner.",
      "Size, weight & position → Quick position bottom-left: the block sits about 4% inside the corner.",
      "Drag the logo-only mark to the bottom-left corner: the visible ink touches the exact edge and never leaves the image.",
      "Style → Background box: Black. Drag again: the whole box stays fully inside the image.",
      "Save or Download to bake the branding into the PNG; the clean 8K stays untouched.",
    ],
    transcript: [
      { at: "0:00", text: "In Editing mode, open the Branding tab and click Add branding." },
      { at: "0:04", text: "Logo → Show logo adds the built-in infinity mark beside the text." },
      { at: "0:07", text: "Clear the text and the mark becomes logo-only — no fallback domain." },
      { at: "0:09", text: "Scale it down with Size (overlay width) so the mark sits neatly in the corner." },
      { at: "0:12", text: "Quick position bottom-left aligns the block about 4% inside the corner." },
      { at: "0:14", text: "Drag it further: the visible ink reaches the exact image edge, never beyond." },
      { at: "0:16", text: "Add a Background box. Now the box is the visible block and stays fully inside." },
      { at: "0:20", text: "Logo and text scale together. Save or download to include the branding." },
    ],
  },
  {
    id: "download-history",
    platform: "desktop",
    chapter: "download",
    title: "Download 8K, the original & an edited PNG",
    summary:
      "History holds the 8K result, your uploaded original and the saved edit recipe. See what each download button returns and how the Download complete dialog works.",
    duration: "0:16",
    poster: "/help/download-history-poster.jpg",
    webm: "/help/download-history.webm",
    gif: "/help/download-history.gif",
    steps: [
      "Open History and find a result; note the expiry date and the edit label.",
      "Download 8K → Download complete (name, dimensions, size) → Done.",
      "Download original → Download complete → Done: your full-resolution source, EXIF/GPS stripped.",
      "Editing mode → Download edited PNG → Download complete → Done.",
      "Keep editing returns to the same tab; Done closes the editor. Original and clean 8K stay untouched.",
    ],
    transcript: [
      { at: "0:00", text: "History holds every paid result, its expiry date and any saved edit label." },
      { at: "0:04", text: "Download 8K saves the 8K PNG — with your saved edit recipe, or clean if you have no edit." },
      { at: "0:06", text: "Download complete confirms the file name, dimensions and size. Done closes it." },
      { at: "0:08", text: "Download original returns your full-resolution source — EXIF/GPS metadata stripped." },
      { at: "0:10", text: "Editing mode reopens the saved recipe; Download edited PNG renders it from the 8K master." },
      { at: "0:14", text: "Done closes the editor. The original and clean 8K were never modified." },
    ],
  },
  {
    id: "gallery-desktop",
    platform: "desktop",
    chapter: "gallery",
    title: "Public gallery: compare, download, edit",
    summary:
      "Browse /showcase signed out: peek at Before, drag the viewer slider, switch layouts, browse results, then open Editing mode on a gallery copy.",
    duration: "0:22",
    poster: "/help/gallery-desktop-poster.jpg",
    webm: "/help/gallery-desktop.webm",
    gif: "/help/gallery-desktop.gif",
    steps: [
      "Open /showcase signed out: every card previews the enhanced result.",
      "Hover a card to reveal the Before photo.",
      "Click a card to open the fullscreen before/after viewer and drag the comparison handle.",
      "Switch Before / After / Both, then choose Side by side; use Next to browse.",
      "Close the viewer and choose Editing mode on a card: a fresh editor opens for your copy.",
      "Close the editor — the public entry and your History are unchanged.",
    ],
    transcript: [
      { at: "0:00", text: "The public gallery shows approved before/after results — signed out, no login needed." },
      { at: "0:04", text: "Hover a card and the original Before photo peeks through." },
      { at: "0:06", text: "Click to open the viewer, then drag the orange handle to reveal Before and After." },
      { at: "0:12", text: "Switch Before, After and Both — then choose Side by side." },
      { at: "0:16", text: "The arrows browse other results. Esc or the close button returns to the grid." },
      { at: "0:18", text: "Editing mode opens a fresh editor for a copy — it never changes the gallery entry." },
    ],
  },
  {
    id: "mobile-editor",
    platform: "phone",
    chapter: "mobile",
    title: "The phone editor: tabs, double-tap sliders & fullscreen",
    summary:
      "A 390 × 844 touch recording: bottom tabs, a collapsible controls sheet, locked sliders unlocked by double-tap, fullscreen preview, and touch-drag branding.",
    duration: "0:30",
    poster: "/help/mobile-editor-poster.jpg",
    webm: "/help/mobile-editor.webm",
    gif: "/help/mobile-editor.gif",
    steps: [
      "In History on a phone, tap Editing mode.",
      "Bottom tabs: Size, Crop, Adjust, Brand — with a collapsible controls sheet above. Tap Crop and choose Instagram Post; drag the crop frame.",
      "Tap Adjust. A single swipe on a slider changes nothing — it is locked.",
      "Double-tap Rotation (“Drag to adjust now”), drag to change it, then let go: it re-locks.",
      "Tap the preview to enter fullscreen; tap it again to exit.",
      "Tap Brand → Add branding → Show logo; touch-drag the branding block right to the edge.",
      "Tap Save (or Download) in the top bar — the editor closes with “Saved your edit”.",
    ],
    transcript: [
      { at: "0:00", text: "On a phone, open History and tap Editing mode." },
      { at: "0:03", text: "The tabs move to the bottom: Size, Crop, Adjust, Brand — with a collapsible controls sheet above." },
      { at: "0:04", text: "Crop: choose a ratio and drag the crop frame." },
      { at: "0:07", text: "Tap the sheet handle to hide the controls; tapping a tab opens the sheet again." },
      { at: "0:09", text: "Adjust: sliders are locked. A single swipe leaves the value alone." },
      { at: "0:10", text: "Double-tap to unlock — “Drag to adjust now” — then drag. Let go and it re-locks." },
      { at: "0:18", text: "Tap the preview for fullscreen; tap again (or the exit button) to return." },
      { at: "0:21", text: "Branding: add text and a logo, then drag the block with a finger to the edge." },
      { at: "0:28", text: "Save or Download from the top bar — nothing destructive happens to the original." },
    ],
  },
  {
    id: "submit-gallery",
    platform: "desktop",
    chapter: "gallery",
    title: "Submitting to the public gallery",
    summary:
      "Open the submission form from History, read the consent note, tick the box, add an optional display name and caption, then submit for admin review.",
    duration: "0:17",
    poster: "/help/submit-gallery-poster.jpg",
    webm: "/help/submit-gallery.webm",
    gif: "/help/submit-gallery.gif",
    steps: [
      "History → Submit to public gallery on an eligible paid result.",
      "Review the preview, the expiry date and the consent note: the original and clean 8K become public.",
      "Tick “I own this photo and agree to the public gallery terms”.",
      "Add an optional display name and short caption.",
      "Submit to public gallery. The confirmation says an admin will review it; the card shows pending review.",
      "Approved customer entries appear publicly and earn a 0.25 showcase credit (4 credits = 1 token).",
    ],
    transcript: [
      { at: "0:00", text: "From History, choose Submit to public gallery on an eligible paid result." },
      { at: "0:04", text: "Read the consent note: submitting makes the original and clean 8K permanently public." },
      { at: "0:08", text: "Tick the consent box, then add an optional display name and caption." },
      { at: "0:09", text: "Submit to public gallery. An admin reviews it before it appears publicly." },
      { at: "0:13", text: "Approved customer entries earn a 0.25 showcase credit — four credits add one token." },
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
