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
 * Paid and admin photos start with Edit & download. Finish → Save photo
 * confirms the settings. Saved photos can be downloaded from My photos.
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
    hint: "Upload → Enhance → Edit & download",
  },
  {
    id: "editor",
    icon: "crop",
    label: "Crop, resize or straighten",
    hint: "Size · Crop · Adjust → Finish",
  },
  {
    id: "branding",
    icon: "stamp",
    label: "Add a logo or watermark",
    hint: "Logo-only, exact edges, preview",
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
    title: "Edit & download",
    text: "Make any changes you want, or go straight to Finish and choose Save photo.",
  },
  {
    id: "download",
    n: "04",
    title: "Download your copy",
    text: "Choose Download for your saved photo or watermarked free trial. Sharing is optional.",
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
      text: "My photos keeps your paid originals, enhanced 8K files and edit settings for this long.",
    },
    {
      id: "gallery",
      label: "Earn",
      value: "0.25 credit",
      text: "Each approved customer post earns 0.25 Community credit. Four approvals earn one token.",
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
      trial: "Choose Download for a watermarked 8K copy. Trial photos are read-only.",
      paid: "Choose Edit & download to open Size → Crop → Adjust → Brand → Finish. Drafts save automatically.",
    },
    {
      label: "Files kept",
      trial: "Not stored at full resolution.",
      paid: `My photos keeps the original, enhanced 8K and edit settings for ${days} days after enhancement.`,
    },
    {
      label: "Community",
      trial: "Not eligible to share.",
      paid: "From Finish, share or update a saved photo. Four approved customer posts earn one token.",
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
      title: "Prepare a paid or admin photo",
      text: "Choose Edit & download. To use the result as it is, go straight to Finish and choose Save photo, then Download. You can also adjust it first.",
    },
    {
      title: "Download a free trial",
      text: "Choose Download for the watermarked 8K PNG. Use Compare on the result page to see the original and the enhancement together.",
    },
  ];
}

export const RESULT_ACTIONS = [
  {
    id: "edit",
    icon: "pencil",
    label: "Edit & download",
    summary: "Open a new paid photo or continue a draft.",
    detail:
      "Start in Size and visit any tabs you need. Finish → Save photo confirms the version you want. Next time you’ll see Download and a separate Edit button.",
  },
  {
    id: "compare",
    icon: "columns",
    label: "Compare",
    summary: "Check the enhancement before saving.",
    detail:
      "Compare the original and enhanced images side by side. In My photos, a paid photo’s preview also opens the Before / After / Both viewer. Press Esc or choose × to return.",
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
      "Choose Add branding to use your saved text, logo and style. Save photo remembers your settings for next time.",
      "Five collapsible groups: Content, Logo, Font, Style, and Size, weight & position. On phones only one opens at a time.",
      "Check the overlay in Brand and Finish. Download includes it when enabled. Other versions and Community posts leave it out.",
    ],
  },
  {
    id: "finalize",
    n: "5",
    label: "Finish",
    short: "Finish",
    tagline: "Check the preview and save your photo.",
    points: [
      "Review the size, adjustments and branding. If you like the original enhancement, skip straight to this tab.",
      "Drafts save automatically as you work. Choose Save photo to confirm your current settings. The status changes to Saved.",
      "Download gives you the saved photo with your edits. Open Other versions for the Original photo or Enhanced 8K. Use Share with Community or Update Community post only if you want to publish.",
      "Use the tabs to change anything, then choose Save photo again. Close with × when you’re done. You can download the saved version directly from My photos.",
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
    body: "Choose an outline or a Background box in Black, Orange, White or a custom colour. Adjust opacity, corner radius, padding and alignment. A box helps text stand out on busy photos. Remove the box to place the mark itself against an edge.",
  },
];

// The page and the downloadable text guide share these walkthroughs.
export const BRANDING_STEPS = [
  "Choose Edit & download on a new photo or Edit on a saved one. Open Brand → Add branding.",
  "Turn on Show logo in Logo. In Content, clear the text so only the mark remains.",
  "In Size, weight & position, reduce Size (overlay width) to about 24%. Choose the bottom-left Quick position.",
  "Drag the mark to the corner until the visible ink touches the edge.",
  "Try a Background box under Style. The entire box stays inside the photo.",
  "Choose Finish → Save photo → Download for the version with branding.",
];

export const DOWNLOAD_CHOICES = [
  ["Your first copy of a paid photo or an updated draft", "Edit & download → Finish → Save photo → Download"],
  ["Another copy with your saved edits and branding", "Result or My photos → Download"],
  ["A watermarked free-trial image", "Result or My photos → Download"],
  ["The creator’s final edit without branding", "Community card or viewer → Download"],
  ["The full-resolution photo before enhancement", "Other versions → Original photo"],
  ["The full 8K PNG before cropping, adjustments or branding", "Other versions → Enhanced 8K"],
];

