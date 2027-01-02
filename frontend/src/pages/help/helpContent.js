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
 * My photos tracks enhancement and offers direct edit, download and sharing.
 * Finish remains available for reviewing edits and downloading other versions.
 */

export const HELP_UPDATED = "January 2027";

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
    hint: "Upload → Enhance to 8K → Download",
  },
  {
    id: "editor",
    icon: "crop",
    label: "Crop or straighten a photo",
    hint: "Crop · Adjust · Brand · Finish",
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
    hint: "Drag, pinch to zoom, preview fullscreen",
  },
  {
    id: "troubleshooting",
    icon: "lifebuoy",
    label: "Fix a problem",
    hint: "Drafts, sharing, expiry and uploads",
  },
];

export const WORKFLOW_STEPS = [
  {
    id: "enhance",
    n: "01",
    title: "Upload a photo",
    text: "Choose a JPEG, PNG, WebP or HEIC/HEIF file from your phone or computer.",
  },
  {
    id: "enhance",
    n: "02",
    title: "Enhance to 8K",
    text: "Use one token or an available free trial. Wait for the upload to finish.",
  },
  {
    id: "enhance",
    n: "03",
    title: "Find it in My photos",
    text: "My photos opens automatically. Follow progress there. When the photo is ready, you can download it or edit a paid photo first.",
  },
  {
    id: "download",
    n: "04",
    title: "Download your copy",
    text: "Choose Download in My photos. On a draft, confirm Save & download. Free trials include a watermark. Sharing is optional.",
  },
];

export const ACCOUNT_STEPS = [
  "Create an account with email and password, or choose a sign-in provider shown on the page.",
  "Verify your email if prompted. Free trials also depend on device and network limits.",
  "Choose New photo to upload your first picture.",
];

export function uploadTips(config = DEFAULT_CONFIG) {
  return [
    "Start with a sharp, well-lit photo. Avoid screenshots, heavy filters and text overlays.",
    `Choose a JPEG, PNG, WebP or HEIC/HEIF file up to ${config.maxUploadMb} MB. 8image converts HEIC/HEIF on the server.`,
    "Very large photos may be optimised before upload. The enhanced file is an 8K PNG.",
    "AI can change fine details. Check faces, lettering and other important features in Compare.",
  ];
}

export const RENDER_TIP =
  "My photos opens automatically and shows the progress of your enhancement. Rendering usually takes 30–90 seconds and can take longer. You can leave and return later. If the enhancement fails, your token or free trial is restored automatically.";

function freeTrialTerms(count) {
  const free = Number(count) || 0;
  return free > 0
    ? `Eligible users can enhance up to ${free} image${free === 1 ? "" : "s"} for free with a watermark. Limits apply per account, device and network. You may need to verify your email.`
    : "Free trials are currently unavailable.";
}

