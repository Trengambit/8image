/**
 * Content model for the public /help tutorial hub.
 *
 * Kept as plain ESM data (no JSX) so the exact same copy feeds:
 *   - the HelpPage chapter layout,
 *   - the searchable control reference and FAQ,
 *   - the downloadable written guide (tools/help_media/export_guide.mjs).
 *
 * Numbers that depend on live configuration (free trial count, upload limit,
 * retention window, token packs) are built from the `config` object that App
 * passes down from /api/auth/me, falling back to the shipped defaults.
 */

export const HELP_UPDATED = "December 2026";

export const DEFAULT_CONFIG = {
  freeGenerations: 2,
  maxUploadMb: 50,
  historyRetentionDays: 14,
  tokenPacks: [
    { id: "pack_1", label: "Trial", amount_usd: 1, tokens: 2, badge: null },
    { id: "pack_5", label: "Starter", amount_usd: 5, tokens: 15, badge: null },
    { id: "pack_10", label: "Creator", amount_usd: 10, tokens: 40, badge: null },
    { id: "pack_20", label: "Growth", amount_usd: 20, tokens: 90, badge: null },
    { id: "pack_50", label: "Pro", amount_usd: 50, tokens: 250, badge: "Most popular" },
    { id: "pack_200", label: "Studio", amount_usd: 200, tokens: 1200, badge: "Lowest per image" },
  ],
};

/** Today's order: how the page reads top to bottom. */
export const TOC = [
  { id: "quick-start", label: "Quick start" },
  { id: "demos", label: "Watch the demos" },
  { id: "enhance", label: "Enhance a photo" },
  { id: "editor", label: "Inside the editor" },
  { id: "branding", label: "Branding & exact edges" },
  { id: "download", label: "Download & history" },
  { id: "gallery", label: "Public gallery & rewards" },
  { id: "mobile", label: "On your phone" },
  { id: "pricing", label: "Pricing & account" },
  { id: "reference", label: "Control reference" },
  { id: "troubleshooting", label: "Troubleshooting & FAQ" },
];

export const QUICK_TASKS = [
  {
    id: "enhance",
    icon: "sparkles",
    label: "Make my first 8K image",
    hint: "Upload → Enhance → Download",
  },
  {
    id: "editor",
    icon: "crop",
    label: "Crop, resize or straighten",
    hint: "Export size · Crop · Adjust",
  },
  {
    id: "branding",
    icon: "stamp",
    label: "Add a logo or watermark",
    hint: "Logo-only, fonts, exact edges",
  },
  {
    id: "mobile",
    icon: "smartphone",
    label: "Use 8image on my phone",
    hint: "Tabs, fullscreen, double-tap sliders",
  },
  {
    id: "troubleshooting",
    icon: "lifebuoy",
    label: "Fix a problem",
    hint: "Failed render, expiry, uploads",
  },
];

export const WORKFLOW_STEPS = [
  {
    id: "enhance",
    n: "01",
    title: "Upload a photo",
    text: "JPEG, PNG, WebP or HEIC — up to 50 MB. Drop it in or pick it from your phone.",
  },
  {
    id: "enhance",
    n: "02",
    title: "Enhance to 8K",
    text: "One click, one token per successful image. Usually ready in 1–3 minutes.",
  },
  {
    id: "editor",
    n: "03",
    title: "Edit & brand",
    text: "Crop, resize, rotate, lean, add a logo or text watermark — all non-destructive.",
  },
  {
    id: "download",
    n: "04",
    title: "Download & share",
    text: "Clean 8K PNG, kept in History for 14 days. Or submit to the public gallery.",
  },
];

/** Quick facts strip under the hero. */
export function quickFacts(config = DEFAULT_CONFIG) {
  const c = { ...DEFAULT_CONFIG, ...config };
  return [
    {
      id: "upload",
      label: "Bring",
      value: `${c.maxUploadMb} MB`,
      text: "JPEG, PNG, WebP or HEIC. Sharp, well-lit photos work best — avoid screenshots.",
    },
    {
      id: "wait",
      label: "Wait",
      value: "1–3 min",
      text: "Most renders finish in 30–90 seconds. Close the tab and it keeps going.",
    },
    {
      id: "keep",
      label: "Keep",
      value: `${c.historyRetentionDays} days`,
      text: "Paid/admin originals + 8K stay re-downloadable in History, then are deleted.",
    },
    {
      id: "gallery",
      label: "Earn",
      value: "0.25 credit",
      text: "Each approved customer gallery entry earns a quarter credit; 4 credits = 1 token.",
    },
  ];
}

/** Free trial vs paid comparison rows. */
export function trialRows(config = DEFAULT_CONFIG) {
  const c = { ...DEFAULT_CONFIG, ...config };
  const free = Number(c.freeGenerations) || 0;
  const days = Number(c.historyRetentionDays) || 14;
  return [
    {
      label: "What it costs",
      trial:
        free > 0
          ? `Free — up to ${free} watermarked image${free === 1 ? "" : "s"}, limited per account, device and network; email verification may be required.`
          : "Limited per account, device and network; may not be available for your account.",
      paid: "1 token per successful 8K image. Packs from $1, no subscription; tokens never expire.",
    },
    {
      label: "Watermark",
      trial: "An image.8thfloorhq.com watermark is included.",
      paid: "Clean, unwatermarked 8K PNG. Any branding you add is your own.",
    },
    {
      label: "Editing",
      trial: "Read-only — no Editing mode, crop or branding.",
      paid: "Editing mode: Export size, Crop & ratio, Adjust and Branding. Save the recipe and re-download.",
    },
    {
      label: "Files kept",
      trial: "Not stored at full resolution.",
      paid: `Original + clean 8K kept ${days} days in History, then deleted automatically.`,
    },
    {
      label: "Public gallery",
      trial: "Not eligible to submit.",
      paid: "Eligible while files are available. Approved customer entries earn 0.25 credit (4 = 1 token).",
    },
  ];
}