export const COMMUNITY_STEPS = [
  "Choose a paid or admin photo within 14 days of enhancement. Trial photos are ineligible.",
  "Choose Edit & download, make any changes and select Finish → Save photo. For an already saved photo, choose Edit → Finish.",
  "Choose Share with Community or, if you already have a post, Update Community post.",
  "Read the terms. The original, enhanced 8K and your edit without branding will be public permanently. Confirm consent and optionally add a display name and caption.",
  "Submit for review. Customer posts and updates stay hidden until an admin approves them.",
  "Your first approval for each customer post earns 0.25 Community credit. Four approvals earn one token. Updates earn no extra credit.",
];

export const DOWNLOAD_GUIDE = [
  {
    title: "Save once, download again",
    text: "For a new paid or admin photo, choose Edit & download → Finish → Save photo. Choose Download to save a copy on your device. Next time, use Download directly from the result or My photos.",
  },
  {
    title: "Which version will I get?",
    text: "Download uses your chosen size, crop, tilt, rotation, zoom and branding. For the full-resolution source with location data removed, open Other versions → Original photo. Enhanced 8K gives you the unedited 8K PNG. Hover over, focus or tap the ? next to an action for help.",
  },
  {
    title: "Find your file",
    text: "The edited PNG includes the dimensions in its name, for example valley-before-8image-edited-1080x1080.png. The Download complete screen shows the file details. Choose Done to close it or Keep editing to return.",
  },
  {
    title: "Pick up where you left off",
    text: "Choose Edit on a saved result to change it. Once you make a change, your work becomes a draft. Close with × or Esc and use Edit & download to reopen it. Choose Save photo again when you’re ready to download or share.",
  },
  {
    title: "Keep a copy before expiry",
    text: "My photos lists recent results first. Keep any files you need on your device within 14 days of enhancement. Saving an edit leaves the expiry date unchanged. After expiry you can still find published posts and their receipts under Community → Your Community posts.",
  },
];

export const GALLERY_GUIDE = {
  intro:
    "Community shows approved photos newest first. Visitors cannot edit someone else’s post. They can compare the original with the creator’s final edit and download all three versions free, even without signing in. Commercial use is allowed and credit is optional.",
  watch: [
    {
      title: "Browse newest first",
      text: "Cards preview the creator's final edit; hover or focus reveals the Before image. The newest published posts lead — there is no featured, pinned or sort control. Each card shows a byline (“Photo by {name}”, or “Shared with the 8image Community”) and a “Downloaded N times” count once a photo has downloads.",
    },
    {
      title: "The viewer",
      text: "Choose Before, After or Both. In Both, drag the orange handle or choose Side by side. Use ← / → to browse, 1 / 2 / 3 to switch views, S to change layouts and Esc to close. Copy credit gives you the photographer’s byline when available.",
    },
    {
      title: "Three downloads, one default",
      text: "On the card or in the viewer, choose Download for the creator’s edit without branding. Open Other versions for the full-resolution Original photo or the unedited Enhanced 8K. Each file counts separately toward “Downloaded N times”.",
    },
    {
      title: "Credit and the “Using this photo?” use note",
      text: "Choose Copy credit for a ready-to-paste byline. When a download starts, “Using this photo?” can appear once per photo per visit. Pick a use, add an optional note of up to 240 characters and choose Send to photographer, or skip with No thanks. Only the photographer sees your note. You don’t need an account or email address.",
    },
    {
      title: "Your Community posts and receipts",
      text: "Sign in and open Community → Your Community posts → View receipts to see downloads and the newest 100 use notes per published photo. Only you can see your notes. They outlast the 14-day My photos window and are removed if you delete your account or the post is deleted.",
    },
    {
      title: "Report or request removal",
      text: "Report on a card flags copyright / trademark, privacy or personal safety, or another concern. To remove your own post, contact support: future listing stops, but copies already downloaded cannot be recalled.",
    },
  ],
  rights: [
    "Approved photos are public and permanent. Anyone may use all three versions, including commercially, without credit or attribution.",
    "Share only photos you own or have permission to publish. The Original photo, Enhanced 8K and your saved edit all become public.",
    "The public edit uses your chosen dimensions, crop, tilt, rotation and zoom. It excludes any branding you added in the editor.",
    "Share paid or admin photos within 14 days of enhancement. Customer posts and updates stay hidden until approved. Each approved customer post earns 0.25 Community credit. Four approvals earn one token. Admin posts and updates earn no extra credit.",
  ],
};

