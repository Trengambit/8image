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
 *
 * Phase 2 flow (current editor): Size → Crop → Adjust → Brand → Finalize.
 * Finalize is the only gate for downloads and Community sharing; paid/admin
 * results and My photos cards expose a single "Edit & finalize" action.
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
  { id: "download", label: "Download & My photos" },
  { id: "gallery", label: "Community & rewards" },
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
    hint: "Upload → Enhance → Edit & finalize",
  },
  {
    id: "editor",
    icon: "crop",
    label: "Crop, resize or straighten",
    hint: "Size · Crop · Adjust → Finalize",
  },
  {
    id: "branding",
    icon: "stamp",
    label: "Add a logo or watermark",
    hint: "Logo-only, exact edges, Finalize",
  },
  {
    id: "mobile",
    icon: "smartphone",
    label: "Use 8image on my phone",
    hint: "Five tabs, fullscreen, press-twice sliders",
  },
  {
    id: "troubleshooting",
    icon: "lifebuoy",
    label: "Fix a problem",
    hint: "No download button, expiry, uploads",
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
    title: "Edit & finalize",
    text: "Size → Crop → Adjust → Brand → Finalize. Drafts auto-save; Finalize commits the edit.",
  },
  {
    id: "download",
    n: "04",
    title: "Download & share",
    text: "After Finalize: Download final image, Original, Raw 8K — or share with the Community.",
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
      text: "Paid/admin originals, Raw 8K and the saved edit recipe stay re-downloadable in My photos, then are deleted.",
    },
    {
      id: "gallery",
      label: "Earn",
      value: "0.25 credit",
      text: "Each approved customer Community post earns a quarter Community credit; 4 credits = 1 token.",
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
      paid: "Clean, unwatermarked 8K PNG. Branding you add is optional and goes only into your final image.",
    },
    {
      label: "Editing",
      trial: "Read-only — no editor, crop, branding or Finalize. Download the watermarked 8K directly.",
      paid: "Edit & finalize: five steps — Size → Crop → Adjust → Brand → Finalize. Drafts auto-save.",
    },
    {
      label: "Files kept",
      trial: "Not stored at full resolution.",
      paid: `Original + Raw 8K + your saved edit recipe kept ${days} days in My photos, then deleted automatically.`,
    },
    {
      label: "Community",
      trial: "Not eligible to share.",
      paid: "Share or update a post from the Finalize step. Approved customer posts earn 0.25 Community credit (4 = 1 token).",
    },
  ];
}

export function enhanceSteps(config = DEFAULT_CONFIG) {
  const c = { ...DEFAULT_CONFIG, ...config };
  return [
    {
      title: "Open New photo",
      text: "Sign in or create an account; you land on Enhance a photo — the New photo tab.",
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
      text: "One token is reserved (or a free-trial credit). Upload, render and fetch stages show in the progress card. Close the tab if you like — it keeps rendering and lands in My photos.",
    },
    {
      title: "Paid/admin: Edit & finalize",
      text: "The result offers just two actions: Edit & finalize and Compare. There is no direct download or submit button — editing, downloading and sharing all live behind Finalize.",
    },
    {
      title: "Free trial: download directly",
      text: "Free-trial results stay read-only. They keep the direct Download watermarked 8K button and Compare — no editor, no Finalize and no Community submission.",
    },
  ];
}

export const RESULT_ACTIONS = [
  {
    id: "edit",
    icon: "pencil",
    label: "Edit & finalize",
    summary: "The one way into the editor — and the only route to your final image.",
    detail:
      "Paid/admin only. Opens the five-step editor (Size → Crop → Adjust → Brand → Finalize) with your saved draft restored. Nothing downloads, shares or updates from here: press Finalize first, then Download final image, Original, Raw 8K or Share with Community / Update Community post.",
  },
  {
    id: "compare",
    icon: "columns",
    label: "Compare",
    summary: "A quick before-and-after lightbox.",
    detail:
      "A side-by-side original vs enhanced lightbox. Esc or the close button returns. My photos preview opens the fuller viewer with Before / After / Both modes; the Community viewer adds the download buttons.",
  },
];