export function enhanceSteps(config = DEFAULT_CONFIG) {
  const c = { ...DEFAULT_CONFIG, ...config };
  return [
    {
      title: "Open Enhance",
      text: "Sign in or create an account; you land on Enhance a photo.",
    },
    {
      title: "Add your photo",
      text: `Click the upload panel (or drag & drop) and pick a JPEG, PNG, WebP or HEIC up to ${c.maxUploadMb} MB. On a phone, tap to open Photos or Files.`,
    },
    {
      title: "Check “Photo ready ✓”",
      text: "Confirm the thumbnail, name and dimensions. Not the right shot? Use Change photo before you spend a token.",
    },
    {
      title: "Click Enhance to 8K",
      text: "One token is reserved (or a free-trial credit). Upload, render and fetch stages show in the progress card. Close the tab if you like — it keeps rendering and lands in History.",
    },
    {
      title: "Use your result",
      text: "You get four actions: Submit to public gallery, Download 8K unedited, Editing mode and Compare.",
    },
  ];
}

export const RESULT_ACTIONS = [
  {
    id: "submit",
    icon: "sparkles",
    label: "Submit to public gallery",
    summary: "Share the clean before/after with everyone.",
    detail:
      "Paid/admin only. Optional display name and caption, tick consent, submit for admin review. The entry uses the clean original + clean 8K — not your local crop or branding. Approved customer entries earn 0.25 credit (4 = 1 token).",
  },
  {
    id: "download",
    icon: "download",
    label: "Download 8K unedited",
    summary: "The full-resolution result, exactly as generated.",
    detail:
      "The full-resolution result as generated — no crop, adjust or branding. Clean for paid/admin, watermarked for free trial. A Download complete dialog confirms name, dimensions and size.",
  },
  {
    id: "edit",
    icon: "pencil",
    label: "Editing mode",
    summary: "Crop, resize, adjust and brand without touching the original.",
    detail:
      "Paid/admin only. Opens the editor with your saved recipe restored. Save stores it in History; Download edited PNG renders it. The original and clean 8K stay untouched.",
  },
  {
    id: "compare",
    icon: "columns",
    label: "Compare",
    summary: "A quick before-and-after lightbox.",
    detail:
      "A side-by-side original vs enhanced lightbox. Esc or the close button returns. For a draggable slider, use the public gallery viewer or History preview → Compare.",
  },
];

export const EDITOR_TABS = [
  {
    id: "size",
    n: "1",
    label: "Export size",
    short: "Size",
    tagline: "Decide how big the PNG comes out.",
    points: [
      "Max quality keeps the full native resolution of the crop — a full 8K master is 9984 × 6656 px.",
      "Platform upload downscales to the chosen preset's size (e.g. Instagram Post 1080 × 1080); it needs a preset from Crop & ratio.",
      "Custom size takes exact pixels — 64 to 8192 per side. PNG is lossless; the Output card shows the target dimensions.",
    ],
  },
  {
    id: "crop",
    n: "2",
    label: "Crop & ratio",
    short: "Crop",
    tagline: "Pick a shape, then frame the shot.",
    points: [
      "Original, or a preset: Instagram, Facebook, X, LinkedIn, Pinterest, YouTube, TikTok, wallpapers — or Custom size… Choosing one fits an orange crop frame to that ratio.",
      "Drag the frame to move it; drag a corner dot to resize at the chosen ratio. Arrow keys move, Alt + arrows resize; Shift = larger steps.",
      "Crop stays locked on Adjust. Return here to change it; Custom size fits the crop to your width : height.",
    ],
  },
  {
    id: "adjust",
    n: "3",
    label: "Adjust",
    short: "Adjust",
    tagline: "Straighten, zoom and lean — without black corners.",
    points: [
      "Rotation −180° to +180° with −90° / 0° / +90° shortcuts; Zoom 1× (Auto fill) to 3× for a tighter crop.",
      "Lean back / forward −30° to +30° (5° step buttons). The image auto-zooms to fill the frame — no black corners, and the crop stays locked.",
      "Rotation, zoom and lean are stored as editable settings and carry through to Branding and export — pixels are never overwritten.",
    ],
  },
  {
    id: "branding",
    n: "4",
    label: "Branding",
    short: "Brand",
    tagline: "Add your text, logo and style — once, then reuse it.",
    points: [
      "Click Add branding. Signed-in text, logo and style are prefilled from your profile and saved back when you save or download.",
      "Five collapsible groups: Content, Logo, Font, Style, and Size, weight & position. On phones only one opens at a time.",
      "Live preview; Remove branding gives a clean export. Logo-only marks and exact-edge placement get their own chapter next.",
    ],
  },
];

export const BRANDING_RULES = [
  {
    title: "Logo-only branding",
    icon: "stamp",
    body: "Turn Show logo on and clear the text field to get a mark with no wording. The built-in infinity mark is used until you upload your own SVG; it inherits your text colour and scales with the text. With text and logo both off, the default image.8thfloorhq.com appears so Add branding always shows something.",
  },
  {
    title: "Drag to the exact image edge",
    icon: "move",
    body: "Without a background box, the visible ink — glyphs, logo or mark, outline — is positioned. Invisible padding no longer stops it, so it reaches any edge and never extends past the image. With a background box on, the box is the visible block and stays fully inside. Quick-position cells sit about 4% inside the corner.",
  },
  {
    title: "Snap, sliders and nudges",
    icon: "magnet",
    body: "Nine quick positions (top/middle/bottom × left/centre/right) also set text alignment. Snap to guides magnetises to the centre and thirds while dragging — hold Alt to bypass. Horizontal and vertical sliders give 0–100%; arrow keys nudge 1% (Shift = 5%).",
  },
  {
    title: "Background box, outline and contrast",
    icon: "palette",
    body: "Add an outline, or a Background box (Black, Orange, White or custom hex) with opacity, corner radius, padding and text alignment. Use a background on busy photos; use none when the mark itself should touch the edge. Preview and the downloaded PNG share the same layout.",
  },
];