/** Quick facts strip under the hero. */
export function quickFacts(config = DEFAULT_CONFIG) {
  const c = { ...DEFAULT_CONFIG, ...config };
  return [
    {
      id: "upload",
      label: "Bring",
      value: `${c.maxUploadMb} MB`,
      text: "Choose a sharp, well-lit JPEG, PNG, WebP or HEIC/HEIF photo.",
    },
    {
      id: "wait",
      label: "Wait",
      value: "30–90 sec",
      text: "Typical rendering time after upload. Some photos take longer.",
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
  const days = Number(c.historyRetentionDays) || 14;
  return [
    {
      label: "What it costs",
      trial: freeTrialTerms(c.freeGenerations),
      paid: "One token per successful enhancement. Tokens never expire. No subscription.",
    },
    {
      label: "Watermark",
      trial: "An image.8thfloorhq.com watermark is included.",
      paid: "Clean, unwatermarked 8K PNG. Branding you add is optional and goes only into your final image.",
    },
    {
      label: "Editing",
      trial: "Choose Download for a watermarked 8K copy. Trial photos are read-only.",
      paid: "Choose Edit in My photos to open Crop → Adjust → Brand → Finish. Drafts save automatically.",
    },
    {
      label: "Files kept",
      trial: "Download your watermarked copy promptly. 8image does not keep a full-resolution trial file.",
      paid: `My photos keeps the original, enhanced 8K and edit settings for ${days} days after enhancement.`,
    },
    {
      label: "Community",
      trial: "Not eligible to share.",
      paid: "Share or update a post from My photos. Four approved customer posts earn one token.",
    },
  ];
}

export function enhanceSteps(config = DEFAULT_CONFIG) {
  const c = { ...DEFAULT_CONFIG, ...config };
  return [
    {
      title: "Open New photo",
      text: "Sign in or create an account. Choose New photo to open Enhance a photo.",
    },
    {
      title: "Add your photo",
      text: `Choose a JPEG, PNG, WebP or HEIC/HEIF file up to ${c.maxUploadMb} MB. Drag it onto the upload panel or tap the panel to browse your files.`,
    },
    {
      title: "Check “Photo ready ✓”",
      text: "Check the name and dimensions. Tap the thumbnail for a larger preview or use Change photo to pick another file before you spend a token.",
    },
    {
      title: "Click Enhance to 8K",
      text: "Keep this tab open until My photos appears. Your photo will update automatically when it’s ready, even if you leave and come back. If enhancement fails, your token or free trial is restored.",
    },
    {
      title: "Choose what to do in My photos",
      text: "On a paid or admin photo, choose Download for the 8K PNG or Edit to crop, adjust or add branding. Choose Share with Community to review the terms before posting.",
    },
    {
      title: "Download a free trial",
      text: "Choose Download to keep your watermarked 8K PNG. To compare it with your original, open the photo and choose Compare before leaving My photos.",
    },
  ];
}

export const RESULT_ACTIONS = [
  {
    id: "edit",
    icon: "pencil",
    label: "Edit",
    summary: "Open a paid photo or continue a draft.",
    detail:
      "Start in Crop and use any tabs you need. Finish → Save photo confirms your settings. Choose Edit again any time before the photo expires.",
  },
  {
    id: "download",
    icon: "download",
    label: "Download",
    summary: "Keep a full-resolution PNG.",
    detail:
      "Get your enhanced 8K image or your saved edit. If you have a draft, confirm Save & download first. Free trials include a watermark.",
  },
  {
    id: "share",
    icon: "share",
    label: "Share with Community",
    summary: "Choose whether to make a photo public.",
    detail:
      "Review the files and terms, then confirm consent to submit. If you’ve already shared the photo, choose Update Community post instead.",
  },
  {
    id: "compare",
    icon: "columns",
    label: "Compare",
    summary: "Check the enhancement before saving.",
    detail:
      "Open the photo in My photos and choose Compare. Switch between Before, After and Both. To see the photos together, choose Both → Side by side. Close with × or Esc.",
  },
];

export const EDITOR_TABS = [
  {
    id: "crop",
    n: "1",
    label: "Crop",
    short: "Crop",
    tagline: "Choose a shape and keep the crop at full resolution.",
    points: [
      "Keep Original for the photo’s shape, or choose Square, Portrait, Story or Wide. Open Aspect ratio for more shapes. An older edit may show Saved crop to preserve its proportions.",
      "Presets set only the shape. Full resolution shows how many pixels you’ll keep. On a 6144 × 8192 photo, the largest Portrait (4:5) crop is 6144 × 7680 px. Square (1:1) keeps 6144 × 6144 px.",
      "Drag the photo under the frame. Pull a corner inward to keep a smaller area with fewer pixels. Pinch to zoom without changing the crop dimensions.",
      "With the frame focused, use the arrow keys to move the photo or Alt + arrow keys to resize the crop. Hold Shift for larger steps.",
    ],
  },
  {
    id: "adjust",
    n: "2",
    label: "Adjust",
    short: "Adjust",
    tagline: "Straighten the photo and correct perspective.",
    points: [
      "Choose a tool and drag the ruler left or right. Use Rotate to level a horizon, Vertical to straighten a building photographed from below and Horizontal to correct a view from one side.",
      "Tap −1°, −0.1°, +0.1° or +1° for a small change. Tap 0° to reset just that angle. Switching tools keeps your other adjustments.",
      "You can also swipe across the preview to change the selected angle. Switch to Zoom to get closer (1× to 3×) and drag to reposition the photo. The preview automatically fills the corners as you rotate or tilt.",
    ],
  },
  {
    id: "branding",
    n: "3",
    label: "Brand",
    short: "Brand",
    tagline: "Add text, logo and style once — then reuse it.",
    points: [
      "Choose Add branding to use your saved text, logo and style. Save photo remembers your settings for next time.",
      "Use Text and Logo to choose what appears. Change the lettering in Font, add a background in Style, then open Layout to size and position the mark.",
      "Check the overlay in Brand and Finish. Download includes it when enabled. Other versions and Community posts leave it out.",
    ],
  },
  {
    id: "finalize",
    n: "4",
    label: "Finish",
    short: "Finish",
    tagline: "Check the preview and save your photo.",
    points: [
      "Check the dimensions under Crop, then review the adjustments and branding. If you like the original enhancement, skip straight to this tab.",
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
    body: "Open Logo and turn on Show logo. Under Text, clear the wording. The built-in infinity mark uses your text colour until you upload an SVG. If you turn the logo off with no text, the default image.8thfloorhq.com wording returns.",
  },
  {
    title: "Drag to the exact image edge",
    icon: "move",
    body: "To place the visible ink of your text, outline or logo against the edge, set Background box to None. With a background, the whole box stays inside the image. Quick position leaves about a 4% margin at the corners.",
  },
  {
    title: "Snap, sliders and touch",
    icon: "magnet",
    body: "In Layout, choose one of nine quick positions or drag the mark on the photo. Snap to guides aligns it to the centre and thirds. Hold Alt to bypass snapping. Use the arrow keys for 1% changes or Shift + arrow keys for 5%. On a phone, drag sliders sideways to adjust and swipe up or down to scroll.",
  },
  {
    title: "Background box, outline and contrast",
    icon: "palette",
    body: "Choose an outline or a Background box in Black, Orange, White or a custom colour. Adjust opacity, corner radius, padding and alignment. A box helps text stand out on busy photos. Remove the box to place the mark itself against an edge.",
  },
];

// The page and the downloadable text guide share these walkthroughs.
export const BRANDING_STEPS = [
  "In My photos, choose Edit, then Brand → Add branding.",
  "Turn on Show logo in Logo. Open Text and clear the wording so only the mark remains.",
  "Open Layout, reduce Size to about 24% and choose the bottom-left Quick position.",
  "Drag the mark to the corner until the visible ink touches the edge.",
  "Try a Background box under Style. The entire box stays inside the photo.",
  "Choose Finish → Save photo → Download for the version with branding.",
];

export const DOWNLOAD_CHOICES = [
  ["The enhanced 8K or your saved edit with branding", "My photos → Download"],
  ["The changes in your current draft", "My photos → Download → Save & download"],
  ["A watermarked free-trial image", "My photos → Download"],
  ["The creator’s final edit without branding", "Community card or viewer → Download"],
  ["The full-resolution photo before enhancement", "Other versions → Original photo"],
  ["The full 8K PNG before cropping, adjustments or branding", "Other versions → Enhanced 8K"],
];

export const COMMUNITY_STEPS = [
  "Choose a paid or admin photo before its expiry date in My photos. Free trials cannot be shared.",
  "Choose Share with Community directly on the photo. If you already have a post, choose Update Community post.",
  "Read the terms. The original photo, enhanced 8K and final edit without branding will all be public on approval. Add an optional display name and caption.",
  "Tick the consent box and submit. If the button says Save & share or Save & update, it also saves your current version.",
  "The form closes. Keep this tab open until you see confirmation. You can keep using 8image while the post is prepared. Check My photos before retrying if you lose your connection.",
  "Customer posts and updates stay hidden until an admin approves them. Admin posts go live immediately.",
  "Each new customer post earns 0.25 Community credit on approval. Four approvals earn one token. Updates earn no extra credit.",
];

export const DOWNLOAD_GUIDE = [
  {
    title: "Download from My photos",
    text: "Choose Download on the photo. A new enhancement or a saved edit downloads directly. If you have a draft, choose Save & download to keep your changes and get the file.",
  },
  {
    title: "Which version will I get?",
    text: "A saved edit includes your crop, adjustments and branding. For other files, open Edit → Finish and choose Save photo if needed. Other versions offers Original photo with location data removed and Enhanced 8K before your edits.",
  },
  {
    title: "Find your file",
    text: "Look in your browser’s downloads. The edited PNG name includes the crop dimensions, such as valley-before-8image-edited-6144x7680.png. After downloading from the editor, choose Done to close or Keep editing to return.",
  },
  {
    title: "Pick up where you left off",
    text: "Changes save as a draft while you edit. Close with × or Esc and choose Edit in My photos to continue. Only choose Save photo in Finish when you’re happy with your changes.",
  },
  {
    title: "Keep a copy before expiry",
    text: "Check the expiry date in My photos and download your files before then. Saving an edit keeps the same expiry date. Published posts and receipts stay available in Community → Your Community posts.",
  },
];

export const GALLERY_GUIDE = {
  intro:
    "Community shows approved photos newest first. Visitors cannot edit someone else’s post. They can compare the original with the creator’s final edit and download all three versions free, even without signing in. Commercial use is allowed and credit is optional.",
  watch: [
    {
      title: "Browse newest first",
      text: "Cards show the creator’s final edit. Hover over a photo or focus it with your keyboard to see the original. Look for “Photo by” and the photographer’s name, or “Shared with the 8image Community” for an unnamed post. The “Downloaded N times” count appears after the first download.",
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
      title: "Copy credit or send a note",
      text: "Choose Copy credit for a ready-to-paste byline. When a download starts, “Using this photo?” can appear once per photo per visit. Pick a use, add an optional note of up to 240 characters and choose Send to photographer, or skip with No thanks. Only the photographer sees your note. You don’t need an account or email address.",
    },
    {
      title: "Your Community posts and receipts",
      text: "Sign in and open Community → Your Community posts → View receipts to see downloads and the newest 100 use notes per published photo. Only you can see your notes. They stay after the photo leaves My photos. Deleting your account or the post removes the notes.",
    },
    {
      title: "Report or request removal",
      text: "Choose Report on a card to flag a concern about rights, privacy or safety. To request removal of your own post, contact support. Removing a post stops future listings. Copies already downloaded cannot be recalled.",
    },
  ],
  rights: [
    "Anyone may use all three versions, including commercially, without credit. Approved posts stay public after account deletion unless removed. Permission to use copies already downloaded is permanent.",
    "Share only photos you own or have permission to publish. The Original photo, Enhanced 8K and your saved edit all become public.",
    "The public edit uses your full-resolution crop, tilt, rotation and zoom. It excludes any branding you added in the editor.",
    "Share before the photo expires in My photos. Customer posts and updates stay hidden during review. Admin posts and updates earn no extra credit.",
  ],
};

export const MOBILE_GUIDE = {
  intro:
    "Look for Crop, Adjust, Brand and Finish down the left or along the bottom. Your phone uses whichever layout gives the photo more room.",
  items: [
    {
      title: "Find the controls",
      text: "When the tabs are on the left, look on the right for close, fullscreen, help and reset. Tap × to close. Reset restores the full photo and clears adjustments while keeping your branding.",
    },
    {
      title: "Frame your subject",
      text: "In Crop, choose an aspect ratio. Drag the photo under the frame or pull a corner inward to trim the edges. Check Full resolution for the pixel dimensions. Pinch to zoom in Crop or Adjust without changing those dimensions.",
    },
    {
      title: "Straighten the photo",
      text: "In Adjust, select Rotate, Vertical or Horizontal. Swipe left or right across the photo or drag the ruler. Use the grid as a guide. Tap 0° to reset the selected angle.",
    },
    {
      title: "Reposition after zooming",
      text: "Select Zoom in Adjust and drag the photo with one finger. If you reach an edge, zoom in a little to give yourself more room to move.",
    },
    {
      title: "Place a logo or text",
      text: "In Brand, choose Add branding. Use Layout to pick a position, then drag the mark to the exact spot. Drag a slider sideways to change its value or swipe up and down to scroll.",
    },
    {
      title: "See more of the preview",
      text: "Tap the selected tab or the chevron above the tools to hide them. Tap either again to bring them back. For fullscreen, tap the photo or the expand button. Tap the photo again or choose Exit fullscreen preview to return.",
    },
    {
      title: "Save and download on a phone",
      text: "In Finish, check the preview and tap Save photo. Tap Download for your saved copy, or Other versions for Original photo and Enhanced 8K. Tap the ? beside an action for help. If you change a setting, choose Save photo again.",
    },
    {
      title: "Large photos and HEIC",
      text: "Tap the upload panel to choose from Photos or Files. 8image converts HEIC/HEIF on the server. If conversion fails, try a JPEG. If the file is too large, save a smaller copy first. If an upload stalls in Brave on Android, try Chrome or Firefox.",
    },
  ],
};

export function pricingNotes(config = DEFAULT_CONFIG) {
  const c = { ...DEFAULT_CONFIG, ...config };
  const trialPack = c.tokenPacks?.find((pack) => pack.label === "Trial");
  const packNote = trialPack
    ? ` The $${trialPack.amount_usd} Trial pack is a paid top-up, separate from the free trial.`
    : "";
  return [
    {
      title: "Tokens are simple",
      text: "One token covers one successful 8K enhancement. 8image uses a token when you start and restores it if the enhancement fails. Available tokens are used before free trials. Tokens never expire and there’s no subscription.",
    },
    {
      title: "Free trial",
      text: `${freeTrialTerms(c.freeGenerations)} Trial results can’t be edited or shared with the Community.${packNote}`,
    },
    {
      title: "Community credit",
      text: "Each approved customer post earns 0.25 Community credit. Four approvals reach 1.00 credit and add 1 token automatically. Admin posts and updates earn no extra credit.",
    },
    {
      title: "Receipts, refunds & billing",
      text: "Stripe handles checkout. Tokens appear once payment is confirmed. Open Account → Tokens & billing → Manage billing & invoices for receipts, invoices and payment methods. See the Refund Policy for refund rules.",
    },
    {
      title: "Your Account hub",
      text: "The Account hub has four items. Open Profile & security to manage your password, sessions and data. Tokens & billing shows your balance, packs and history. Account → Help links to tutorials, pricing, support and abuse reports. Choose Sign out to return to the home page.",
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
      intro: "Find your photos, account settings and upload controls.",
      rows: [
        {
          control: "New photo",
          where: "Header / bottom navigation",
          what: "Opens Enhance a photo so you can upload another image.",
          tags: ["desktop", "phone"],
        },
        {
          control: "My photos",
          where: "Header / bottom navigation",
          what: "Follow the progress of an enhancement. When it’s ready, use Download or, on eligible photos, Edit and Share with Community. Check expiry dates and post status here.",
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
          what: "Shows your balance. Select it to open Account → Tokens & billing.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Avatar menu",
          where: "Header — avatar button",
          what: "Choose Account, Tokens & billing, Help & tutorials, Home page or Sign out. Administrators can also open Admin here.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Account",
          where: "Avatar menu / mobile bottom navigation",
          what: "Open the Account hub from the avatar menu or the Account tab on your phone. The four items are Profile & security, Tokens & billing, Help and Sign out. Use Profile & security to manage your password and sessions, download your data or delete your account.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Tokens & billing",
          where: "Account hub → Tokens & billing / avatar menu",
          what: "Opens Account → Tokens & billing. Check your balance, free trials, Top-up history and Token history. Choose a pack to top up or Manage billing & invoices for receipts.",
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
          what: "Starts the upload. Once accepted, it opens My photos and continues rendering there. A failed enhancement restores your token or trial credit.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Photo ready ✓",
          where: "Enhance a photo — upload panel",
          what: "Check the file name, size and dimensions before enhancing. Tap the thumbnail for a larger view or choose Change photo to replace it. Large photos may be optimised before upload.",
          tags: ["desktop", "phone"],
        },
        {
          control: "My photos → Refresh / Load more",
          where: "My photos page",
          what: "Progress updates automatically. If you lose your connection, use Refresh to check the status before starting over. Load more shows older photos.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "result",
      title: "Result actions & downloads",
      intro: "Choose what to do with a photo in My photos. You can download an enhancement without opening the editor.",
      rows: [
        {
          control: "Download / Save & download",
          where: "My photos card or preview",
          what: "On a new paid photo, Download gives you the enhanced 8K PNG. Saved edits include any branding. If you have a draft, review it and choose Save & download to confirm.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Compare",
          where: "My photos → open a photo",
          what: "Compare your original and enhanced photos. Select Before, After or Both. For a free trial, compare during the first visit to My photos while your original is still open.",
          tags: ["desktop", "phone"],
        },
        {
          control: "? (action help)",
          where: "Next to photo actions and editor controls",
          what: "Hover over the question mark, focus it with the keyboard or tap it. Each tip explains the nearby control, from the shape of a crop to the version you’ll download.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download (free trial)",
          where: "My photos card or preview",
          what: "Downloads the watermarked 8K PNG directly. Free trials are read-only and have no other versions or Community sharing options.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Enhancement progress",
          where: "My photos → photo being enhanced",
          what: "The bar estimates progress. If rendering takes longer than usual, let it continue. You can leave and come back. Check the same photo before starting again.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download complete dialog",
          where: "After a download",
          what: "Shows the file details. In the editor, choose Done to close or Keep editing to return. You can also choose Share with Community or Update Community post when available.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Community submission progress",
          where: "After confirming a Community submission",
          what: "Keep the tab open. You can use other parts of 8image while the post is prepared. At 100%, the server has confirmed your submission. If a submission fails, choose Check My photos or Review & retry as shown.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "editor-shell",
      title: "Editor tabs, saving & downloads",
      intro: "Choose the edits you want, save your changes and pick a file.",
      rows: [
        {
          control: "Editor tabs",
          where: "Left on desktop, left or bottom on a phone",
          what: "The four tabs are Crop → Adjust → Brand → Finish. On a phone, tap the selected tab to hide or show its tools. With a tab focused, use the arrow keys to switch tabs. Home and End take you to the first and last tabs.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Close editor (X)",
          where: "Top or right side of the editor",
          what: "Closes the editor and keeps your draft. Choose Edit in My photos to resume. Esc also closes the editor unless you’re typing in a field.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Reset crop and adjustments (↺)",
          where: "Top or right side of the editor",
          what: "Restores the full photo and 1× zoom, and resets rotation and both perspective angles. Your branding stays in place. If the photo changes, choose Save photo again.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Crop dimensions",
          where: "Finish → Crop",
          what: "Check the width and height of your saved PNG before downloading. To keep more pixels, return to Crop and enlarge the frame.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Draft auto-save",
          where: "While editing",
          what: "Changes save as a draft shortly after you stop adjusting. Choose Edit to continue, or Download → Save & download to confirm the draft and get a copy.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Save photo",
          where: "Finish",
          what: "Confirms your current edit. When the status reads Saved, you can download a copy, find Other versions or share the photo. Saving alone doesn’t publish or update a Community post.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Preview and summary",
          where: "Finish",
          what: "Review the crop, adjustments and branding. Editing a saved photo makes it a draft again.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Download",
          where: "My photos, or Finish after Save photo",
          what: "Downloads a full-resolution PNG. A saved edit includes the crop, tilt, rotation, zoom and branding. From My photos, you can download again without opening the editor.",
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
          what: "In the editor, Done closes the editor and Keep editing returns to your photo. If you make changes, choose Save photo again. A direct download from My photos offers Done.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Controls sheet handle",
          where: "Phone, at the top of the tools panel",
          what: "Tap the chevron beside the hint to hide the tools. Tap it again or choose any tab to bring them back. Tapping the selected tab also hides or shows the tools.",
          tags: ["phone"],
        },
        {
          control: "Expand / Exit fullscreen",
          where: "Open fullscreen preview / Exit fullscreen preview",
          what: "Tap the photo or the expand button to hide the controls. Tap again or choose Exit fullscreen preview to return.",
          tags: ["phone"],
        },
        {
          control: "Share with Community / Update Community post",
          where: "My photos card or preview, or Finish in the editor",
          what: "Review which files will be public, confirm consent and submit. Save & share or Save & update also saves your current version. You can keep using 8image while the tab stays open. Customer posts and updates stay hidden during review.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "size",
      title: "Crop — aspect ratio and resolution",
      intro: "Pick a shape. The pixels inside the frame determine the dimensions of your download.",
      rows: [
        {
          control: "Visual presets",
          where: "Crop",
          what: "Pick Original, Square, Portrait, Story or Wide. The preset sets the frame’s proportions. Use the ? beside a shape for details.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Original",
          where: "Crop",
          what: "Keeps the original proportions and the native pixel size of the crop. Dragging a corner changes how many pixels you keep.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Full preset list (Aspect ratio)",
          where: "Crop",
          what: "Choose a shape such as Instagram Portrait (4:5), YouTube Thumbnail (16:9) or TikTok (9:16). The editor keeps the crop at full resolution.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Portrait and Square",
          where: "Crop",
          what: "With a 6144 × 8192 photo, the largest 4:5 Portrait crop is 6144 × 7680 px. The largest 1:1 Square crop is 6144 × 6144 px.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Saved crop",
          where: "Crop → Aspect ratio",
          what: "An older edit with its own proportions opens with this option selected. Keep it to preserve the shape or choose another ratio to reframe.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Full resolution",
          where: "Crop",
          what: "Shows the width and height of the crop in pixels. Drag a corner and watch these values change. Zooming preserves the dimensions.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "crop",
      title: "Crop — framing and gestures",
      intro: "Move the photo and change how much of it fits in the frame.",
      rows: [
        {
          control: "Grid",
          where: "Crop and Adjust preview",
          what: "Line up a horizon with a horizontal guide, or check a wall or tree against a vertical guide. The lines stay out of your download.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Crop frame",
          where: "Editor preview — Crop tab",
          what: "Drag the photo under the frame. Only the area inside is kept. With the frame focused, use the arrow keys to move the photo or Alt + arrow keys to resize the crop. Hold Shift for larger steps.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Corner handles",
          where: "Crop frame corners",
          what: "Drag a corner to resize the crop while keeping its proportions. You can also focus a corner and use the arrow keys.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Pinch to zoom",
          where: "Phone — Crop or Adjust preview",
          what: "Spread two fingers on the preview to get closer. Bring them together to zoom out. The output dimensions stay the same.",
          tags: ["phone"],
        },
        {
          control: "Move the photo after zooming",
          where: "Crop or Adjust → Zoom",
          what: "Drag the photo to reframe it. If an edge stops you moving farther, zoom in a little first.",
          tags: ["desktop", "phone"],
        },
      ],
    },
    {
      id: "adjust",
      title: "Adjust — tools and ruler",
      intro: "Choose one tool at a time. Your other settings stay applied while you work.",
      rows: [
        {
          control: "Rotate",
          where: "Adjust",
          what: "Level a horizon or turn the photo up to 180° in either direction, in 0.1° steps. The photo fills the frame as you turn it.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Vertical",
          where: "Adjust",
          what: "Correct forward or backward tilt when the camera was pointing up or down. Adjust from −30° to +30° in 0.1° steps.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Horizontal",
          where: "Adjust",
          what: "Correct a side-to-side tilt when the camera was off to one side. Adjust from −30° to +30° in 0.1° steps. You can combine this with Vertical.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Zoom",
          where: "Adjust",
          what: "Move closer to the subject, from 1× to 3× in 0.01× steps. Drag the photo to change what’s in view.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Angle buttons (−1° / −0.1° / 0° / +0.1° / +1°)",
          where: "Adjust → Rotate, Vertical or Horizontal",
          what: "Tap a plus or minus button to change the current angle by that amount. Tap 0° to reset just the selected angle.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Adjustment ruler",
          where: "Adjust",
          what: "Choose a tool, then drag the ruler sideways. The angle or zoom level updates as you move. With the ruler focused, use the arrow keys to make small changes.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Swipe across the preview",
          where: "Adjust → Rotate, Vertical or Horizontal",
          what: "Drag left or right on the photo to change the selected angle. The grid helps you straighten lines. The preview fills the corners automatically.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Reset zoom to 1×",
          where: "Adjust → Zoom",
          what: "Remove the extra zoom and recenter the photo. The crop and angle adjustments stay in place.",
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
          what: "Add branding opens Text, Logo, Font, Style and Layout. Open Text to remove branding. Your mark appears in Finish and your saved download. Other versions and the public Community edit exclude branding.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Branding text",
          where: "Text",
          what: "Enter up to 200 characters on six lines. Clear the text with Show logo on for a logo-only mark. If both text and logo are off, the default image.8thfloorhq.com wording returns.",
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
          what: "Choose an SVG up to 512 KB. A transparent background works best. Your uploaded logo is saved to your profile for reuse.",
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
          what: "Search by font name or choose a category. Select a font to preview it on the photo. Scroll or choose Load more fonts to see more choices.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Text color",
          where: "Style",
          what: "Eleven quick swatches (White, Black, Orange, Red, Amber, Yellow, Green, Teal, Blue, Violet, Pink) or a custom hex value.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Text outline / thickness",
          where: "Style",
          what: "Outline the letters to help them stand out. Choose the outline colour and set the thickness to 0–35% of the font size.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Background box",
          where: "Style",
          what: "Choose None, Black, Orange, White or a custom colour. With a background, the whole box stays inside the image. Choose None to drag the visible ink to the edge.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Background opacity / Corner radius / Box padding X & Y",
          where: "Style",
          what: "Set opacity from 0–100%. Corner radius and horizontal and vertical padding range from 0–150% of the font size. Padding affects placement only when a background is on.",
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
          where: "Layout",
          what: "Font weight for the chosen family, shown with its name (Thin … Black). The available range follows the font.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Size",
          where: "Layout",
          what: "Scales the mark from 5% to 95% of the image width. Logo and text scale together. Reset style restores the default size, position, font and colours while keeping your text and logo.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Letter spacing / Line height",
          where: "Layout",
          what: "Set letter spacing from −8% to +50% and line height from 80% to 200% for multi-line text.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Opacity / Rotation",
          where: "Layout",
          what: "Change the opacity of the whole mark from 5–100% or rotate it from −180° to +180°. The mark stays inside the image.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Quick position (3 × 3)",
          where: "Layout",
          what: "Choose one of nine positions. Corner positions leave about a 4% margin. The column also sets text alignment.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Snap to guides",
          where: "Layout",
          what: "As you drag, the mark snaps to the centre and thirds of the image. Hold Alt to bypass snapping.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Horizontal / Vertical position",
          where: "Layout",
          what: "Position the centre of your mark using the 0–100% sliders. On a phone, drag sideways to adjust a slider or swipe up and down to scroll.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Branding block on the preview",
          where: "Editor preview — Brand tab",
          what: "Drag your text or logo-only mark to position it. Without a Background box, the visible ink can reach any edge. Focus the mark and use the arrow keys to move it 1% at a time, or hold Shift to move it 5%.",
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
          what: `Follow progress as your photo renders. When it’s ready, choose an action under the preview. Download paid files within ${days} days of enhancement. Save trial copies promptly.`,
          tags: ["desktop", "phone"],
        },
        {
          control: "Edit",
          where: "My photos → paid or admin photo",
          what: "Opens Crop or resumes your latest edits. Use Finish to review and save your changes. You can also download or share directly from My photos.",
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
          what: "Choose Edit to continue a draft. Choose Download to save a copy of the photo. If it’s a draft, confirm Save & download or cancel to keep editing.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Free-trial card",
          where: "My photos card / preview",
          what: "Choose Download to get your watermarked 8K copy. Open the photo before leaving My photos to compare it with the original. Trial photos cannot be edited or shared with the Community.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Expired / refunded states",
          where: "My photos card",
          what: `After ${days} days, paid photos expire and their files are no longer available from My photos. A failed enhancement may show “Token refunded” or “Free credit restored”.`,
          tags: ["desktop", "phone"],
        },
        {
          control: "Community status pill",
          where: "My photos card / preview",
          what: "Shows whether your Community post is pending review, published or unpublished. Choose Update Community post directly on your photo before it expires.",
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
          what: "The most recently published Community photos appear first.",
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
          what: "The byline shows “Photo by” and the name the photographer chose when sharing. If they left the name blank, the card says “Shared with the 8image Community”.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Copy credit",
          where: "Community card / viewer / “Using this photo?” prompt",
          what: "Copies a credit line with the photographer’s name when available and a link to the Community. The label changes to Copied. Giving credit is optional.",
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
          what: "When the download starts, you can choose how you’ll use the photo and add a note of up to 240 characters. Choose Send to photographer or skip with No thanks. Only the photographer sees your note. The prompt appears at most once per photo per visit.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Your Community posts",
          where: "Community page — signed in, with published posts",
          what: "Sign in to see totals for your published photos, downloads and use notes. Choose View receipts for each photo’s details. This panel appears once you have a published post.",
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
          what: "Choose a reason in Report this Community image and add details if you like. You can also use Report abuse.",
          tags: ["desktop", "phone"],
        },
        {
          control: "View mode: Before / After / Both",
          where: "Viewer top bar",
          what: "Before shows the original and After shows the creator’s edit. In Both, drag the orange handle to compare them or choose Side by side.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Previous / Next result",
          where: "Viewer stage",
          what: "Browse other photos without leaving the viewer. You can also use the left and right arrow keys.",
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
          what: "Use email and password or a sign-in provider shown on the page. Verify your email if prompted. Free trials are subject to account, device and network limits.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Forgot password / Reset password",
          where: "Sign in",
          what: "Enter the email you used to sign up. If it’s registered, you’ll receive a reset link. Request a new one if it expires.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Top up $X",
          where: "Account → Tokens & billing",
          what: "Opens Stripe Checkout for the selected pack. Tokens appear after payment is confirmed.",
          tags: ["desktop", "phone"],
        },
        {
          control: "Manage billing & invoices",
          where: "Account → Tokens & billing",
          what: "When Stripe billing is available, this button at the top of Tokens & billing opens the Stripe portal for receipts, invoices and payment methods.",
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
  const days = Number(c.historyRetentionDays) || 14;
  const mb = Number(c.maxUploadMb) || 50;
  return [
    {
      id: "fixes",
      title: "Troubleshooting",
      items: [
        {
          q: "Where do I save and download my photo?",
          a: "Choose Download in My photos. New enhancements and saved photos download directly. Drafts save automatically. To keep the current edit, confirm Save & download. You can also choose Finish → Save photo in the editor, then Download.",
        },
        {
          q: "Why am I asked to save my draft?",
          a: "Every change to the crop, adjustments or branding makes your photo a draft again. Save & download confirms this version and gives you a copy. Cancel if you want to keep editing.",
        },
        {
          q: "Where are my original photo and the unedited 8K?",
          a: "On a saved paid or admin photo, choose Edit → Finish → Other versions. Original photo gives you the full-resolution source with location data removed. Enhanced 8K gives you the PNG before your edits. On a Community post, open Other versions directly on the card or in the viewer.",
        },
        {
          q: "How do I fine-tune a photo on my phone?",
          a: "Open Adjust and choose a tool. For Rotate, Vertical or Horizontal, drag the ruler sideways or swipe across the photo. Tap +0.1° or −0.1° for a small correction and 0° to reset that angle. In Crop or Adjust, pinch to zoom. To move the photo, open Crop or select Zoom in Adjust.",
        },
        {
          q: "I can't upload my photo — it's rejected or nothing happens.",
          a: `Check the format (JPEG, PNG, WebP or HEIC/HEIF) and size (up to ${mb} MB). If an iPhone photo fails to convert, export it as a JPEG and try again. If uploads stall in Brave for Android, try opening the site in Chrome or Firefox.`,
        },
        {
          q: "Why can't I edit my free-trial result?",
          a: "Free trials include a watermarked 8K PNG. In My photos, choose Download. Open your photo to use Compare before leaving the page. A paid enhancement lets you crop, adjust, add branding and share a post. Top up under Account → Tokens & billing.",
        },
        {
          q: "I can't share my photo with the Community.",
          a: `Open My photos and choose Share with Community on a paid or admin photo. Existing posts show Update Community post. Only photos within ${days} days of enhancement are eligible. If a submission is already in progress, keep the tab open and check the status before trying again.`,
        },
        {
          q: "How do I update my Community post?",
          a: `In My photos, choose Update Community post. Review the photo, name and caption, confirm consent and submit. Customer updates stay hidden until approved. You can update within ${days} days of enhancement. Updates earn no extra credit.`,
        },
        {
          q: "My image says Expired — can I get it back?",
          a: `Download your copies within ${days} days of enhancement. After expiry you can no longer download from My photos or update an existing Community post. If you shared the photo, its published versions and receipts are still available in Community.`,
        },
        {
          q: "The preview looks softer than my download (or vice versa).",
          a: "The site displays smaller previews so pages load quickly. Download renders your crop from the full-resolution 8K photo. A tighter crop keeps fewer pixels. Check Full resolution in Crop and pull a corner outward to keep more of the photo. To get the full unedited file, choose Other versions → Enhanced 8K.",
        },
        {
          q: "Why does my logo-only mark look wrong or fall back to text?",
          a: "A logo-only mark needs Show logo turned on in Brand and the text field empty. The built-in infinity mark is used until you upload your own SVG (SVG only, up to 512 KB, transparent background works best). If you clear both the text and the logo, 8image restores the default image.8thfloorhq.com watermark so Add branding always shows something.",
        },
        {
          q: "Why does my branding stop before the image edge?",
          a: "Check whether a Background box is on. Its padding keeps the mark away from the edge. In Brand → Style, set Background box to None and drag the visible ink of the text, outline or logo to the edge. Quick position leaves about a 4% margin in the corners.",
        },
        {
          q: "I can't find a font, or the font list is empty.",
          a: "Open Brand → Font, choose All and search by name. Scroll the list or choose Load more fonts. If the list won’t load, check your connection and try again. If a preview is missing, try a built-in font such as Space Grotesk.",
        },
      ],
    },
    {
      id: "basics",
      title: "Common questions",
      items: [
        {
          q: "What does 8image do?",
          a: "8image enhances a photo with Nano Banana 3 and produces an 8K PNG. The enhancement focuses on lighting, colour, clarity and texture. Use Compare to check the result against your original. On paid photos you can crop, straighten or add your own branding before downloading.",
        },
        {
          q: "How much does it cost?",
          a: `Each successful paid enhancement costs one token. Prepaid tokens never expire. Check prices in Account → Tokens & billing. Available tokens are used before free trials. ${freeTrialTerms(c.freeGenerations)}`,
        },
        {
          q: "What resolution and file format do I get?",
          a: "Download saves a PNG at the full resolution of your crop. Presets set only the aspect ratio. For example, a 6144 × 8192 photo can give you a 6144 × 7680 Instagram Portrait (4:5) or a 6144 × 6144 Square (1:1). Check Full resolution in Crop for your exact dimensions. To download the entire unedited PNG, choose Other versions → Enhanced 8K.",
        },
        {
          q: "Do free-trial images have a watermark?",
          a: "Yes. Download gives you a watermarked 8K PNG. Paid enhancements start with a clean image. Any branding you add appears only in your personal edited download. The Original photo, Enhanced 8K and public Community edit stay free of added branding.",
        },
        {
          q: "Will 8image change my face or the scene?",
          a: "It can. The enhancement aims to preserve faces, objects, text and composition, but AI can change details. Open Compare and check important features, especially faces and lettering, before using the photo.",
        },
        {
          q: "What is the Community, and how do rewards work?",
          a: "Community shows approved photos newest first. Download gives visitors the creator’s final edit without branding. Other versions offers Original photo and Enhanced 8K. Use My photos to share or update your own paid or admin photo. Each approved customer post earns 0.25 Community credit. Four approvals earn one token. Admin posts and updates earn no extra credit.",
        },
        {
          q: "Can I use images from the Community?",
          a: "Yes. You can download, share, modify and use any of the three versions, including commercially, without attribution. To thank the photographer, choose Copy credit or send a note after downloading. Report a concern on the card or at /report-abuse.",
        },
        {
          q: "How private are my images?",
          a: `8image sends photos to Kie.ai for processing. Your photos are private unless you share them with the Community and they are approved. Paid and admin files stay in My photos for ${days} days. 8image does not store full-resolution trial results. Approved posts stay public after account deletion. Support can remove a listing, but copies already downloaded cannot be recalled.`,
        },
        {
          q: "How do I delete my account or export my data?",
          a: "Open Account → Profile & security → Download my data for a JSON copy of your account, history, saved edits, Community posts, purchases and token history. Delete account removes your profile, linked sign-ins, generation history and saved edits. Approved Community posts stay public unless removed. Contact support to request removal.",
        },
        {
          q: "How do I get help with billing or a bug?",
          a: "Choose Contact support. Include your account email, the approximate time, what you expected and what happened. Find receipts and payment methods in Account → Tokens & billing → Manage billing & invoices. Account → Help links to support and Report abuse.",
        },
        {
          q: "What is the “Using this photo?” prompt?",
          a: "This optional prompt appears at most once per photo per visit. Your download has already started. Choose how you’ll use the photo, add an optional note of up to 240 characters and choose Send to photographer. Only the photographer sees your note. No account or email is needed. You can also choose Copy credit or skip the prompt with No thanks.",
        },
        {
          q: "Where can I see downloads and use notes for my Community posts?",
          a: "Sign in and open Community → Your Community posts → View receipts. For each published photo, you can see the number of files downloaded across all three versions and the newest 100 use notes. Only you can see the notes. They stay after your photo leaves My photos and are removed if you delete your account or the post is deleted.",
        },
        {
          q: "What do New photo, My photos and Community cover?",
          a: "New photo starts an enhancement. My photos opens automatically to show progress and keeps your recent results and drafts. Community shows public photos shared by their creators. Find your account settings and billing in the avatar menu or the Account tab on your phone.",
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
      "These seven silent clips show the 8image interface with sample photos and simulated results. Pick a clip to watch with captions, or read the steps and transcript below it.",
  },
  enhance: {
    title: "Enhance a photo",
    intro:
      "Start in New photo. Once the upload finishes, My photos opens automatically and shows your progress. Choose what to do when your photo is ready.",
  },
  editor: {
    title: "Inside the editor",
    intro:
      "The editor has four tabs. Use Crop → Adjust → Brand → Finish to make and save changes. The original and enhanced 8K stay unchanged. For an untouched copy, choose Download in My photos.",
  },
  branding: {
    title: "Branding & exact edges",
    intro:
      "Use Brand to add text or a logo, change its appearance and position it against the edge. Your branding appears only on your own edited download.",
  },
  download: {
    title: "Download & My photos",
    intro:
      "Choose Download on a photo to keep a full-resolution copy. If it’s a draft, confirm Save & download. Find the original or the unedited 8K under Other versions in the editor.",
  },
  gallery: {
    title: "Community & rewards",
    intro:
      "Browse approved photos, compare the original with the creator’s edit, and download any of three free versions. Learn how to share your own work and see how people use it.",
  },
  mobile: {
    title: "On your phone",
    intro:
      "Use the four tabs on the left or along the bottom to frame your photo, correct perspective, add your mark and save your copy.",
  },
  pricing: {
    title: "Pricing & account",
    intro:
      "Paid enhancements use prepaid tokens. Check your balance, top up or find receipts in Account → Tokens & billing. Open Account → Profile & security for passwords, sessions and your data.",
  },
  reference: {
    title: "Every button, explained",
    intro:
      "Search for a button or filter by device. Try “Save photo”, “Other versions”, “ruler”, “Using this photo?”, “Copy credit” or “View receipts”.",
  },
  troubleshooting: {
    title: "Troubleshooting & FAQ",
    intro:
      "Find a missing Download button, fine-tune a photo on your phone or check how long files stay available. You’ll also find answers about pricing, privacy and the Community.",
  },
};