export const EDITOR_TABS = [
  {
    id: "size",
    n: "1",
    label: "Size",
    short: "Size",
    tagline: "Set the format, aspect and pixel size first.",
    points: [
      "One list sets everything: Original, a platform preset — e.g. Instagram Post 1:1 · 1080 × 1080 px, YouTube Thumbnail 16:9 · 1280 × 720 px, TikTok 9:16 · 1080 × 1920 px — or Custom size….",
      "Original keeps the source aspect at the crop's native pixel size (no downscaling). A platform preset sets both the target pixels and the crop aspect; Custom size… takes exact Width and Height (64–8192 px per side).",
      "The Output card and header readout show the target, e.g. 1080 × 1080 px. Choosing a format re-fits the crop to its aspect — this replaces the old Max quality / Platform upload / Custom size switch.",
    ],
  },
  {
    id: "crop",
    n: "2",
    label: "Crop",
    short: "Crop",
    tagline: "Frame the shot inside the Size target's aspect.",
    points: [
      "Crop no longer has its own list of ratios. It shows the Crop target from Size — “Original — the frame is locked to this aspect” — and the target pixels.",
      "Drag the orange frame to move the crop, or a corner dot to resize it while keeping the aspect. Focused frame: arrow keys move, Alt + arrow keys resize (Shift = larger steps).",
      "Crop stays locked on Adjust and later steps. Return here to reframe; to change the shape or pixel size, pick a different target in Size — the frame re-fits to the new aspect.",
    ],
  },
  {
    id: "adjust",
    n: "3",
    label: "Adjust",
    short: "Adjust",
    tagline: "Four sliders — tilt, rotate, side tilt and zoom — with 0.1° control.",
    points: [
      "Tilt forward / back (−30° to +30°), Rotate (−180° to +180°), Tilt side-to-side (−30° to +30°) and Zoom (1× Auto fill to 3×). Angles move in 0.1° steps; zoom in 0.01× steps.",
      "Each angle slider has a quick row: −1° / −0.1° / 0° / +0.1° / +1°. The ± values nudge relative to the current value; 0° resets that slider only. Tilt forward/back and Tilt side-to-side can apply together.",
      "The preview shows the final cropped output at your Size target — not the whole photo. Tilt and rotation auto-zoom to fill, so no black corners appear; every value stays editable and non-destructive.",
      "On a phone the sliders are locked red and read “Locked — tap twice to adjust”. The first tap changes nothing and shows the corner toast “Press one more time to unlock”; press again to unlock, drag, then release re-locks. Desktop mouse and keyboard are never locked.",
    ],
  },
  {
    id: "branding",
    n: "4",
    label: "Brand",
    short: "Brand",
    tagline: "Add text, logo and style once — then reuse it.",
    points: [
      "Click Add branding. Signed-in text, logo and style are prefilled from your profile and saved back when you Finalize (or download the final image).",
      "Five collapsible groups: Content, Logo, Font, Style, and Size, weight & position. On phones only one opens at a time.",
      "Live preview on the Brand tab and the Finalize step. With branding on it is included in Download final image; with it off the final image is clean. Branding is never added to Original, Raw 8K or the Community final edit.",
    ],
  },
  {
    id: "finalize",
    n: "5",
    label: "Finalize",
    short: "Finalize",
    tagline: "Review, commit — and only then download or share.",
    points: [
      "Shows the Final preview (with branding when on) and a Summary: Target, Adjustments (Tilt · Rotate · Side · Zoom), Branding (Included / Off) and Status — Draft or Finalized.",
      "Drafts auto-save about half a second after you stop changing a value; reopening Edit & finalize restores them. A draft is not final: the download and Community actions stay hidden until you press Finalize.",
      "Press Finalize to commit. The status turns Finalized and the actions appear: Download final image, Share with Community or Update Community post, Original, Raw 8K, Done and Keep editing.",
      "Any later change clears Finalize and hides those actions again — press Finalize once more. Keep editing jumps back to Adjust; Done closes the editor. There is no Save or Download button in the top or bottom bar.",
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
    title: "Snap, sliders and touch",
    icon: "magnet",
    body: "Nine quick positions (top/middle/bottom × left/centre/right) also set text alignment. Snap to guides magnetises to the centre and thirds while dragging — hold Alt to bypass. Horizontal and vertical sliders give 0–100%; arrow keys nudge 1% (Shift = 5%). On touch, press a slider once for the toast, then again to unlock and drag.",
  },
  {
    title: "Background box, outline and contrast",
    icon: "palette",
    body: "Add an outline, or a Background box (Black, Orange, White or custom hex) with opacity, corner radius, padding and text alignment. Use a background on busy photos; use none when the mark itself should touch the edge. Branding appears in the Finalize preview and Download final image — never in Original, Raw 8K or the Community post.",
  },
];

export const DOWNLOAD_GUIDE = [
  {
    title: "Finalize is the gate — there is no Save or Download bar",
    text: "On paid and admin results the editor has no Save or Download button in the top bar or a bottom action bar. Go to the Finalize step and press Finalize. Only then do Download final image, Original, Raw 8K and the Community share / update action appear. Free-trial results keep their direct Download watermarked 8K button.",
  },
  {
    title: "After Finalize: the final image, plus the two clean versions",
    text: "Download final image renders your edit at the Size target: crop, tilt forward/back, rotate, tilt side-to-side, zoom and branding (when on). Original is the full-resolution source photo with EXIF/GPS stripped and orientation applied (a rotated JPEG becomes PNG). Raw 8K is the clean, unedited 8K PNG. Original and Raw 8K are plain links in the Finalize actions.",
  },
  {
    title: "Names, sizes and Download complete",
    text: "The final file is named <base>-8image-edited-<width>x<height>.png (e.g. valley-before-8image-edited-1080x1080.png). Download complete confirms the file name, pixel dimensions and size; choose Done to close the editor or Keep editing to go back. Community posts also offer Original, Raw 8K and Final edit from the Community viewer.",
  },
  {
    title: "Drafts, Done and Keep editing",
    text: "Edits auto-save as a draft while you work. Closing the editor (X or Esc) keeps that draft; reopening Edit & finalize restores it. Finalize commits it; any later change returns the status to Draft and hides the final actions until you press Finalize again. Done closes the editor; Keep editing from the Finalize step jumps back to Adjust.",
  },
  {
    title: "My photos, expiry and re-editing",
    text: "My photos lists every photo, newest first. Paid/admin cards expose a single Edit & finalize action and show an “Edited” badge once a draft or finalized recipe exists. Originals, Raw 8K and the saved edit recipe are kept for 14 days from success, then deleted — expired cards read “Expired — images are kept for 14 days”. Approved Community posts stay permanent, and your Community download counts and use notes live on under Community → Your Community posts.",
  },
];

export const GALLERY_GUIDE = {
  intro:
    "The Community at /showcase is a public, newest-first feed of real 8image results that their makers chose to share and our team approved. Every photo is public by design: the Before image is the original photo and the After image is the creator's final edit — their crop, tilt, rotate and zoom, shown without branding. Download the Original, Raw 8K or Final edit free — no login, commercial use allowed, no credit required. The Community is view-and-download only: there is no visitor Editing mode.",
  watch: [
    {
      title: "Browse newest first",
      text: "Cards preview the creator's final edit; hover or focus reveals the Before image. The newest published posts lead — there is no featured, pinned or sort control. Each card shows a byline (“Photo by {name}”, or “Shared with the 8image Community”) and a “Downloaded N times” count once a photo has downloads.",
    },
    {
      title: "The viewer",
      text: "Before / After / Both on top. In Both, drag the orange handle (Slider) or choose Side by side. Arrows or ← / → browse results; 1 / 2 / 3 switch modes; S toggles slider / side-by-side; Esc closes. The title is “Photo by {name}” (or “Community photo”), with the download count and Copy credit beside the download buttons. There is no Editing mode button for visitors.",
    },
    {
      title: "Three free downloads",
      text: "Original is the owner's full-resolution source upload (EXIF/GPS stripped); Raw 8K is the clean, unedited full-resolution result; Final edit is the creator's finalized image with branding removed. All three work signed out; the on-page images are downscaled previews. Every file download adds one to the post's “Downloaded N times” count — Original, Raw 8K and Final edit each count.",
    },
    {
      title: "Credit and the “Using this photo?” use note",
      text: "Credit is optional: Copy credit on a card or in the viewer copies “Photo by {name} — 8image Community · <origin>/showcase” (“Shared with the 8image Community · <origin>/showcase” when no name was given). After any Community download — card, viewer or the landing result viewer — an optional “Using this photo?” prompt opens without blocking the download. Pick what you're using it for (Personal use or wallpaper, Social media, Blog, article or newsletter, School or research, Client or commercial project or Something else), add an optional note (up to 240 characters), optionally Copy credit, then Send to photographer or No thanks. No login or email is needed; the note goes only to the photographer, and skipping is fine. A thank-you state confirms the send.",
    },
    {
      title: "Your Community posts and receipts",
      text: "Signed in, owners with published posts see “Your Community posts” at the top of the Community page: “N photos shared · X downloads · Y use notes”. Choose View receipts to open “Your Community receipts”: each post lists its download count and every use note (use type, optional note and date). Only the owner sees this. Receipts are stored permanently — they stay after the files leave My photos, which still keeps originals for 14 days.",
    },
    {
      title: "Report or request removal",
      text: "Report on a card flags copyright / trademark, privacy or personal safety, or another concern. To remove your own post, contact support: future listing stops, but copies already downloaded cannot be recalled.",
    },
  ],
  rights: [
    "Approved Community photos are public and permanent: anyone can view, download and use the Original, Raw 8K and Final edit — including commercially, with no credit or attribution required. A credit line is a courtesy, not a condition.",
    "Only share photos you own or have the rights to use. Sharing makes the original photo, the raw 8K result and your final edited version public.",
    "Your Community post shows your finalized edit (crop, tilt, rotate, zoom at your Size target) with all branding and watermarks stripped; the original and Raw 8K stay available alongside it.",
    "Admins review posts; customer updates go back to pending review and are hidden publicly until re-approved. Paid/admin results are eligible while their files are within the 14-day window. Approved customer posts earn 0.25 Community credit (4 = 1 token); admin posts and updates don't earn extra credit.",
  ],
};

export const MOBILE_GUIDE = {
  intro:
    "The editor is the same on a phone, rearranged for thumbs: the preview takes the stage, five tabs move to the bottom, controls collapse into a sheet, and touch sliders have a deliberate lock. Use Chrome, Safari, Firefox or Edge; on Brave for Android, turn Shields off for this site if uploads stall.",
  items: [
    {
      title: "Top bar & five bottom tabs",
    text: "Header: Close (X) and Reset crop, size & adjustments — there is no Save or Download button. Branding settings are kept. Bottom rail: Size, Crop, Adjust, Brand, Finalize; the controls sheet opens to that tab. Same order as desktop.",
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
      title: "Sliders are locked red — press twice to unlock",
      text: "Adjust and Branding sliders start locked and read red — “Locked — tap twice to adjust”. The first tap changes nothing and shows the corner toast “Press one more time to unlock”. Press again to unlock (“Drag to adjust now”), drag to set the value, then lift your finger — it re-locks. A scroll that starts on a locked slider scrolls the page; mouse and keyboard on desktop are never locked.",
    },
    {
      title: "Touch-drag branding and crop handles",
      text: "Drag branding with a finger — enlarged hit area, and padding still won't stop it reaching the edge. Drag the crop frame to move it and the corner dots to resize; the crop stays locked to the Size target's aspect on Adjust.",
    },
    {
      title: "Finalize, then download or share",
      text: "Tap Finalize for the final preview and summary, then press Finalize. Download final image, Share with Community / Update Community post, Original and Raw 8K appear. Tap Download final image to save; changing any slider afterwards needs Finalize again.",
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
      text: `Up to ${c.freeGenerations} free watermarked enhancement${Number(c.freeGenerations) === 1 ? "" : "s"} per account, limited per account, device and network and not guaranteed. Email verification may be required. Free-trial results are read-only (direct watermarked download only) and not eligible for the Community.`,
    },
    {
      title: "Packs & Community credit",
      text: "Packs are one-off purchases; bigger packs cost less per image. Approved customer Community posts earn 0.25 Community credit and 4 credits add 1 token automatically. Admin posts and updates to an existing post don't earn extra credit.",
    },
    {
      title: "Receipts, refunds & billing",
      text: "Stripe handles checkout; tokens are added after payment confirms. Go to Account → Tokens & billing → Manage billing & invoices for receipts, invoices and payment methods. Refund rules are in the Refund Policy.",
    },
    {
      title: "Your Account hub",
      text: "Account is one hub with four items: Profile & security (default), Tokens & billing, Help and Sign out. Profile & security holds your profile summary, change or set password, active sessions, Download my data and Delete account. Tokens & billing holds token balance, free trial, top-up packs, top-up history and the full token history. Help collects shortcuts to this guide, pricing help, contact and report abuse. Sign out logs you out and returns to the landing page. Approved Community posts stay public — ask support to remove one from future listing.",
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
      intro: "The signed-in app shell (New photo / My photos / Community), the avatar menu, and the first step on Enhance a photo.",
      rows: [
        {
          control: "New photo",
          where: "Header / bottom navigation",
          what: "Opens Enhance a photo — upload a new photo and see your latest result.",
          tags: ["desktop", "phone"],
        },
        {
          control: "My photos",
          where: "Header / bottom navigation",
          what: "Your library of every photo. Paid/admin cards open the editor with Edit & finalize; drafts, expiry dates and Community status show here. Files stay 14 days — Community receipts live on the Community page.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Community",
          where: "Header / bottom navigation / footer",
          what: "Browse approved Community photos newest first and download Original, Raw 8K or the Final edit — no login and no visitor editor. Cards add bylines, download counts, Copy credit and the optional “Using this photo?” prompt.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Token balance chip",
          where: "Header",
          what: "Shows your token balance (and remaining free trials); tapping it opens Account → Tokens & billing.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Avatar menu",
          where: "Header — avatar button",
          what: "Opens the account menu: Account, Tokens & billing, Help & tutorials, Home page, Admin (admin accounts only) and Sign out. The separate header sign-out icon is gone — sign out here. The mobile bottom nav keeps Account (no Admin tab); Admin is in this menu.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Account",
          where: "Avatar menu / mobile bottom navigation",
          what: "Opens the Account hub (“Your account”) with four items: Profile & security (default) — profile summary, change or set password, active sessions with Sign out other devices, Download my data and Delete account; Tokens & billing — token balance, free trial, top-up packs, top-up history, token history and Manage billing & invoices; Help — shortcuts to /help, pricing help, /contact and /report-abuse; and Sign out — logs you out and returns to the landing page. Account is also the fourth tab on the mobile bottom nav.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Tokens & billing",
          where: "Account hub → Tokens & billing / avatar menu",
          what: "Opens the Account hub on its Tokens & billing tab: token balance, free-trial left, best price per image, top-up packs (“Top up $X”), info cards, Top-up history, the full Token history ledger and Manage billing & invoices. It is also a direct item in the avatar menu. Old /billing links open this same tab.",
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
          control: "My photos → Refresh / Load more",
          where: "My photos page",
          what: "Refresh reloads results from the server. Load more appears when there are more results than the page has loaded.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "result",
      title: "Result actions & final downloads",
      intro: "The two actions under a finished enhancement — and what Finalize unlocks after them.",
      rows: [
        {
          control: "Edit & finalize",
          where: "Result actions / My photos card / My photos preview",
          what: "Paid/admin results only. Opens the five-step editor (Size → Crop → Adjust → Brand → Finalize) with your saved draft restored. It is the only way to download or share a paid/admin result now.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Compare",
          where: "Result actions / My photos preview",
          what: "Opens a before/after viewer. On the result page it shows the original and enhanced images side by side; from My photos it uses the full viewer with Before / After / Both modes and downloads.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Result action row",
          where: "Under a finished paid/admin result",
          what: "Shows just Edit & finalize and Compare (plus a Community status pill if it has a post). There is no direct Download 8K, Share with Community or Editing mode button on the result page any more — those live behind Finalize.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download watermarked 8K (free trial)",
          where: "Result actions / My photos card / My photos preview",
          what: "Free-trial results stay read-only and keep this direct download of the watermarked 8K PNG. There is no editor, Finalize, Original / Raw 8K link or Community submission for a free-trial result.",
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
          where: "After Download final image",
          what: "Confirms the final file name, pixel dimensions and size. Buttons: Done (close the editor), Keep editing (back to the editor) and Share with Community / Update Community post when available. The free-trial watermarked download uses the result-page dialog.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Community status pill",
          where: "Result actions / My photos",
          what: "On the result page: “Shared with Community” or “Community — pending review”. On My photos: “Community: pending review”, “Community: published” or “Community: unpublished”. When a post already exists, the Finalize action becomes Update Community post so the owner can replace it while files are available.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "editor-shell",
      title: "Editor shell, steps & Finalize",
      intro: "The full-screen editor: five steps, one Finalize gate, drafts that save themselves.",
      rows: [
        {
          control: "Editing steps tabs",
          where: "Editor — left rail (desktop) / bottom rail (phone)",
          what: "Five steps in order: Size → Crop → Adjust → Brand → Finalize. Arrow keys switch tabs when a tab is focused; Home / End jump to the first / last tab.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Close editor (X)",
          where: "Editor header",
          what: "Leaves the editor. Draft edits have already auto-saved, so reopening Edit & finalize restores them; Esc also closes unless you are typing in a text field.",
          tags: ["desktop", "phone"],
        },
        {
    control: "Reset crop, size & adjustments (↺)",
          where: "Editor header",
          what: "Resets the Size target, crop, rotation, zoom and both tilts to defaults (Original, full image, 0.0°, Auto fill). Branding settings are kept. Any change means Finalize is needed again.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Target dimensions readout",
          where: "Editor header",
          what: "Shows the output width × height set by the Size step — for example 1,200 × 1,600 px or 1,080 × 1,080 px.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Draft auto-save",
          where: "Editor — after any change / My photos “Edited” badge",
          what: "Changes save as a draft about half a second after you stop adjusting. Drafts restore when you reopen Edit & finalize and are labelled “Edited” in My photos — but they are not final until you press Finalize.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Finalize",
          where: "Finalize step — the only gate",
          what: "Saves and commits the current edit, sets the status to Finalized and unlocks Download final image, Original, Raw 8K and Share with Community / Update Community post. There is no Save or Download button in the top bar or a bottom bar.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Finalize summary & final preview",
          where: "Finalize step",
          what: "Shows the Final preview (with branding when on) and a Summary: Target, Adjustments (Tilt · Rotate · Side · Zoom), Branding (Included / Off) and Status — “Draft — not finalized” or “Finalized”. Changing any value after Finalize returns the status to Draft and hides the final actions.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download final image",
          where: "Finalize step — after Finalize",
          what: "Renders the full-resolution final image at the Size target with crop, tilt, rotate, zoom and branding (when on). Shows progress, then Download complete with the file name, dimensions and size.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Original",
          where: "Finalize step — after Finalize",
          what: "Downloads your full-resolution source photo with EXIF/GPS metadata stripped and orientation applied (a rotated JPEG is saved as PNG). The uploaded photo is never edited.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Raw 8K",
          where: "Finalize step — after Finalize",
          what: "Downloads the clean, unedited full-resolution 8K PNG — no crop, tilt, zoom or branding.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Done",
          where: "Finalize step / Download complete",
          what: "Closes the editor after you finalize (or from Download complete). Your finalized edit stays in My photos; the original and Raw 8K are never modified.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Keep editing",
          where: "Finalize step / Download complete",
          what: "Returns to the editor without resetting your work: from Download complete it returns to the Finalize step, from Finalize it jumps back to Adjust. Any change needs Finalize again.",
          tags: ["desktop", "phone"],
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
          where: "Editor rail (desktop)",
          what: "Reminder that every step stores settings as a recipe: the uploaded photo and the clean 8K result are never overwritten. Only Download final image creates the edited file.",
          tags: ["desktop"],
        },
      ],
    },
    {
      id: "size",
      title: "Size — format, aspect & pixels",
      intro: "The first step: choose what shape and pixel size the final image will be.",
      rows: [
        {
          control: "Target format, aspect & pixels",
          where: "Size",
          what: "One list sets format, aspect and pixel size: Original, a platform preset, or Custom size…. Each preset shows its ratio and pixel size. Choosing one re-fits the crop to that aspect.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Original",
          where: "Size",
          what: "Keeps the source aspect and the native pixel size of the crop — no downscaling. A 1200 × 1600 result stays 1200 × 1600 px.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Platform presets",
          where: "Size",
          what: "Social, video and wallpaper targets, e.g. Instagram Post — 1:1 · 1080 × 1080 px, Facebook Post — 1.91:1 · 1200 × 630 px, X (Twitter) Post — 16:9 · 1600 × 900 px, YouTube Thumbnail — 16:9 · 1280 × 720 px, TikTok — 9:16 · 1080 × 1920 px, 4K Wallpaper — 16:9 · 3840 × 2160 px.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Custom size…",
          where: "Size",
          what: "Reveals Width (px) and Height (px) fields — whole numbers from 64 to 8192 per side — and fits the crop frame to your width : height.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Width (px) / Height (px)",
          where: "Size → Custom size",
          what: "The custom output dimensions. Invalid or out-of-range values show an inline error and disable Finalize.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Output",
          where: "Size",
          what: "Confirms the target width × height and the chosen label (e.g. “Instagram Post · 1080 × 1080 px”). Explains that changing the target fits the crop to the new aspect; framing is preserved when the aspect stays the same.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "crop",
      title: "Crop — frame within the Size target",
      intro: "Frame the shot. The crop aspect always follows the Size step.",
      rows: [
        {
          control: "Crop target",
          where: "Crop",
          what: "Shows the target width × height from Size and explains that the frame is locked to this aspect. Change the target in Size to change the shape.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Crop frame",
          where: "Editor preview — Crop tab",
          what: "Drag the orange frame to move the crop, or drag a corner dot to resize while keeping the Size aspect. The area outside is dimmed. Focused frame: arrow keys move, Alt + arrow keys resize (Shift = larger steps).",
          tags: ["desktop", "phone"],
        },
        {
          control: "Corner handles",
          where: "Crop frame corners",
          what: "Drag to resize the crop; arrow keys resize from the focused corner. Large touch targets on phones.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Crop lock on Adjust & later steps",
          where: "Adjust, Brand, Finalize",
          what: "The crop is fixed once you leave Crop. The Adjust preview shows only the cropped output at the Size target — not the full photo.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Changing the target",
          where: "Size ↔ Crop",
          what: "Pick a different format in Size and the frame refits to the new aspect. Return to Crop to reframe; the old framing is preserved when the aspect stays the same.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "adjust",
      title: "Adjust — four sliders",
      intro: "Tilt forward/back, rotate, tilt side-to-side and zoom — all non-destructive, on the cropped output.",
      rows: [
        {
          control: "Tilt forward / back",
          where: "Adjust",
          what: "−30° to +30° slider (Back ↔ Straight ↔ Forward) in 0.1° steps. Perspective tilt for looking up or down at the subject. Auto-zooms to fill the frame so no black corners appear.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Rotate",
          where: "Adjust",
          what: "−180° to +180° slider in 0.1° steps. Rotation auto-zooms to fill so no black corners appear; the crop stays locked.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Tilt side-to-side",
          where: "Adjust",
          what: "−30° to +30° slider (Left ↔ Straight ↔ Right) in 0.1° steps. A horizontal perspective lean; it can be combined with Tilt forward/back.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Zoom",
          where: "Adjust",
          what: "1× (Auto fill) to 3× in 0.01× steps. Zooms into the cropped output for a tighter frame; the readout shows the multiplier or “Auto fill”.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Quick rows: −1° / −0.1° / 0° / +0.1° / +1°",
          where: "Adjust — under each angle slider",
          what: "Relative nudges for Tilt forward/back, Rotate and Tilt side-to-side. −1° and +1° move from the current value; −0.1° and +0.1° fine-tune; 0° resets that slider only.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Slider lock & unlock toast",
          where: "Phone — Adjust and Branding sliders",
          what: "Touch sliders start locked and read red — “Locked — tap twice to adjust”. The first tap changes nothing and shows the corner toast “Press one more time to unlock”. Press again to unlock (“Drag to adjust now”), drag to set the value, then lift your finger — it re-locks. A scroll started on a locked slider scrolls the page.",
          tags: ["phone"],
        },
        {
          control: "Adjust preview note",
          where: "Adjust",
          what: "“This preview is the final cropped output at your target size. Tilt and rotation auto-zoom so the frame never shows black corners; every value stays editable and non-destructive.”",
          tags: ["desktop", "phone"],
        },
        {
          control: "Live slider readouts",
          where: "Adjust",
          what: "Each slider shows its value next to the label — e.g. +0.0°, −1.2° or 2.00× — and updates while you drag, nudge or use the arrow keys.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "branding",
      title: "Branding",
      intro: "Text, logo, font, colour, background box and placement — optional, for your final image.",
      rows: [
        {
          control: "Add branding / Remove branding",
          where: "Brand tab",
          what: "Turns your overlay on or off for this image. When on it appears in the Finalize preview and in Download final image; when off, the final image is clean. Branding is never included in Original, Raw 8K or the Community final edit.",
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
          what: "0–100% sliders for the branding centre. On touch screens the sliders are locked red (“Locked — tap twice to adjust”): first tap shows the toast, second press unlocks, then drag; release re-locks.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Branding block on the preview",
          where: "Editor preview — Brand tab",
          what: "Drag the dashed orange block (or the logo-only mark) to position it. Visible ink can reach any image edge and never extends outside; a background box stays fully inside. Focused block: arrow keys nudge 1% (Shift = 5%).",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "history",
      title: "My photos",
      intro: "Your photo library, drafts and saved edits. Community download counts and use notes live in Community → Your Community posts.",
      rows: [
        {
          control: "My photos card",
          where: "My photos",
          what: `Shows the preview, status (processing / failed / success), file name, duration, expiry date, an “Edited” badge when a draft or finalized edit exists, Community status and the created time. Files are kept for ${days} days.`,
          tags: ["desktop", "phone"],
        },
        {
          control: "Edit & finalize",
          where: "My photos card / preview",
          what: "The single primary action on paid/admin results. Opens the editor with the saved draft or finalized recipe; Finalize is then needed to download the final image, Original / Raw 8K or share with the Community.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Maximize image (My photos preview)",
          where: "My photos card preview",
          what: "Opens the image preview dialog with metadata and actions: Compare, Edit & finalize and Close. Esc closes it.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Draft & Edited badge",
          where: "My photos card / Editor",
          what: "“Edited” marks a result with a saved draft or finalized recipe. Drafts auto-save while you edit and reopen with Edit & finalize; press Finalize in the editor to commit and unlock downloads.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Free-trial card",
          where: "My photos card / preview",
          what: "Free-trial results are read-only: Download original and Download 8K (watermarked) only. There is no Edit & finalize, Original/Raw after Finalize or Community submission.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Expired / refunded states",
          where: "My photos card",
          what: `Expired cards show “Expired — images are kept for ${days} days” and lose their actions. Failed generations show “Token refunded” or “Free credit restored”. Community download counts and use notes stay on the Community page.`,
          tags: ["desktop", "phone"],
        },
        {
          control: "Community status pill",
          where: "My photos card / preview",
          what: "“Community: pending review”, “Community: published” or “Community: unpublished”. Open Edit & finalize → Finalize → Update Community post to replace the post while its files are within the window.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "gallery-controls",
      title: "Community",
      intro: "Newest-first photos, three free downloads, bylines and use notes — and no visitor editor.",
      rows: [
        {
          control: "Newest first",
          where: "Community grid",
          what: "Photos are ordered newest-published first. There is no featured, pinned or sort control in the Community — the latest approvals lead.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Community card preview",
          where: "Community grid",
          what: "Click or tap to open the fullscreen before/after viewer. Hover (or keyboard focus) reveals the original Before photo behind the creator's final edit.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Photo by",
          where: "Community card / viewer",
          what: "The maker's byline. A post with a display name reads “Photo by {name}”; a post shared without one reads “Shared with the 8image Community” on cards (the viewer title is “Community photo”). The display name is optional and set when sharing.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Copy credit",
          where: "Community card / viewer / “Using this photo?” prompt",
          what: "Copies a ready-to-paste credit line: “Photo by {name} — 8image Community · <origin>/showcase” (or “Shared with the 8image Community · <origin>/showcase” when no display name was given). The label switches to “Copied”. Credit is optional — no attribution is required to use a Community photo.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Final edit (the After image)",
          where: "Community card / viewer",
          what: "The After image is the creator's finalized edit at their Size target — crop, tilt, rotate and zoom applied, with all branding and watermarks stripped.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download Original",
          where: "Community card / viewer",
          what: "The owner's full-resolution source upload, EXIF/GPS stripped and orientation applied. Free, no login needed.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download Raw 8K",
          where: "Community card / viewer",
          what: "The clean, unedited full-resolution 8K PNG. Free, no login needed.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download Final edit",
          where: "Community card / viewer",
          what: "The creator's final edited image with branding removed. Free, no login needed. On-page images are downscaled previews.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Downloaded N times",
          where: "Community card / viewer / Your Community receipts",
          what: "Shown on a Community card and in the viewer once a photo has downloads (“Downloaded 1 time” / “Downloaded N times”). Every file download counts — Original, Raw 8K and Final edit each count as one. The owner sees the count in Your Community posts → View receipts.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Using this photo?",
          where: "After any Community download — card, viewer or landing result viewer",
          what: "An optional use note prompt that opens after a download starts (the download is never blocked; it appears at most once per photo per visit). Pick what you're using the photo for — Personal use or wallpaper, Social media, Blog, article or newsletter, School or research, Client or commercial project or Something else — add an optional note (up to 240 characters), optionally Copy credit, then Send to photographer or No thanks. No login or email is needed; the note goes only to the photographer, and skipping is fine. A thank-you state confirms the send.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Your Community posts",
          where: "Community page — signed in, with published posts",
          what: "A panel for owners with published Community posts, showing “N photos shared · X downloads · Y use notes” and the note “Receipts stay here after photos leave My photos.” Choose View receipts for the per-post detail. Hidden when you have no published posts or are signed out.",
          tags: ["desktop", "phone"],
        },
        {
          control: "View receipts",
          where: "Community → Your Community posts",
          what: "Opens “Your Community receipts”: each published post lists its download count (“Downloaded N times” — all three files count) and every use note (use type, optional note and date), plus when it was published. Only the owner sees this. Receipts are stored permanently and are not part of My photos, which keeps files for 14 days.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Editing mode (Community)",
          where: "Community card / viewer — removed",
          what: "The Community is view-and-download only: there is no visitor Editing mode any more. To edit your own photo, use New photo → Edit & finalize, or Edit & finalize on your own My photos card.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Report",
          where: "Community card",
          what: "Opens the report dialog (“Report this Community image”) with three reasons — Copyright or trademark, Privacy or personal safety, Other concern — plus optional details. Reports are reviewed by the team; you can also use /report-abuse.",
          tags: ["desktop", "phone"],
        },
        {
          control: "View mode: Before / After / Both",
          where: "Viewer top bar",
          what: "Switch the viewer between the original, the creator's final edit preview and the comparison. In Both, use the Slider layout (drag the orange handle or the hidden range) or Side by side.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Previous / Next result",
          where: "Viewer stage",
          what: "Browse other Community photos without leaving the viewer. Keyboard: ← / →.",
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
      title: "Account hub, billing & support",
      intro: "The Account hub tabs, tokens, receipts, password, your data and getting help.",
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
          where: "Account → Tokens & billing",
          what: "Starts a secure Stripe Checkout for that pack. Tokens are added after payment is confirmed; larger packs have a lower price per image.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Manage billing & invoices",
          where: "Account → Tokens & billing",
          what: "Opens the Stripe Customer Portal for receipts, invoices and payment methods. It sits at the top of the Tokens & billing tab.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Change / Set password",
          where: "Account → Profile & security",
          what: "Change your password, or set one if you have only used a linked sign-in. Changing it signs out every other browser.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Sign out other devices",
          where: "Account → Profile & security",
          what: "Revokes every other signed-in browser session and keeps this one active.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download my data",
          where: "Account → Profile & security",
          what: "Downloads a JSON copy of your account details, linked sign-ins, generation metadata, saved edits, Community posts, purchases and token history.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Delete account",
          where: "Account → Profile & security",
          what: "Deletes your profile, linked sign-ins, generation history, saved edits and remaining tokens. Approved Community posts stay public unless support removes them.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Contact / Report abuse",
          where: "Footer, FAQ, Account → Help, /contact and /report-abuse",
          what: "Reach the team about enhancements, billing, accounts, privacy or Community abuse. Include your account email and any relevant result details.",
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
          q: "Where are Save and Download? I can't find them in the editor.",
          a: "The paid/admin editor no longer has Save or Download in the top bar or a bottom action bar. Go to the fifth tab, Finalize: the draft auto-saves while you edit, and pressing Finalize commits it and reveals Download final image, Original, Raw 8K and Share with Community / Update Community post. There is nothing to save before Finalize — Drafts save automatically. Free-trial results still download directly with Download watermarked 8K.",
        },
        {
          q: "I pressed Finalize, then changed a setting — the download and Community buttons vanished.",
          a: "That is the Finalize gate. Any change after Finalize — a Size target, crop, tilt, rotation, zoom, branding — clears the finalized state, hides the final actions and brings the Finalize button back. Your change is saved as a draft; return to the Finalize tab and press Finalize again to re-commit and unlock the actions.",
        },
        {
          q: "Why can't I download or submit directly from my result or My photos card?",
          a: "Paid and admin results now have one route: Edit & finalize. The result page shows only Edit & finalize and Compare; My photos cards show one Edit & finalize button. Open the editor, make your edits, then Finalize. After Finalize you get Download final image, Original, Raw 8K and Share with Community / Update Community post. Only free-trial results keep a direct Download watermarked 8K button.",
        },
        {
          q: "Why won't the sliders move on my phone? What does the red lock mean?",
          a: "Adjust and Branding sliders are deliberately locked on touch and show red with the hint “Locked — tap twice to adjust”, so a scroll or accidental tap cannot change your values. The first tap changes nothing and shows the corner toast “Press one more time to unlock”. Press the slider again to unlock (“Drag to adjust now”), drag to set the value, then lift your finger — it re-locks. A scroll that starts on a locked slider scrolls the page. With a mouse or keyboard on desktop the sliders respond immediately; there is no lock.",
        },
        {
          q: "I can't upload my photo — it's rejected or nothing happens.",
          a: `Check the format (JPEG, PNG, WebP or HEIC/HEIF) and size (up to ${mb} MB). iPhone HEIC photos are converted on our server; if that fails, export it as JPEG from Photos. Very large images are optimised automatically. On Brave for Android, turn Shields off for image.8thfloorhq.com — Shields can block uploads before they reach us — or open the site in Chrome or Firefox.`,
        },
        {
          q: "Why can't I edit my free-trial result?",
          a: "Free-trial results are watermarked and read-only. There is no editor, Finalize, crop, adjust, branding, Original / Raw 8K link or Community submission on a free-trial result — you can download the watermarked 8K PNG and compare before/after. Paid and admin results get Edit & finalize. Top up from $1 in Account → Tokens & billing when you're ready.",
        },
        {
          q: "I can't share my photo with the Community.",
          a: `Sharing happens in the editor's Finalize step, not on the result or My photos card. Open Edit & finalize on a successful paid or admin result while its files are within ${days} days, make your edits, press Finalize, then choose Share with Community. If a post already exists, the same spot reads Update Community post. Free-trial results aren't eligible; expired files can't be added; admin review is required.`,
        },
        {
          q: "How do I update my Community post?",
          a: `Open Edit & finalize on the result or its My photos card, change whatever you want, then press Finalize. The Finalize action now reads Update Community post — choose it, review the prefilled display name and caption, and submit. The new final edit replaces the old one (branding is stripped as usual); the original and Raw 8K stay public. Customer updates go back to pending review and are hidden publicly until an admin approves them. You can update while the result's files are within ${days} days. Updates don't earn extra Community credit.`,
        },
        {
          q: "My image says Expired — can I get it back?",
          a: `Paid and admin originals, Raw 8K and final edits are deleted automatically ${days} days after the enhancement succeeds; free-trial results are never stored at full resolution. Once a card shows “Expired”, the full-resolution files can no longer be downloaded or re-rendered and the Community post can't be updated. Download and save anything you want to keep within the window. Your Community download counts and use notes stay under Community → Your Community posts.`,
        },
        {
          q: "The preview looks softer than my download (or vice versa).",
          a: "Images on the website — demo images, Community previews and the editor preview — are downscaled so pages load quickly. Download final image is rendered from the full-resolution 8K master using the same Size target, crop, tilt, rotate, zoom and branding settings, so the layout matches and the detail is sharper. Full resolution is download-only; the files on the page are never the 8K originals.",
        },
        {
          q: "Why does my logo-only mark look wrong or fall back to text?",
          a: "A logo-only mark needs Show logo turned on in Brand and the text field empty. The built-in infinity mark is used until you upload your own SVG (SVG only, up to 512 KB, transparent background works best). If you clear both the text and the logo, 8image restores the default image.8thfloorhq.com watermark so Add branding always shows something.",
        },
        {
          q: "Why does my branding stop before the image edge?",
          a: "Check whether a Background box is on: the box is the visible block and stays fully inside the image, so padding and corner radius keep it off the edge. With Background set to None, the visible ink (glyphs, logo and outline) can be dragged right up to the edge — invisible padding no longer blocks it, and nothing can go outside the image. Quick-position cells intentionally sit about 4% inside the corner.",
        },
        {
          q: "I can't find a font, or the font list is empty.",
          a: "Use the search box in Brand → Font or clear the category filter back to All. The catalog loads in pages, so scroll the list or press “Load more fonts” until you find the family. A connection problem shows an inline message — retry when you're back online. If a font preview fails, the text falls back to a readable font; choosing a built-in family such as Space Grotesk always works offline.",
        },
      ],
    },
    {
      id: "basics",
      title: "Common questions",
      items: [
        {
          q: "What does 8image do?",
          a: "8image enhances a photo you upload with Nano Banana 3 so it looks like it was shot on a high-end full-frame camera, then delivers a true 8K PNG. Light, colour, clarity and texture are improved while faces, objects and composition stay the same. Use the five-step editor to set the final shape and size, adjust it and add optional branding. AI output can still be imperfect — always check your result before using it.",
        },
        {
          q: "How much does it cost?",
          a: `Up to ${free} free watermarked enhancement${free === 1 ? "" : "s"} are available subject to per-account, device and network limits. After that, each successful image costs 1 token. Prepaid packs start at $1; larger packs are cheaper per image. There is no subscription and tokens never expire. Failed renders restore the token automatically. Top up under Account → Tokens & billing.`,
        },
        {
          q: "What resolution and file format do I get?",
          a: "Paid generations are delivered as 8K PNG files (a full 8K master is 9984 × 6656 px). In the editor, Size sets the target format, aspect and pixels — Original keeps the native crop resolution, a platform preset outputs e.g. 1080 × 1080 px, or Custom size takes exact pixels. Then Crop, Adjust, Brand and Finalize. After Finalize you can Download final image, Original or Raw 8K. Full-resolution files stay available in My photos for " + days + " days; website previews are downscaled.",
        },
        {
          q: "Do free-trial images have a watermark?",
          a: "Yes. Free-trial results include an image.8thfloorhq.com watermark and are read-only — you download the watermarked 8K directly and can compare before/after. Paid generations default to clean, unwatermarked 8K PNGs. Branding you add in the editor is optional and appears only in your Download final image — never in Original, Raw 8K or the Community post.",
        },
        {
          q: "Will 8image change my face or the scene?",
          a: "No. The enhancement prompt is constrained to lighting, colour, clarity and texture while preserving identity, objects, text and composition. AI output can still be imperfect, so check the result before you rely on it.",
        },
        {
          q: "What is the Community, and how do rewards work?",
          a: "The Community at /showcase is a public, newest-first feed of real 8image results that their makers chose to share and our team approved. Every post shows the original Before photo, the creator's final edit (branding stripped) and offers three free downloads: Original, Raw 8K and Final edit. Visitors view and download only. Paid or admin results can be shared from the Finalize step while their files are kept; owners can update a post later through Finalize → Update Community post (customer updates return to review). An approved customer post earns 0.25 Community credit and 4 credits add 1 token; admin posts and updates don't earn extra credit. Posts can show a “Photo by {name}” byline and a “Downloaded N times” count; downloaders can optionally leave a use note through “Using this photo?”, and owners see counts and notes in Your Community posts.",
        },
        {
          q: "Can I use images from the Community?",
          a: "Yes. Approved Community photos are public and permanent: anyone can view, download the Original, Raw 8K and Final edit, share, modify and use them for any purpose including commercially, with no credit or attribution required. Credit is an optional courtesy — use Copy credit on a card or in the viewer, or copy the line shown with “Using this photo?”. After a download, the optional “Using this photo?” prompt can tell the photographer what you're using it for (no account or email needed; No thanks skips it). Only share photos you own or have the rights to use. Report a concern with the Report button or /report-abuse.",
        },
        {
          q: "How private are my images?",
          a: "Your images stay private unless you choose to share them with the Community and they are approved. Images are sent to Kie.ai for processing. Paid and admin full-resolution files are stored temporarily on 8image for " + days + " days and deleted automatically; free-trial results are not stored at full resolution. Approved Community posts stay public permanently; removal via support stops future listing, but copies already downloaded cannot be recalled. Analytics are first-party and cookie-less — see the Privacy Policy.",
        },
        {
          q: "How do I delete my account or export my data?",
          a: "Open Account → Profile & security → Download my data for a JSON copy of your account, history, saved edits, Community posts, purchases and token history. Account → Profile & security → Delete account removes your profile, linked sign-ins, generation history and saved edits. Approved Community posts are permanent under the Community terms; contact support if you want one removed from future listing.",
        },
        {
          q: "How do I get help with billing or a bug?",
          a: "Use Contact support and include your account email, the approximate time, what you expected and what happened. For billing, Account → Tokens & billing → Manage billing & invoices handles receipts, invoices and payment methods. Account → Help collects shortcuts to this guide, Contact support and Report abuse. Refund rules are in the Refund Policy; report abusive or infringing Community content at /report-abuse.",
        },
        {
          q: "What is the “Using this photo?” prompt?",
          a: "After you download any Community file — from a card, the viewer or the landing page's result viewer — an optional “Using this photo?” prompt opens while the download starts. It never blocks the download and appears at most once per photo per visit. Pick what you're using it for (Personal use or wallpaper, Social media, Blog, article or newsletter, School or research, Client or commercial project or Something else), add an optional note (up to 240 characters), optionally Copy credit, then choose Send to photographer or No thanks. No account or email is needed; the note goes only to the photographer, and No thanks (or closing the prompt) skips it. After sending, a thank-you state confirms it.",
        },
        {
          q: "Where can I see downloads and use notes for my Community posts?",
          a: "Sign in and open Community. If you have published posts, “Your Community posts” shows “N photos shared · X downloads · Y use notes”. Choose View receipts to open “Your Community receipts”: each post lists its download count (Original, Raw 8K and Final edit each count) and every use note — use type, optional note and date. Only you can see this panel and the notes. Receipts are stored permanently and are not part of My photos; My photos still keeps files for 14 days. A post with no notes yet says no one has told you how they're using it.",
        },
        {
          q: "What do New photo, My photos and Community cover?",
          a: "New photo is the Enhance a photo tab at / — upload a photo and enhance it to 8K. My photos at /history is your own library: paid/admin cards, drafts, expiry and Edit & finalize. Community at /showcase is the shared, newest-first feed of approved photos with three free downloads. Account — Profile & security, Tokens & billing, Help and Sign out — is in the avatar menu (Account, Tokens & billing, Help & tutorials, Home page, Admin for admins, Sign out) and in the Account tab on the mobile bottom nav. The public header, used signed out and on your /landing home page, is How it works, Community, Pricing and Help.",
        },
      ],
    },
  ];
}

export const SUPPORT_LINKS = [
  { href: "/contact", label: "Contact support", hint: "Billing, accounts, bugs, privacy" },
  { href: "/report-abuse", label: "Report abuse", hint: "Infringing or unsafe content" },
  { href: "/showcase", label: "Community", hint: "Browse real photos, free to use" },
  { href: "/account", label: "Your account", hint: "Profile & security, tokens & billing, help" },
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
      "Everything you need to turn a phone photo into a finished 8K image — on desktop or your phone. Five steps, one Finalize gate, real demo clips and every button explained.",
  },
  quickStart: {
    title: "Quick start",
    intro:
      "Eight minutes to your first 8K image — or five to skim exactly what you need. Here is the whole loop: upload, enhance, edit & finalize, then download or share with the Community.",
  },
  demos: {
    title: "Watch the demos",
    intro:
      "Seven clips recorded on the real 8image interface — no mockups. Pick a chapter, press play: every clip has a poster, a GIF fallback, exact steps and a transcript you can read without pressing play.",
  },
  enhance: {
    title: "Enhance a photo",
    intro:
      "From choosing a file to the two actions under your result. Paid and admin results lead to Edit & finalize; free-trial results download directly.",
  },
  editor: {
    title: "Inside the editor",
    intro:
      "One full-screen editor, five steps in order: Size → Crop → Adjust → Brand → Finalize. Nothing is destructive — you edit a recipe, never the original — and Finalize is the single gate for downloads and sharing.",
  },
  branding: {
    title: "Branding & exact edges",
    intro:
      "The Brand tab covers text, logos, fonts, colours, outlines, background boxes and placement. Two details matter most: a logo-only mark is allowed, and visible branding can sit flush with the image edge. Branding is included in your final image, never in Original, Raw 8K or the Community post.",
  },
  download: {
    title: "Download & My photos",
    intro:
      "Finalize first — then download. After Finalize you get the final image (edits + branding), the clean Original and the clean Raw 8K. Here is which button gives you which file, what the 14-day window means, and where your Community receipts live.",
  },
  gallery: {
    title: "Community & rewards",
    intro:
      "The Community is a public, newest-first feed of approved before/after photos: the creator's final edit without branding, plus three free downloads. Visitors view and download only — with optional credit, optional use notes, download counts and owner receipts. Here is how to browse, share, credit and earn.",
  },
  mobile: {
    title: "On your phone",
    intro:
      "The phone editor keeps the same five steps, with bottom tabs, a collapsible controls sheet, a fullscreen preview and a deliberate red lock on touch sliders. Here is the tour.",
  },
  pricing: {
    title: "Pricing & account",
    intro:
      "A token is one image. Packs are prepaid and never expire. Free trials are limited, watermarked and read-only. That is the whole model — the rest is account housekeeping: Account → Tokens & billing for top-ups, receipts and token history, and Account → Profile & security for password, sessions and data.",
  },
  reference: {
    title: "Every button, explained",
    intro:
      "The complete control reference for the app shell, the avatar menu and Account hub, the five-step editor, My photos and the Community. Search by name or filter by device — for example “Finalize”, “tilt side-to-side”, “press one more time”, “Using this photo?”, “Copy credit” or “View receipts”.",
  },
  troubleshooting: {
    title: "Troubleshooting & FAQ",
    intro:
      "Short, direct answers to the things that go wrong — including the new Finalize gate and red touch sliders — plus the common questions about pricing, privacy, quality, the Community, use notes and receipts.",
  },
};
