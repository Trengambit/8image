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
 * Paid and admin photos start in Edit & download. Finish → Save photo
 * confirms the settings. Download uses those settings until the next edit.
 */

export const DEMOS = [
  {
    id: "enhance-desktop",
    platform: "desktop",
    chapter: "enhance",
    title: "Enhance a photo and compare the result",
    summary:
      "Follow a phone photo from upload to an 8K result. Compare the two images before deciding what to edit.",
    duration: "0:17",
    poster: "/help/enhance-desktop-poster.jpg",
    webm: "/help/enhance-desktop.webm",
    gif: "/help/enhance-desktop.gif",
    steps: [
      "Open New photo (signed in) and choose the valley sample photo.",
      "Wait for “Photo ready ✓”, then click Enhance to 8K.",
      "Wait for the enhanced photo to appear.",
      "Choose Edit & download to prepare your copy, or Compare to check the result first.",
      "Open Compare to see both images side by side. Press Esc to return.",
    ],
    transcript: [
      { at: "0:00", text: "Enhance a photo — upload a phone photo and get a DSLR-quality 8K PNG." },
      { at: "0:02", text: "Choose a photo — JPEG, PNG, WebP or HEIC, up to 50 MB. Here, the valley sample." },
      { at: "0:04", text: "Click Enhance to 8K. If the enhancement fails, you get your token back." },
      { at: "0:11", text: "Choose Edit & download to prepare your photo, or Compare to check the result first." },
      { at: "0:14", text: "Compare checks the original against the enhanced photo side by side. Esc closes it." },
    ],
  },
  {
    id: "editor-desktop",
    platform: "desktop",
    chapter: "editor",
    title: "The five-step editor from Size to Finish",
    summary:
      "Prepare a square photo for Instagram, adjust its perspective, place your logo and save the result.",
    duration: "0:38",
    poster: "/help/editor-desktop-poster.jpg",
    webm: "/help/editor-desktop.webm",
    gif: "/help/editor-desktop.gif",
    steps: [
      "In My photos, choose Edit & download on a new paid photo.",
      "In Size, choose Instagram Post (1:1, 1080 × 1080 px). The crop frame turns square.",
      "In Crop, drag the frame to decide what stays in the photo.",
      "In Adjust, use the angle buttons to make small changes, then drag Rotate and Zoom.",
      "In Brand, choose Add branding, turn on Show logo and position it at the bottom left.",
      "In Finish, check the preview and choose Save photo.",
      "Choose Download for a private copy. Sharing with Community is optional.",
    ],
    transcript: [
      { at: "0:00", text: "Open My photos and choose Edit & download on a new paid result." },
      { at: "0:04", text: "The editor opens on Size: one list sets the format, aspect and pixels." },
      { at: "0:07", text: "Pick Instagram Post: 1:1 at 1080 × 1080 px. The crop frame refits to that aspect." },
      { at: "0:09", text: "Crop is locked to the Size target's aspect — drag the frame to frame the shot." },
      { at: "0:13", text: "Adjust has four sliders: Tilt forward/back, Rotate, Tilt side-to-side and Zoom." },
      { at: "0:22", text: "Quick rows nudge each angle by −1°, −0.1°, +0.1° or +1°; 0° resets it. Values step in 0.1°." },
      { at: "0:25", text: "Brand: add branding, turn on Show logo, then place the block bottom-left." },
      { at: "0:31", text: "In Finish, check the preview, output size, adjustments and branding." },
      { at: "0:33", text: "Choose Save photo to confirm your edits." },
      { at: "0:36", text: "Download saves a copy to your device. Share with Community is a separate choice." },
    ],
  },
  {
    id: "branding-logo-edge",
    platform: "desktop",
    chapter: "branding",
    title: "Logo-only branding & exact edges",
    summary:
      "Make a logo-only mark, drag it to the edge of the photo and see how a background box changes its position.",
    duration: "0:26",
    poster: "/help/branding-logo-edge-poster.jpg",
    webm: "/help/branding-logo-edge.webm",
    gif: "/help/branding-logo-edge.gif",
    steps: [
      "Choose My photos → Edit & download → Brand → Add branding.",
      "Turn on Show logo in Logo. Clear the text in Content to keep only the logo.",
      "Under Size, weight & position, reduce Size (overlay width) to about 24%.",
      "Choose the bottom-left Quick position. This leaves a small margin around the mark.",
      "Drag the mark to the bottom-left corner until the visible ink touches the edge.",
      "In Style, choose a black Background box. Drag again to see how the whole box stays inside the image.",
      "Open Finish and choose Save photo. Only your own Download includes the branding.",
    ],
    transcript: [
      { at: "0:00", text: "From My photos, choose Edit & download." },
      { at: "0:04", text: "Open Brand and click Add branding." },
      { at: "0:05", text: "Logo → Show logo adds the built-in infinity mark beside the text." },
      { at: "0:07", text: "Clear the text and the mark becomes logo-only — no fallback domain." },
      { at: "0:10", text: "Scale it down with Size (overlay width) so the mark sits neatly in the corner." },
      { at: "0:13", text: "Quick position bottom-left aligns the block about 4% inside the corner." },
      { at: "0:14", text: "Drag it further: the visible ink reaches the exact image edge, never beyond." },
      { at: "0:17", text: "Add a Background box. Now the box is the visible block and stays fully inside." },
      { at: "0:21", text: "Open Finish to preview the logo and choose Save photo." },
      { at: "0:24", text: "Download includes your branding. Other versions and Community posts leave it out." },
    ],
  },
  {
    id: "download-history",
    platform: "desktop",
    chapter: "download",
    title: "Save a photo and download it again",
    summary:
      "See how to save a photo without making any edits, find the original and download the saved version directly from My photos.",
    duration: "0:24",
    poster: "/help/download-history-poster.jpg",
    webm: "/help/download-history.webm",
    gif: "/help/download-history.gif",
    steps: [
      "In My photos, choose Edit & download on a new paid result.",
      "Go straight to Finish and choose Save photo to keep the current settings.",
      "Hover over the question mark next to Download to see which version you’ll get.",
      "Open Other versions to find Original photo and Enhanced 8K. Close it to return to the main action.",
      "Choose Download. The confirmation shows the file name, dimensions and size.",
      "Choose Keep editing, then close the editor with ×. Your saved photo now has a Download button in My photos.",
    ],
    transcript: [
      { at: "0:00", text: "In My photos, choose Edit & download on a new paid photo." },
      { at: "0:04", text: "Happy with the photo as it is? Go straight to Finish and choose Save photo." },
      { at: "0:07", text: "Hover over the question mark to see what Download gives you. On a phone, tap it." },
      { at: "0:10", text: "Open Other versions for the Original photo or the Enhanced 8K without edits." },
      { at: "0:13", text: "Choose Download for your saved photo, including any edits and branding." },
      { at: "0:16", text: "Download complete shows the file name, dimensions and size. Choose Keep editing to return." },
      { at: "0:19", text: "Use the tabs to make changes or close the editor with ×." },
      { at: "0:21", text: "Next time, choose Download right from My photos. Choose Edit to make changes." },
    ],
  },
  {
    id: "gallery-desktop",
    platform: "desktop",
    chapter: "gallery",
    title: "Download photos from the Community",
    summary:
      "Compare the original with the creator’s edit, choose a version and see how to send the photographer an optional note. All three downloads are free.",
    duration: "0:37",
    poster: "/help/gallery-desktop-poster.jpg",
    webm: "/help/gallery-desktop.webm",
    gif: "/help/gallery-desktop.gif",
    steps: [
      "Browse Community without signing in. The newest posts appear first.",
      "Hover over a card to reveal the original. If the photographer added a name, Copy credit copies their byline.",
      "Click a card to open the fullscreen viewer and drag the comparison handle.",
      "Switch between Before, After and Both, then choose Side by side.",
      "Hover over the question mark next to Download. Open Other versions to find Original photo and Enhanced 8K.",
      "Choose Download for the creator’s edit without branding. You can send a note about how you’ll use it or skip the prompt.",
      "Use Next to browse more photos. Esc returns to the grid.",
    ],
    transcript: [
      { at: "0:00", text: "The Community shows approved photos newest first — here, the creator's final edit, with a Photo by byline and Copy credit." },
      { at: "0:06", text: "Hover a card to peek at the original Before photo." },
      { at: "0:08", text: "Drag the handle to compare the original photo with the creator's edit." },
      { at: "0:15", text: "Switch Before, After and Both — then choose Side by side." },
      { at: "0:19", text: "Hover over the question mark to see what Download gives you. On a phone, tap it." },
      { at: "0:21", text: "Open Other versions for the Original photo or the Enhanced 8K without edits." },
      { at: "0:24", text: "Download gives you the creator's edit without branding. All three versions are free." },
      { at: "0:28", text: "A download can open an optional “Using this photo?” prompt — pick a use type, add a note, or skip." },
      { at: "0:33", text: "The arrows browse other photos. Esc or the close button returns to the grid." },
    ],
  },
  {
    id: "mobile-editor",
    platform: "phone",
    chapter: "mobile",
    title: "The phone editor: five tabs and the red slider lock",
    summary:
      "Use Size, Crop, Adjust, Brand and Finish on a phone. Try the slider lock, check your photo in fullscreen, then choose Save photo and Download.",
    duration: "0:43",
    poster: "/help/mobile-editor-poster.jpg",
    webm: "/help/mobile-editor.webm",
    gif: "/help/mobile-editor.gif",
    steps: [
      "In My photos on a phone, tap Edit & download.",
      "In Size, pick Instagram Post (1080 × 1080). In Crop, drag the square frame.",
      "Collapse the controls sheet with its handle; tapping a tab reopens it.",
      "Adjust: a single swipe leaves a locked (red) slider unchanged.",
      "First tap shows “Press one more time to unlock”; press again, drag, release — it re-locks. +1° quick rows work with a tap.",
      "Tap the preview to enter fullscreen; tap it again to exit.",
      "Brand: Add branding → Show logo → Quick position → touch-drag the block to the edge.",
      "In Finish, check the preview, choose Save photo and tap Download.",
    ],
    transcript: [
      { at: "0:00", text: "On a phone, open My photos and tap Edit & download." },
      { at: "0:04", text: "The five tabs at the bottom are Size, Crop, Adjust, Brand and Finish." },
      { at: "0:06", text: "Size sets the format and pixels — Instagram Post, 1080 × 1080. Crop frames inside that aspect." },
      { at: "0:10", text: "Tap the sheet handle to hide the controls; tapping a tab opens the sheet again." },
      { at: "0:11", text: "Adjust: sliders are locked red. A single swipe leaves the value alone." },
      { at: "0:13", text: "First tap: “Press one more time to unlock”. Press again, drag — release re-locks." },
      { at: "0:22", text: "Tap the preview for fullscreen; tap again (or the exit button) to return." },
      { at: "0:25", text: "Brand: add branding, turn on Show logo, then drag the block with a finger to the edge." },
      { at: "0:33", text: "Open Finish, review the preview and tap Save photo." },
      { at: "0:37", text: "Tap Download for the saved photo with your edits and branding." },
      { at: "0:41", text: "Choose Done to close. If you make more edits, choose Save photo again." },
    ],
  },
  {
    id: "submit-gallery",
    platform: "desktop",
    chapter: "gallery",
    title: "Share & update a Community post",
    summary:
      "Start from a saved photo, review which files will be public and send the post for review. Then update the caption on the same post.",
    duration: "0:49",
    poster: "/help/submit-gallery-poster.jpg",
    webm: "/help/submit-gallery.webm",
    gif: "/help/submit-gallery.gif",
    steps: [
      "Choose Edit on your saved photo, then Finish → Share with Community.",
      "Read the terms. The original, enhanced 8K and your edit without branding become public when approved.",
      "Confirm consent, add an optional display name and caption, then submit for review.",
      "Each approved customer post earns 0.25 Community credit. Four approvals earn one token.",
      "To update the same post, choose Edit → Finish → Update Community post.",
      "Change your caption, confirm consent and submit again. Customer updates return to review without earning extra credit.",
    ],
    transcript: [
      { at: "0:00", text: "To share a saved photo, open My photos and choose Edit." },
      { at: "0:06", text: "Open Finish, then choose Share with Community." },
      { at: "0:10", text: "Read the terms. The original, enhanced 8K and your edit without branding become public." },
      { at: "0:14", text: "Tick consent, add an optional display name and caption, then submit." },
      { at: "0:15", text: "An admin reviews each post. Four approved customer posts earn one token." },
      { at: "0:33", text: "To update your post, choose Edit, then Finish and Update Community post." },
      { at: "0:37", text: "Change your caption, confirm the terms and send the update for review." },
      { at: "0:46", text: "Customer updates are hidden until an admin re-approves — and no extra credit is awarded." },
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