export const MOBILE_GUIDE = {
  intro:
    "The editor is the same on a phone, rearranged for thumbs: the preview takes the stage, five tabs move to the bottom, controls collapse into a sheet, and touch sliders have a deliberate lock. Use Chrome, Safari, Firefox or Edge; on Brave for Android, turn Shields off for this site if uploads stall.",
  items: [
    {
      title: "Top bar & five bottom tabs",
      text: "Tap Size, Crop, Adjust, Brand or Finish along the bottom to open its controls. Use × to close or the reset icon to restore the original size, crop and adjustments while keeping your branding.",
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
      title: "Save and download on a phone",
      text: "In Finish, check the preview and tap Save photo. Tap Download for your saved copy, or Other versions for Original photo and Enhanced 8K. Tap the ? beside an action for help. If you change a setting, choose Save photo again.",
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
          what: "Your recent photos, drafts, expiry dates and Community status. Choose Edit & download on new paid photos or Download on saved photos and free trials. Community receipts live on the Community page.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Community",
          where: "Header / bottom navigation / footer",
          what: "Browse approved photos, newest first. Download the creator’s edit or open Other versions. You can copy a byline or tell the photographer how you’ll use their image without signing in.",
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
      title: "Result actions & downloads",
      intro: "Prepare your first download, get another copy or check which version a button gives you.",
      rows: [
        {
          control: "Edit & download",
          where: "Result actions / My photos card / My photos preview",
          what: "Opens a new paid or admin photo or restores a draft. Edit if you like, then choose Finish → Save photo → Download.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Compare",
          where: "Result actions / My photos preview",
          what: "On the result page, see the original and the enhancement together. Paid and admin previews in My photos also offer Before / After / Both. Close the comparison to get back to the photo actions.",
          tags: ["desktop", "phone"],
        },
        {
          control: "? (action help)",
          where: "Next to photo actions",
          what: "Hover over the question mark, focus it with the keyboard or tap it to see what the adjacent action does. For example, the help beside Download explains which version you’ll get.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download (free trial)",
          where: "Result actions / My photos card / My photos preview",
          what: "Downloads the watermarked 8K PNG directly. Free trials are read-only and have no other versions or Community sharing options.",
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
          what: "Shows the file details. In the editor, choose Done to close or Keep editing to return. You can also choose Share with Community or Update Community post when available.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Community status pill",
          where: "Result actions / My photos",
          what: "Shows whether your photo is pending review, published or unpublished. Open Finish and choose Update Community post to change an existing post while its files are available.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "editor-shell",
      title: "Editor steps, saving & downloads",
      intro: "Use the five steps to prepare a photo, save your changes and choose a file.",
      rows: [
        {
          control: "Editing steps tabs",
          where: "Editor — left rail (desktop) / bottom rail (phone)",
          what: "The five steps are Size → Crop → Adjust → Brand → Finish. With a tab focused, use the arrow keys to switch steps. Home and End take you to the first and last tabs.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Close editor (X)",
          where: "Editor header",
          what: "Closes the editor and keeps your draft. Choose Edit & download to resume. Esc also closes the editor unless you’re typing in a field.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Reset crop, size & adjustments (↺)",
          where: "Editor header",
          what: "Restores the original size, full crop, zero rotation and tilts, and Auto fill. Your branding settings stay in place. If the photo changes, choose Save photo again.",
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
          where: "While editing",
          what: "Changes save as a draft shortly after you stop adjusting. Reopen the draft with Edit & download. Confirm it with Finish → Save photo when you want to download or share.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Save photo",
          where: "Finish",
          what: "Confirms your current edit. When the status reads Saved, you can download a copy, find Other versions or choose Share with Community or Update Community post. Saving alone keeps your photo private.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Preview and summary",
          where: "Finish",
          what: "Review the target size, adjustments and branding. If you change a saved photo, it returns to Draft until you choose Save photo again.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download",
          where: "Finish, the result or My photos after Save photo",
          what: "Creates a PNG at your selected size with the saved crop, tilt, rotation, zoom and branding. From My photos, you can download again without opening the editor.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Original photo",
          where: "Finish → Other versions",
          what: "Downloads your full-resolution source with EXIF and GPS metadata removed and orientation applied. A rotated JPEG may become a PNG.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Enhanced 8K",
          where: "Finish → Other versions",
          what: "Downloads the full-resolution 8K PNG before any cropping, adjustments or branding.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Other versions",
          where: "Finish after Save photo",
          what: "Reveals Original photo and Enhanced 8K. Choose Other versions again to hide both options.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Done / Keep editing",
          where: "Download complete",
          what: "Done closes the confirmation. Keep editing returns to your photo. If you make changes, choose Save photo again.",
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
          what: "Your settings are stored separately. Download creates an edited file while your original photo and enhanced 8K remain unchanged.",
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
          what: "Set exact output dimensions. Correct any invalid or out-of-range values before choosing Save photo.",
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
          where: "Adjust, Brand, Finish",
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
          what: "Turns your overlay on or off. With branding enabled, you’ll see it in the Finish preview and in your saved download. Other versions and the public Community edit exclude branding.",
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
          what: `Shows the preview, status, file name, duration, expiry date, Community status and creation time. Files are available for ${days} days after enhancement.`,
          tags: ["desktop", "phone"],
        },
        {
          control: "Edit",
          where: "Saved paid/admin result or My photos card / preview",
          what: "Reopens your saved settings. You can go to Finish to find Other versions or share the photo. If you make changes, choose Save photo again before downloading.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Maximize image (My photos preview)",
          where: "My photos card preview",
          what: "Opens the photo and its details. Paid and admin previews include Compare and the same actions as the card. Trial previews offer Download. Press Esc to close.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Draft and saved photos",
          where: "My photos card / Editor",
          what: "A draft opens with Edit & download. After Save photo, Download gives you a copy immediately and Edit reopens the settings.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Free-trial card",
          where: "My photos card / preview",
          what: "Download gives you a watermarked 8K copy. Compare is available on the original result page. In My photos, trial photos have just one download and no editor.",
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
          what: "Shows whether your Community post is pending review, published or unpublished. To update a saved photo, choose Edit → Finish → Update Community post before it expires.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "gallery-controls",
      title: "Community",
      intro: "Browse the latest photos, choose one of three free versions or send the photographer a note.",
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
          what: "After shows the creator’s saved crop, dimensions, tilt, rotation and zoom without branding. Older photos without a saved edit show the enhanced 8K instead.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Original photo",
          where: "Community card / viewer → Other versions",
          what: "The photographer’s full-resolution source with orientation applied and EXIF/GPS metadata removed. Free to download without signing in.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Enhanced 8K",
          where: "Community card / viewer → Other versions",
          what: "The full-resolution 8K PNG before the creator’s edits. Free to download without signing in.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download (Community)",
          where: "Community card / viewer",
          what: "Gives you the creator’s final edit without branding. The preview on the page is smaller than the full file.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Downloaded N times",
          where: "Community card / viewer / Your Community receipts",
          what: "Appears after the first download. Each of the three versions counts separately. Photographers can check the count in Your Community posts → View receipts.",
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
          what: "Only you can see your receipts. Each published photo lists its publication date, download count, total use notes and up to 100 of the newest notes. They stay available after the photo leaves My photos. Deleting the post or your account removes its notes.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Other versions (Community)",
          where: "Community card / viewer",
          what: "Shows Original photo and Enhanced 8K. All three downloads are free without signing in. Visitors cannot edit the post.",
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
          q: "Where do I save and download my photo?",
          a: "Drafts save automatically. For a new paid photo or draft, choose Edit & download → Finish → Save photo, then Download. You can skip the other tabs. If your photo is already saved or it’s a free trial, choose Download directly on the result or in My photos.",
        },
        {
          q: "Why did Download disappear after I made a change?",
          a: "Changing the size, crop, adjustments or branding makes the photo a draft again. Return to Finish and choose Save photo. Download and the Community actions will reappear.",
        },
        {
          q: "Where are my original photo and the unedited 8K?",
          a: "On a saved paid or admin photo, choose Edit → Finish → Other versions. Original photo gives you the full-resolution source with location data removed. Enhanced 8K gives you the PNG before your edits. On a Community post, open Other versions directly on the card or in the viewer.",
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
          a: "Free trials include a watermarked 8K PNG. Choose Download from the result or My photos. You can use Compare on the result page. To crop, adjust, add branding or share a post, use a paid enhancement. Top up under Account → Tokens & billing.",
        },
        {
          q: "I can't share my photo with the Community.",
          a: `On a paid or admin photo, choose Edit & download → Finish → Save photo, then Share with Community. If it’s already saved, choose Edit → Finish. Existing posts show Update Community post. The files must still be within ${days} days of enhancement. Trial photos are ineligible.`,
        },
        {
          q: "How do I update my Community post?",
          a: `Choose Edit on your saved photo. If you change the image, go to Finish and choose Save photo. Then choose Update Community post, review the name and caption, confirm consent and submit. Customer updates stay hidden until approved. You can update within ${days} days of enhancement. Updates earn no extra credit.`,
        },
        {
          q: "My image says Expired — can I get it back?",
          a: `Download your copies within ${days} days of enhancement. After that, the files expire and you can no longer download them or update their Community posts. Published posts and receipts stay available in Community → Your Community posts.`,
        },
        {
          q: "The preview looks softer than my download (or vice versa).",
          a: "The site displays smaller previews so pages load quickly. Download uses the full-resolution 8K file and your saved settings. If your copy has fewer pixels than expected, check the target in Size. To get the full unedited file, choose Other versions → Enhanced 8K.",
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
          a: "8image enhances your photo to an 8K PNG. In Size, Original keeps the native crop resolution. Choose a preset such as Instagram Post (1080 × 1080) or enter exact dimensions in Custom size. Choose Finish → Save photo → Download to get the PNG at that size. The full unedited PNG is under Other versions → Enhanced 8K.",
        },
        {
          q: "Do free-trial images have a watermark?",
          a: "Yes. Download gives you a watermarked 8K PNG. Paid enhancements start with a clean image. Any branding you add appears only in your personal edited download. The Original photo, Enhanced 8K and public Community edit stay free of added branding.",
        },
        {
          q: "Will 8image change my face or the scene?",
          a: "No. The enhancement prompt is constrained to lighting, colour, clarity and texture while preserving identity, objects, text and composition. AI output can still be imperfect, so check the result before you rely on it.",
        },
        {
          q: "What is the Community, and how do rewards work?",
          a: "Community shows approved photos newest first. Download gives visitors the creator’s final edit without branding. Other versions offers the Original photo and Enhanced 8K. Use Finish to share or update your own saved paid or admin photo. Each approved customer post earns 0.25 Community credit. Four approvals earn one token. Admin posts and updates earn no extra credit.",
        },
        {
          q: "Can I use images from the Community?",
          a: "Yes. Approved Community photos are public and permanent. You can download, share, modify and use any of the three versions, including commercially, without attribution. To thank the photographer, choose Copy credit or send a note after downloading. Only share photos you own or have the rights to publish. Report a concern on the card or at /report-abuse.",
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
          a: "Sign in and open Community → Your Community posts → View receipts. For each published photo, you can see the number of files downloaded across all three versions and the newest 100 use notes. Only you can see the notes. They stay after your photo leaves My photos and are removed if you delete your account or the post is deleted.",
        },
        {
          q: "What do New photo, My photos and Community cover?",
          a: "Use New photo to enhance an image. My photos keeps your recent results and drafts so you can edit or download again. Community shows public photos shared by their creators. Find your account settings and billing in the avatar menu or the Account tab on your phone.",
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
      "Turn a phone photo into an 8K image, save your edits and download a copy. Follow the steps on your computer or phone.",
  },
  quickStart: {
    title: "Quick start",
    intro:
      "Upload a photo, enhance it and choose the version you want to keep. You can skip editing or add a crop, adjustments and branding.",
  },
  demos: {
    title: "Watch the demos",
    intro:
      "Seven clips recorded on the real 8image interface — no mockups. Pick a chapter, press play: every clip has a poster, a GIF fallback, exact steps and a transcript you can read without pressing play.",
  },
  enhance: {
    title: "Enhance a photo",
    intro:
      "Choose a photo, enhance it and check the result. Free trials download directly. Paid and admin photos let you choose your edits first.",
  },
  editor: {
    title: "Inside the editor",
    intro:
      "The editor has five steps. Use Size → Crop → Adjust → Brand → Finish, or skip straight to Finish to save the enhancement as it is. The original and the enhanced 8K stay unchanged.",
  },
  branding: {
    title: "Branding & exact edges",
    intro:
      "Use Brand to add text or a logo, change its appearance and position it against the edge. Your branding appears only on your own edited download.",
  },
  download: {
    title: "Download & My photos",
    intro:
      "Choose Download to get the version shown in Finish. Once you save a photo, you can download it again directly from My photos. Open Other versions if you need the original or the unedited 8K.",
  },
  gallery: {
    title: "Community & rewards",
    intro:
      "Browse approved photos, compare the original with the creator’s edit, and download any of three free versions. Learn how to share your own work and see how people use it.",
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
      "Search for a button or filter by device. Try “Save photo”, “Other versions”, “tilt side-to-side”, “Using this photo?”, “Copy credit” or “View receipts”.",
  },
  troubleshooting: {
    title: "Troubleshooting & FAQ",
    intro:
      "Find a missing Download button, unlock a slider or check how long your files stay available. You’ll also find answers about pricing, privacy and the Community.",
  },
};