export const DOWNLOAD_GUIDE = [
  {
    title: "Three downloads, three jobs",
    text: "Download 8K unedited (result page) is the clean full-resolution PNG with no edits. History → Download 8K applies your saved recipe (or the clean 8K with no edit). History → Download original returns your full-resolution source with EXIF/GPS metadata stripped and orientation applied (converted to PNG when the photo needed rotating). Download edited PNG in Editing mode renders a fresh PNG from the 8K master.",
  },
  {
    title: "Names, sizes and Download complete",
    text: "Edited downloads are named for their dimensions (e.g. 8image-edited-1080x1080.png). The Download complete screen shows the file name, pixel dimensions and size; the editor's screen offers Keep editing (same tab and fullscreen state), Done (close) and Submit to public gallery when eligible.",
  },
  {
    title: "Keep editing, Save and Done",
    text: "Save stores the recipe in History without downloading and closes the editor. Keep editing returns to your tab and fullscreen state. Done closes the editor. X or Cancel discards unsaved changes. The original and clean 8K are never modified.",
  },
  {
    title: "History, expiry and re-editing",
    text: "Newest first, with status, file name, expiry date, edit label and any saved recipe. Paid/admin originals and 8K stay available for 14 days from success, then are deleted — expired cards read “Expired — images are kept for 14 days”. Editing mode always restores the one current recipe; saving again replaces it. Approved gallery entries stay permanently.",
  },
];

export const GALLERY_GUIDE = {
  intro:
    "The public gallery at /showcase collects real 8image results that customers chose to share and our team approved. Every entry is public: anyone can view it, download the original and full-resolution 8K PNG, or open Editing mode — no login, no attribution.",
  watch: [
    {
      title: "Browse and compare",
      text: "Cards preview the enhanced result; hover or focus reveals the Before image. Click the preview to open the fullscreen before/after viewer.",
    },
    {
      title: "The viewer",
      text: "Before / After / Both on top. In Both, drag the orange handle (Slider) or choose Side by side. Arrows or ← / → browse results; 1 / 2 / 3 switch modes; S toggles slider / side-by-side; Esc closes.",
    },
    {
      title: "Download and edit a copy",
      text: "Download Original returns the full-resolution source upload (EXIF/GPS stripped); Download 8K returns the clean full-resolution PNG — both work signed out. Editing mode opens a fresh editor for your own copy, rendered from the 8K master; it never changes the gallery entry or your History.",
    },
    {
      title: "Report or request removal",
      text: "Report on a card flags copyright / trademark, privacy or personal safety, or another concern. To remove your own entry, contact support: future listing stops, but copies already downloaded cannot be recalled.",
    },
  ],
  rights: [
    "Approved entries are public and permanent: anyone can view, download, share, modify and use them commercially, with no attribution.",
    "Only submit photos you own or have the rights to use. Submitting makes the original and clean 8K public.",
    "Gallery entries use the clean original + clean 8K — not your local crop, adjust or branding.",
    "Admins review submissions. Paid/admin results can be submitted once while files are available; free-trial results can't. Approved customer entries earn 0.25 credit (4 = 1 token); admin entries don't.",
  ],
};

export const MOBILE_GUIDE = {
  intro:
    "The editor is the same on a phone, rearranged for thumbs: the preview takes the stage, tabs move to the bottom, controls collapse into a sheet, and touch has a few extra safeguards. Use Chrome, Safari, Firefox or Edge; on Brave for Android, turn Shields off for this site if uploads stall.",
  items: [
    {
      title: "Top bar & bottom tabs",
      text: "Header: Close (X), Reset, Save and Download. Bottom rail: Size, Crop, Adjust, Brand — the controls sheet opens to that tab. Size → Crop → Adjust → Brand matches desktop.",
    },
    {
      title: "Collapsible controls sheet",
      text: "Tap the chevron handle (it shows the active tab name) to hide or show the controls above the tabs. Hiding gives the preview more room; tapping any tab reopens it.",
    },
    {
      title: "Fullscreen preview",
      text: "Tap the preview or the expand button in the sheet header to hide tabs and controls. Tap the image again or the exit button to return. Taps on the crop frame or branding block toggle it too; drags don't.",
    },
    {
      title: "Double-tap sliders",
      text: "Rotation, zoom, lean and every Branding slider are locked on touch. Double-tap to arm (“Drag to adjust now”), drag to set, then let go to re-lock. Single taps and scrolls never change a value; mouse and keyboard skip the lock.",
    },
    {
      title: "Touch-drag branding and crop handles",
      text: "Drag branding with a finger — enlarged hit area, and padding still won't stop it reaching the edge. Drag the crop frame to move it and the corner dots to resize; crop stays locked on Adjust.",
    },
    {
      title: "Large photos and HEIC",
      text: "Tap the upload panel to pick from Photos or Files. iPhone HEIC/HEIF is converted on our server. Too-large photos are caught before upload — export a JPEG from Photos and retry.",
    },
  ],
};

export function pricingNotes(config = DEFAULT_CONFIG) {
  const c = { ...DEFAULT_CONFIG, ...config };
  return [
    {
      title: "Tokens are simple",
      text: "1 token = 1 successful 8K enhancement. Prepaid, never expire, consumed only when an image is delivered — failed renders restore the token. No subscription, no auto-renewal.",
    },
    {
      title: "Free trial",
      text: `Up to ${c.freeGenerations} free watermarked enhancement${Number(c.freeGenerations) === 1 ? "" : "s"} per account, limited per account, device and network and not guaranteed. Email verification may be required. Free-trial results are read-only and not gallery-eligible.`,
    },
    {
      title: "Packs & showcase credits",
      text: "Packs are one-off purchases; bigger packs cost less per image. Approved customer gallery entries earn 0.25 showcase credit and 4 credits add 1 token automatically. Admin entries don't earn credits.",
    },
    {
      title: "Receipts, refunds & billing",
      text: "Stripe handles checkout; tokens are added after payment confirms. Add tokens → Manage billing & invoices for receipts, invoices and payment methods. Refund rules are in the Refund Policy.",
    },
    {
      title: "Account & data",
      text: "Change or set a password, review linked Google / GitHub / X / TikTok sign-ins, sign out other devices, download a JSON copy of your data, or delete your account. Approved gallery entries stay public — ask support to remove one from future listing.",
    },
  ];
}

/**
 * Full button / control reference. Every row is searchable on the page and
 * included in the written guide.
 */
export function controlGroups(config = DEFAULT_CONFIG) {
  const c = { ...DEFAULT_CONFIG, ...config };
  const days = Number(c.historyRetentionDays) || 14;
  const mb = Number(c.maxUploadMb) || 50;
  return [
    {
      id: "start",
      title: "Navigation & upload",
      intro: "The signed-in app shell and the first step on Enhance a photo.",
      rows: [
        {
          control: "Enhance",
          where: "Header / bottom navigation",
          what: "Opens Enhance a photo — upload a new photo and see your latest result.",
          tags: ["desktop", "phone"],
        },
        {
          control: "History",
          where: "Header / bottom navigation / PublicHeader",
          what: "Your library of every enhancement, with downloads, saved edits and gallery submissions.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Public gallery",
          where: "Header / bottom navigation / footer",
          what: "Browse approved before/after results and download or edit them without signing in.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Add tokens",
          where: "Header / bottom navigation",
          what: "Opens Billing to buy prepaid token packs and manage billing.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Token balance chip",
          where: "Header",
          what: "Shows your token balance (and remaining free trials); tapping it opens Add tokens.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Account",
          where: "Header / bottom navigation",
          what: "Password, linked sign-ins, sign out other devices, data export, delete account.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Upload a photo / Change photo",
          where: "Enhance a photo — upload panel",
          what: `Click or tap to choose a photo, or drag & drop one onto the panel. Accepts JPEG, PNG, WebP, HEIC/HEIF up to ${mb} MB. Change photo swaps the file before you enhance.`,
          tags: ["desktop", "phone"],
        },
        {
          control: "Enhance to 8K",
          where: "Enhance a photo",
          what: "Starts the render. Reserves 1 token (paid), 1 free-trial credit, or nothing for admins. Failed or interrupted renders restore the credit automatically.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Photo ready ✓",
          where: "Enhance a photo — upload panel",
          what: "Confirms the chosen file with its thumbnail, name, size and pixel dimensions. Very large photos are optimised before upload.",
          tags: ["desktop", "phone"],
        },
        {
          control: "History → Refresh / Load more",
          where: "History page",
          what: "Refresh reloads results from the server. Load more appears when there are more results than the page has loaded.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "result",
      title: "Result actions & downloads",
      intro: "The four actions under a finished enhancement, plus download dialogs.",
      rows: [
        {
          control: "Submit to public gallery",
          where: "Result actions / History card / History preview",
          what: "Opens the submission form for an eligible paid or admin result. Optional display name and caption, consent checkbox, then submit for admin review.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download 8K unedited",
          where: "Result actions",
          what: "Downloads the full-resolution result exactly as generated — no crop, adjust or branding. Clean for paid/admin, watermarked for free trial.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Editing mode",
          where: "Result actions / History card / History preview / Gallery card / Gallery viewer",
          what: "Opens the full-screen editor. From a result or History it restores your saved recipe; from the public gallery it starts fresh and never changes the gallery entry.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Compare",
          where: "Result actions / History preview",
          what: "Opens a before/after viewer. On the result page it shows original vs enhanced side by side; from History it uses the full viewer with Before / After / Both modes and downloads.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Maximize enhanced image",
          where: "Result preview",
          what: "Opens the enhanced image in a large preview. Close with X or Esc.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download complete dialog",
          where: "After a download",
          what: "Confirms the file name, dimensions and size. Buttons: Done, Editing mode and (when eligible) Submit to public gallery. From the editor's download screen: Done closes the editor, Keep editing returns to your tab and fullscreen state.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Keep editing",
          where: "Editor → Download complete",
          what: "Returns to the editor without resetting your active tab, crop or fullscreen preview. Use it to make another variation.",
          tags: ["desktop"],
        },
        {
          control: "Public gallery status pill",
          where: "Result actions / History",
          what: "After submitting, the action is replaced by “Public gallery — pending review” or “Published in the public gallery” (or an unpublished label). Each result can be submitted once.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "editor-shell",
      title: "Editor shell & actions",
      intro: "The full-screen editor frame — header, tabs, preview and sticky action bar.",
      rows: [
        {
          control: "Editing steps tabs",
          where: "Editor — top strip (desktop) / bottom rail (phone)",
          what: "Export size → Crop & ratio → Adjust → Branding. On phones the short labels are Size, Crop, Adjust, Brand. Arrow keys switch tabs when a tab is focused; Home / End jump to the first / last tab.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Close editor (X)",
          where: "Editor header",
          what: "Leaves Editing mode without saving unsaved changes. Esc also closes the editor unless you are typing in a text field.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Reset (↺)",
          where: "Editor header (phone) / action bar (desktop)",
          what: "Resets crop, export size, rotation, zoom and lean to defaults (full image, Max quality, 0°, 1×, 0°). Branding settings are kept.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Save / Save edit",
          where: "Action bar (desktop) / header icon (phone)",
          what: "Saves the current recipe to History and closes the editor. The original and clean 8K stay untouched; reopen Editing mode to change it again.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download edited PNG",
          where: "Action bar (desktop) / header Download (phone)",
          what: "Renders the current recipe from the full-resolution 8K master and downloads the PNG. Shows progress, then the Download complete screen.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Cancel",
          where: "Action bar (desktop)",
          what: "Closes the editor and discards unsaved changes — the same as the X.",
          tags: ["desktop"],
        },
        {
          control: "Target dimensions readout",
          where: "Editor header (desktop)",
          what: "Shows the output width × height for the current crop, export mode and custom size.",
          tags: ["desktop"],
        },
        {
          control: "Controls sheet handle",
          where: "Phone — above the bottom tabs",
          what: "Shows the active tab name and a chevron. Tap to collapse or expand the controls sheet; tapping any tab reopens it.",
          tags: ["phone"],
        },
        {
          control: "Expand / Exit fullscreen",
          where: "Phone — sheet header / fullscreen overlay",
          what: "Hides tabs and controls so the preview fills the screen. Tap the image again or the exit button to return; taps on the crop frame or branding block toggle it too.",
          tags: ["phone"],
        },
        {
          control: "Non-destructive · original stays clean",
          where: "Editor tab strip (desktop)",
          what: "Reminder that every tab stores settings as a recipe: the uploaded photo and the clean 8K result are never overwritten.",
          tags: ["desktop"],
        },
      ],
    },
    {
      id: "export",
      title: "Export size",
      intro: "How large the downloaded PNG will be.",
      rows: [
        {
          control: "Max quality",
          where: "Export size",
          what: "Keeps the full native resolution of the crop — no downscaling (up to the 8K master).",
          tags: ["desktop", "phone"],
        },
        {
          control: "Platform upload",
          where: "Export size",
          what: "Downscales to the recommended upload size of the preset chosen in Crop & ratio (e.g. Instagram Post 1080 × 1080, YouTube Thumbnail 1280 × 720). Disabled until a preset is selected.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Custom size",
          where: "Export size",
          what: "Type an exact width and height: whole numbers from 64 to 8192 px per side. Picking Custom size from the ratio list fits the crop to your new width : height.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Width (px) / Height (px)",
          where: "Export size → Custom size",
          what: "The custom output dimensions. Invalid or out-of-range values show an inline error and disable Download.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Output",
          where: "Export size",
          what: "Confirms the final target dimensions, that PNG is lossless, and the 64–8192 px range.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "crop",
      title: "Crop & ratio",
      intro: "Pick a platform shape and frame the photo.",
      rows: [
        {
          control: "Platform / crop ratio",
          where: "Crop & ratio",
          what: "Original (full image), Custom size…, Social presets (Instagram Post / Portrait / Landscape / Story & Reels, Facebook Post / Cover, X Post / Header, LinkedIn Post / Banner, Pinterest Pin), Video presets (YouTube Thumbnail / Banner / Shorts, TikTok) and Screens & Wallpapers (HD, 4K, Phone). Choosing one fits the crop frame to that ratio.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Crop frame",
          where: "Editor preview — Crop & ratio tab",
          what: "Drag the orange frame to move the crop, or drag a corner dot to resize while keeping the chosen ratio. The area outside is dimmed. Focused frame: arrow keys move, Alt + arrow keys resize (Shift = larger steps).",
          tags: ["desktop", "phone"],
        },
        {
          control: "Corner handles",
          where: "Crop frame corners",
          what: "Drag to resize the crop; arrow keys resize from the focused corner. Large touch targets on phones.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Crop lock on Adjust",
          where: "Adjust tab",
          what: "The crop stays visible but locked while you rotate, zoom or lean. Return to Crop & ratio to change the framing.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Custom size… (ratio list)",
          where: "Crop & ratio",
          what: "Switches Export size to Custom size and fits the crop to the width : height you enter there.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "adjust",
      title: "Adjust",
      intro: "Rotation, zoom and perspective lean — all non-destructive.",
      rows: [
        {
          control: "Rotation",
          where: "Adjust",
          what: "Slider from −180° to +180°. Rotation auto-zooms to fill the frame so no black corners appear. On touch screens: double-tap to unlock, drag, then it re-locks.",
          tags: ["desktop", "phone"],
        },
        {
          control: "−90° / 0° / +90°",
          where: "Adjust",
          what: "Quick rotation buttons: turn left 90°, reset to 0°, or turn right 90°.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Zoom",
          where: "Adjust",
          what: "1× (Auto fill) to 3×. Zooms into the current crop for a tighter frame; the readout shows the multiplier.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Lean forward / back",
          where: "Adjust",
          what: "Perspective tilt from −30° to +30° (lean back ↔ lean forward). The image auto-zooms so the frame stays filled at every angle.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Lean back / 0° / Lean forward",
          where: "Adjust",
          what: "Step the lean by 5° per click, or reset it to 0°.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Slider lock hint",
          where: "Phone — Adjust and Branding sliders",
          what: "Locked sliders read “Double-tap to adjust”. A double-tap arms the slider (“Drag to adjust now”); drag to change the value; lifting your finger re-locks it. Single taps and scrolls never change a value.",
          tags: ["phone"],
        },
      ],
    },
    {
      id: "branding",
      title: "Branding",
      intro: "Text, logo, font, colour, background box and placement.",
      rows: [
        {
          control: "Add branding / Remove branding",
          where: "Branding tab",
          what: "Turns your watermark on or off for this image. When on, it is included in Save and Download; when off, the export is clean. Your settings and logo are prefilled from your profile when signed in.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Branding text",
          where: "Content",
          what: "Text appears exactly as typed, up to 200 characters and six lines. First use prefills image.8thfloorhq.com. Clear it while Show logo is on for a logo-only mark; with text and logo both off, the default domain returns.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Show logo",
          where: "Logo",
          what: "Adds the built-in infinity mark (takes the text colour and scales with the text) or your uploaded SVG. With the text empty, this gives you a logo-only watermark.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Upload SVG logo / Replace SVG logo",
          where: "Logo",
          what: "Upload your own SVG (only SVG, max 512 KB; a transparent background works best). Signed-in logos are saved to your profile and reused next time.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Logo position",
          where: "Logo",
          what: "Left of text or Right of text. The logo aligns and scales with the branding block.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Search fonts / categories / font list",
          where: "Font",
          what: "Search thousands of open-source fonts by name, filter by category (Sans, Serif, Display, Script, Mono, Headlines, Condensed, Elegant, Modern, Vintage, Tech, Minimal), and click a font to apply it. “Load more fonts” pages the list.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Text colour",
          where: "Style",
          what: "Eleven quick swatches (White, Black, Orange, Red, Amber, Yellow, Green, Teal, Blue, Violet, Pink) or a custom hex value.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Text outline / thickness",
          where: "Style",
          what: "Turns on a stroke around glyphs for contrast on busy photos. Choose the outline colour and thickness (0–35% of the font size).",
          tags: ["desktop", "phone"],
        },
        {
          control: "Background box",
          where: "Style",
          what: "None, Black, Orange, White or a custom hex colour. With a background on, the whole box — including padding and radius — is kept inside the image; without one, the visible ink can reach the exact edge.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Background opacity / Corner radius / Box padding X & Y",
          where: "Style",
          what: "Opacity 0–100%, corner radius 0–150%, horizontal and vertical padding 0–150% of the font size. Padding enlarges the visible box when a background is on; it never blocks edge placement when the background is off.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Text alignment in box",
          where: "Style",
          what: "Left, Center or Right — controls multi-line text alignment inside a background box.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Boldness",
          where: "Size, weight & position",
          what: "Font weight for the chosen family, shown with its name (Thin … Black). The available range follows the font.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Size (overlay width)",
          where: "Size, weight & position",
          what: "Scales the whole branding block from 5% to 95% of the image width. Logo and text scale together.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Letter spacing / Line height",
          where: "Size, weight & position",
          what: "Letter spacing from −8% to +50%; line height from 80% to 200% for multi-line text.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Opacity / Rotation",
          where: "Size, weight & position",
          what: "Overall branding opacity 5–100%, and rotation −180° to +180°. The visible ink is clamped so rotated branding never leaves the image.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Quick position (3 × 3)",
          where: "Size, weight & position",
          what: "Nine cells: top / middle / bottom × left / centre / right. The whole block (text + logo) is aligned about 4% inside the corner; the column also sets text alignment.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Snap to guides",
          where: "Size, weight & position",
          what: "While dragging, magnetises the block to the image centre and thirds. Hold Alt while dragging to bypass snapping.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Horizontal / Vertical position",
          where: "Size, weight & position",
          what: "0–100% sliders for the branding centre. On touch screens, double-tap to unlock before dragging.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Branding block on the preview",
          where: "Editor preview — Branding tab",
          what: "Drag the dashed orange block (or the logo-only mark) to position it. Visible ink can reach any image edge and never extends outside; a background box stays fully inside. Focused block: arrow keys nudge 1% (Shift = 5%).",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "history",
      title: "History",
      intro: "Your library of enhancements, downloads and saved edits.",
      rows: [
        {
          control: "History card",
          where: "History",
          what: `Shows the preview, status (processing / failed / success), file name, duration, expiry date, any edit label (“Edited”, “Edited + branding”), gallery status and the created time. Files are kept for ${days} days.`,
          tags: ["desktop", "phone"],
        },
        {
          control: "Maximize image",
          where: "History card preview",
          what: "Opens the image preview dialog with metadata and actions: Compare, Submit to public gallery (when eligible), Download 8K, Editing mode, Close. Esc closes it.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download original",
          where: "History card / preview",
          what: "Downloads your full-resolution uploaded source with EXIF/GPS metadata stripped and orientation applied (a rotated JPEG is saved as PNG). Available for paid and admin results while the file is kept.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download 8K",
          where: "History card / preview",
          what: "Downloads the 8K PNG with your current saved edit recipe applied (or the clean 8K if you have not edited it). Shows a Download complete dialog.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Submit to public gallery",
          where: "History card / preview",
          what: "Shown for eligible paid or admin results that have not been submitted. Opens the same submission form as the result page.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Editing mode",
          where: "History card / preview",
          what: "Reopens the editor with the saved crop, rotation, zoom, lean and branding restored. Saving or downloading updates the one current recipe for that generation.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Expired / refunded states",
          where: "History card",
          what: `Expired cards show “Expired — images are kept for ${days} days” and lose their download actions. Failed generations show “Token refunded” or “Free credit restored”.`,
          tags: ["desktop", "phone"],
        },
        {
          control: "Free-trial read-only note",
          where: "History card",
          what: "Explains that free-trial results cannot be edited, cropped or branded — those actions are available on paid or admin results.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "gallery-controls",
      title: "Public gallery",
      intro: "Viewer, downloads, editing and reporting on /showcase.",
      rows: [
        {
          control: "Gallery card preview",
          where: "Public gallery grid",
          what: "Click or tap to open the fullscreen before/after viewer. Hover (or keyboard focus) reveals the Before image behind the After preview.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download Original / Download 8K",
          where: "Gallery card / viewer / gallery viewer",
          what: "Direct downloads of the owner's full-resolution source upload (EXIF/GPS stripped, orientation applied) and the clean full-resolution 8K PNG. No login needed; the on-page images are downscaled previews.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Editing mode",
          where: "Gallery card / viewer",
          what: "Opens a fresh editor for that image. All four tabs work and Download edited PNG renders from the full-resolution 8K master. It never changes the public entry or your History.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Report",
          where: "Gallery card",
          what: "Opens the report dialog with three reasons — Copyright or trademark, Privacy or personal safety, Other concern — plus optional details. Reports are reviewed by the team; you can also use /report-abuse.",
          tags: ["desktop", "phone"],
        },
        {
          control: "View mode: Before / After / Both",
          where: "Viewer top bar",
          what: "Switch the viewer between the original, the enhanced preview and the comparison. In Both, use the Slider layout (drag the orange handle or the hidden range) or Side by side.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Previous / Next result",
          where: "Viewer stage",
          what: "Browse other gallery results without leaving the viewer. Keyboard: ← / →.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Close viewer",
          where: "Viewer top-right",
          what: "Closes the viewer (Esc also works). The dialog keeps keyboard focus until it closes.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Viewer shortcuts",
          where: "Viewer footer",
          what: "Esc closes · ← / → browse · 1 Before · 2 After · 3 Both · S toggles slider / side-by-side.",
          tags: ["desktop"],
        },
      ],
    },
    {
      id: "account-controls",
      title: "Account, billing & support",
      intro: "Signing in, tokens, receipts and getting help.",
      rows: [
        {
          control: "Sign in / Create account",
          where: "Public header / login / signup",
          what: "Email + password, or continue with Google, GitHub, X or TikTok where enabled. Creating an account may send a verification email; verifying unlocks free-trial credits when required.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Forgot password / Reset password",
          where: "Sign in",
          what: "Sends a reset link to your email address if it is registered. Reset links expire; you can request a new one.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Top up $X",
          where: "Add tokens (Billing)",
          what: "Starts a secure Stripe Checkout for that pack. Tokens are added after payment is confirmed; larger packs have a lower price per image.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Manage billing & invoices",
          where: "Add tokens",
          what: "Opens the Stripe Customer Portal for receipts, invoices and payment methods.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Change / Set password",
          where: "Account",
          what: "Change your password, or set one if you have only used a linked sign-in.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Sign out other devices",
          where: "Account",
          what: "Revokes every other signed-in browser session and keeps this one active.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download my data",
          where: "Account",
          what: "Downloads a JSON copy of your account details, linked sign-ins, generation metadata, saved edits, gallery entries, purchases and token history.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Delete account",
          where: "Account",
          what: "Deletes your profile, linked sign-ins, generation history and saved edits. Approved public-gallery entries stay public unless support removes them.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Contact / Report abuse",
          where: "Footer, FAQ, /contact and /report-abuse",
          what: "Reach the team about enhancements, billing, accounts, privacy or gallery abuse. Include your account email and any relevant result details.",
          tags: ["desktop", "phone"],
        },
      ],
    },
  ];
}

/** FAQ split into fixes first, then common questions. */
export function faqGroups(config = DEFAULT_CONFIG) {
  const c = { ...DEFAULT_CONFIG, ...config };
  const free = Number(c.freeGenerations) || 0;
  const days = Number(c.historyRetentionDays) || 14;
  const mb = Number(c.maxUploadMb) || 50;
  return [
    {
      id: "fixes",
      title: "Troubleshooting",
      items: [
        {
          q: "My render failed, or looks stuck. What now?",
          a: "A failed or interrupted render restores your token or free-trial credit automatically — History shows a “Token refunded” or “Free credit restored” badge. Rendering continues on the server if you close or refresh the tab; reopen History (or wait for the “result is ready” email when email notifications are on) before assuming it is stuck. If it keeps failing, try a smaller JPEG, check your connection, or contact support with the file name and approximate time.",
        },
        {
          q: "Why won't the sliders move on my phone?",
          a: "Adjust and Branding sliders are locked on touch so a scroll or accidental tap cannot change your values. Double-tap the slider (the hint changes to “Drag to adjust now”), then drag to set the value. When you lift your finger it locks again. With a mouse or keyboard the sliders respond immediately — no double-tap needed.",
        },
        {
          q: "I can't upload my photo — it's rejected or nothing happens.",
          a: `Check the format (JPEG, PNG, WebP or HEIC/HEIF) and size (up to ${mb} MB). iPhone HEIC photos are converted on our server; if that fails, export it as JPEG from Photos. Very large images are optimised automatically. On Brave for Android, turn Shields off for image.8thfloorhq.com — Shields can block uploads before they reach us — or open the site in Chrome or Firefox.`,
        },
        {
          q: "Why can't I edit my free-trial result?",
          a: "Free-trial results are watermarked and read-only. Editing mode, crop, adjust, branding, Download original and public-gallery submission are available on paid or admin results. You can still download the watermarked 8K PNG and compare before/after. Top up from $1 on Add tokens when you're ready.",
        },
        {
          q: "I can't submit to the public gallery.",
          a: `Only successful paid or admin results are eligible, and each result can be submitted once, while its full-resolution files are still kept (${days} days). Free-trial results can't be submitted. “Already submitted” means the result is already pending review or published. If the files have expired, the result can no longer be added.`,
        },
        {
          q: "My image says Expired — can I get it back?",
          a: `Paid and admin originals and 8K PNGs are deleted automatically ${days} days after the enhancement succeeds; free-trial results are never stored at full resolution. Once a card shows “Expired”, the full-resolution files can no longer be downloaded or re-rendered. Download and save anything you want to keep within the window.`,
        },
        {
          q: "The preview looks softer than my download (or vice versa).",
          a: "Images on the website — demo images, public-gallery previews and the editor preview — are downscaled so pages load quickly. Downloads are rendered from the full-resolution 8K master using the same crop, adjust and branding settings, so layout matches and detail is sharper. Full 8K resolution is download-only; the files on the page are never the 8K originals.",
        },
        {
          q: "Why does my logo-only mark look wrong or fall back to text?",
          a: "A logo-only mark needs Show logo turned on in Branding and the text field empty. The built-in infinity mark is used until you upload your own SVG (SVG only, up to 512 KB, transparent background works best). If you clear both the text and the logo, 8image restores the default image.8thfloorhq.com watermark so Add branding always shows something.",
        },
        {
          q: "Why does my branding stop before the image edge?",
          a: "Check whether a Background box is on: the box is the visible block and stays fully inside the image, so padding and corner radius keep it off the edge. With Background set to None, the visible ink (glyphs, logo and outline) can be dragged right up to the edge — invisible padding no longer blocks it, and nothing can go outside the image. Quick-position cells intentionally sit about 4% inside the corner.",
        },
        {
          q: "I can't find a font, or the font list is empty.",
          a: "Use the search box in Branding → Font or clear the category filter back to All. The catalog loads in pages, so scroll the list or press “Load more fonts” until you find the family. A connection problem shows an inline message — retry when you're back online. If a font preview fails, the text falls back to a readable font; choosing a built-in family such as Space Grotesk always works offline.",
        },
      ],
    },
    {
      id: "basics",
      title: "Common questions",
      items: [
        {
          q: "What does 8image do?",
          a: "8image enhances a photo you upload with Nano Banana 3 so it looks like it was shot on a high-end full-frame camera, then delivers a true 8K PNG. Light, colour, clarity and texture are improved while faces, objects and composition stay the same. AI output can still be imperfect — always check your result before using it.",
        },
        {
          q: "How much does it cost?",
          a: `Up to ${free} free watermarked enhancement${free === 1 ? "" : "s"} are available subject to per-account, device and network limits. After that, each successful image costs 1 token. Prepaid packs start at $1; larger packs are cheaper per image. There is no subscription and tokens never expire. Failed renders restore the token automatically.`,
        },
        {
          q: "What resolution and file format do I get?",
          a: "Paid generations are delivered as 8K PNG files (a full 8K master is 9984 × 6656 px). Use the editor to crop or resize for Instagram, YouTube, Shorts, stories, wallpapers and more, or download the clean 8K unedited. Full-resolution files stay downloadable from History for " + days + " days. Website previews are downscaled — 8K is download-only.",
        },
        {
          q: "Do free-trial images have a watermark?",
          a: "Yes. Free-trial results include an image.8thfloorhq.com watermark. Paid generations default to clean, unwatermarked 8K PNGs. Branding you add yourself in Editing mode is separate and appears only in your saved or downloaded edited copies.",
        },
        {
          q: "Will 8image change my face or the scene?",
          a: "No. The enhancement prompt is constrained to lighting, colour, clarity and texture while preserving identity, objects, text and composition. AI output can still be imperfect, so check the result before you rely on it.",
        },
        {
          q: "What is the public gallery, and how do rewards work?",
          a: "It's a gallery of real 8image results that customers chose to submit and our team approved. Successful paid or admin results can be submitted once while their files are kept; free-trial results are not eligible. An approved customer entry earns a 0.25 showcase credit and 4 credits add 1 token. The gallery entry uses the clean original and clean 8K result — not your local crop or branding.",
        },
        {
          q: "Can I use images from the public gallery?",
          a: "Yes. Approved public-gallery entries are public and permanent: anyone can view, download the original and 8K result, share, modify and use them for any purpose including commercially, with no attribution. Only submit photos you own or have the rights to use. Report a concern with the Report button or /report-abuse.",
        },
        {
          q: "How private are my images?",
          a: "Your images stay private unless you choose to submit them to the public gallery and they are approved. Images are sent to Kie.ai for processing. Paid and admin full-resolution files are stored temporarily on 8image for " + days + " days and deleted automatically; free-trial results are not stored at full resolution. Approved gallery entries stay public permanently; removal via support stops future listing, but copies already downloaded cannot be recalled. Analytics are first-party and cookie-less — see the Privacy Policy.",
        },
        {
          q: "How do I delete my account or export my data?",
          a: "Open Account → Download my data for a JSON copy of your account, history, saved edits, gallery entries, purchases and token history. Account → Delete account removes your profile, linked sign-ins, generation history and saved edits. Approved public-gallery entries are permanent under the gallery terms; contact support if you want one removed from future listing.",
        },
        {
          q: "How do I get help with billing or a bug?",
          a: "Use Contact support and include your account email, the approximate time, what you expected and what happened. For billing, Add tokens → Manage billing & invoices handles receipts, invoices and payment methods. Refund rules are in the Refund Policy; report abusive or infringing gallery content at /report-abuse.",
        },
      ],
    },
  ];
}

export const SUPPORT_LINKS = [
  { href: "/contact", label: "Contact support", hint: "Billing, accounts, bugs, privacy" },
  { href: "/report-abuse", label: "Report abuse", hint: "Infringing or unsafe content" },
  { href: "/showcase", label: "Public gallery", hint: "Browse real results" },
  { href: "/terms", label: "Terms of Service", hint: "The rules of the service" },
  { href: "/privacy", label: "Privacy Policy", hint: "Data, images and processors" },
  { href: "/refunds", label: "Refund Policy", hint: "Token packs and trial credits" },
  { href: "/acceptable-use", label: "Acceptable Use", hint: "What you can upload" },
];

export const LETTERS = {
  hero: {
    eyebrow: "Help & tutorials",
    title: "The 8image field guide.",
    intro:
      "Everything you need to turn a phone photo into a clean, finished 8K image — on desktop or your phone. Real demo clips, every button explained, and short answers to the questions people actually ask.",
  },
  quickStart: {
    title: "Quick start",
    intro:
      "Eight minutes to your first 8K image — or five to skim exactly what you need. Here is the whole loop before we go tab by tab.",
  },
  demos: {
    title: "Watch the demos",
    intro:
      "Seven clips recorded on the real 8image interface — no mockups. Pick a chapter, press play: every clip has a poster, a GIF fallback, exact steps and a transcript you can read without pressing play.",
  },
  enhance: {
    title: "Enhance a photo",
    intro:
      "From choosing a file to the four actions under your result. If you only read one section, read this one.",
  },
  editor: {
    title: "Inside the editor",
    intro:
      "Editing mode is one full-screen editor with four tabs, in order: Export size → Crop & ratio → Adjust → Branding. Nothing is destructive — you are always editing a recipe, never the original.",
  },
  branding: {
    title: "Branding & exact edges",
    intro:
      "The Branding tab covers text, logos, fonts, colours, outlines, background boxes and placement. Two details matter most: a logo-only mark is allowed, and visible branding can sit flush with the image edge.",
  },
  download: {
    title: "Download & history",
    intro:
      "Three downloads, three different jobs: the clean 8K, the original upload, and the edited PNG. Here is which button gives you which file — and what the 14-day window means.",
  },
  gallery: {
    title: "Public gallery & rewards",
    intro:
      "A public gallery of approved before/after results anyone can view, download and reuse. Here is how to browse it, edit a copy, submit your own work and earn credits.",
  },
  mobile: {
    title: "On your phone",
    intro:
      "The phone editor keeps the same four steps, with bottom tabs, a collapsible controls sheet, a fullscreen preview and touch locks on sliders. Here is the tour.",
  },
  pricing: {
    title: "Pricing & account",
    intro:
      "A token is one image. Packs are prepaid and never expire. Free trials are limited and watermarked. That is the whole model — the rest is account housekeeping.",
  },
  reference: {
    title: "Every button, explained",
    intro:
      "The complete control reference for the app, editor, History and public gallery. Search by name or filter by device — for example “outline”, “double-tap”, “edge” or “original”.",
  },
  troubleshooting: {
    title: "Troubleshooting & FAQ",
    intro:
      "Short, direct answers to the things that go wrong — plus the common questions about pricing, privacy, quality and the public gallery.",
  },
};
