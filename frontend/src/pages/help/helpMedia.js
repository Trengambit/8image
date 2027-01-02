/**
 * Demo library metadata for /help.
 *
 * Each clip is recorded from the real 8image UI by tools/help_media/capture.py
 * (desktop viewport: 1440×900, encoded at 1280×800, phone: 390×844 touch
 * emulation). The built SPA serves the files from frontend/public/help/.
 *
 * Steps are authored here. The recorder's --sync-transcripts flag copies
 * captions and times for the selected clips from the capture manifest.
 * The player uses this metadata when the manifest cannot be loaded.
 */

export const DEMOS = [
  {
    id: "enhance-desktop",
    platform: "desktop",
    chapter: "enhance",
    title: "Enhance a photo and compare the result",
    summary:
      "Follow a photo from New photo to My photos. Compare it with the original and choose what to do next.",
    duration: "0:22",
    poster: "/help/enhance-desktop-poster.jpg",
    webm: "/help/enhance-desktop.webm",
    gif: "/help/enhance-desktop.gif",
    steps: [
      "Sign in and select New photo to open Enhance a photo. Choose a picture from your device. This demo uses a valley landscape.",
      "When “Photo ready ✓” appears, check the thumbnail and choose Enhance to 8K.",
      "Wait for the upload to finish. My photos opens automatically and shows progress until the photo is ready.",
      "Choose Download on the card, or choose Edit or Share with Community on an eligible photo.",
      "Open the photo and choose Compare. Choose Side by side to see the original and the enhancement together. Press Esc to return.",
    ],
    transcript: [
      { at: "0:00", text: "Open New photo to get started." },
      { at: "0:02", text: "Choose a photo and check the thumbnail. Change photo lets you pick a different file." },
      { at: "0:06", text: "Choose Enhance to 8K and wait for the upload to finish." },
      { at: "0:07", text: "My photos opens automatically. Your photo updates when it’s ready." },
      { at: "0:13", text: "Choose Edit, Download or Share with Community directly on the photo." },
      { at: "0:15", text: "Open the photo and choose Compare to check the enhancement." },
      { at: "0:19", text: "Side by side shows the original and the enhancement together. Press Esc to return." },
    ],
  },
  {
    id: "editor-desktop",
    platform: "desktop",
    chapter: "editor",
    title: "The four editor tabs from Crop to Finish",
    summary:
      "Prepare a square photo for Instagram, adjust its perspective, place your logo and save the result.",
    duration: "0:36",
    poster: "/help/editor-desktop-poster.jpg",
    webm: "/help/editor-desktop.webm",
    gif: "/help/editor-desktop.gif",
    steps: [
      "In My photos, choose Edit on a paid photo.",
      "In Crop, choose Square for a 1:1 frame. Check Full resolution and drag the photo into position.",
      "Open Adjust, choose Rotate and drag the ruler. Use Vertical and Horizontal to correct the perspective.",
      "Try a +1° or +0.1° change. Select Zoom to bring the subject closer.",
      "In Brand, choose Add branding. Turn on Show logo in Logo, then choose the bottom-left position in Layout.",
      "In Finish, check the preview and choose Save photo.",
      "Choose Download for a private copy. Sharing with Community is optional.",
    ],
    transcript: [
      { at: "0:00", text: "Open My photos and choose Edit." },
      { at: "0:04", text: "In Crop, choose an aspect ratio." },
      { at: "0:05", text: "Choose Square for a 1:1 crop at full resolution." },
      { at: "0:08", text: "Drag the photo under the frame. Use the grid to line up your shot." },
      { at: "0:12", text: "In Adjust, choose Rotate and drag the ruler to straighten the photo." },
      { at: "0:15", text: "Try Vertical and Horizontal. Use the angle buttons to fine-tune." },
      { at: "0:19", text: "Choose Zoom and drag the ruler for a closer view." },
      { at: "0:23", text: "In Brand, add your logo. Open Layout to place it at the bottom left." },
      { at: "0:30", text: "Check the preview in Finish." },
      { at: "0:32", text: "Choose Save photo to confirm your edits." },
      { at: "0:34", text: "Choose Download. Sharing is optional." },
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
      "Choose My photos → Edit → Brand → Add branding.",
      "Turn on Show logo in Logo. Open Text and clear the wording to keep only the logo.",
      "Under Layout, reduce Size to about 24%.",
      "Choose the bottom-left Quick position. This leaves a small margin around the mark.",
      "Drag the mark to the bottom-left corner until the visible ink touches the edge.",
      "In Style, choose a black Background box. Drag again to see how the whole box stays inside the image.",
      "Open Finish and choose Save photo. Only your own Download includes the branding.",
    ],
    transcript: [
      { at: "0:00", text: "From My photos, choose Edit." },
      { at: "0:04", text: "Open Brand and click Add branding." },
      { at: "0:05", text: "In Logo, turn on Show logo for the infinity mark." },
      { at: "0:07", text: "Open Text and clear the wording to keep just the logo." },
      { at: "0:10", text: "Open Layout and reduce Size to make the logo smaller." },
      { at: "0:13", text: "Choose the bottom left." },
      { at: "0:14", text: "Drag the logo until its edge touches the corner of the photo." },
      { at: "0:17", text: "Try a Background box. The whole box stays inside the photo." },
      { at: "0:21", text: "Open Finish to preview the logo and choose Save photo." },
      { at: "0:24", text: "Only your Download includes branding." },
    ],
  },
  {
    id: "download-history",
    platform: "desktop",
    chapter: "download",
    title: "Save a photo and download it again",
    summary:
      "Download a photo directly from My photos. See where to find the original, the enhanced 8K and the saved edit.",
    duration: "0:36",
    poster: "/help/download-history-poster.jpg",
    webm: "/help/download-history.webm",
    gif: "/help/download-history.gif",
    steps: [
      "Choose Download on a new photo in My photos to get the full 8K PNG. Choose Done to return.",
      "For other versions, choose Edit, then Finish → Save photo.",
      "Hover over the question mark next to Download to see which version you’ll get.",
      "Open Other versions to find Original photo and Enhanced 8K. Close it to return to the main action.",
      "Choose Download. The confirmation shows the file name, dimensions and size.",
      "Choose Keep editing, then close the editor with ×. Use Download in My photos for another copy of the saved version.",
    ],
    transcript: [
      { at: "0:00", text: "Choose Download in My photos for the enhanced 8K PNG." },
      { at: "0:03", text: "Choose Done to return to your photo." },
      { at: "0:06", text: "For the original or another version, choose Edit." },
      { at: "0:10", text: "Open Finish and choose Save photo." },
      { at: "0:13", text: "Hover over or tap the ? beside Download for help." },
      { at: "0:15", text: "Open Other versions for Original photo or Enhanced 8K." },
      { at: "0:18", text: "Choose Download for your saved photo, including any edits and branding." },
      { at: "0:28", text: "Check the file details. Choose Keep editing to return." },
      { at: "0:32", text: "Use a tab to edit or × to close." },
      { at: "0:33", text: "Choose Download for another copy of your saved photo." },
    ],
  },
  {
    id: "gallery-desktop",
    platform: "desktop",
    chapter: "gallery",
    title: "Download photos from the Community",
    summary:
      "Compare the original with the creator’s edit, choose a version and see how to send the photographer an optional note. All three downloads are free.",
    duration: "0:38",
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
      { at: "0:00", text: "Community shows the newest posts first. Look for Photo by and Copy credit on the card." },
      { at: "0:06", text: "Hover to see the original photo." },
      { at: "0:08", text: "Drag the handle to compare the original photo with the creator’s edit." },
      { at: "0:16", text: "Try Before, After and Both, then choose Side by side." },
      { at: "0:20", text: "Hover over or tap the ? beside Download for help." },
      { at: "0:23", text: "Open Other versions for Original photo or Enhanced 8K." },
      { at: "0:26", text: "Download saves the creator’s edit without branding." },
      { at: "0:29", text: "In “Using this photo?”, send a note or skip with No thanks." },
      { at: "0:35", text: "Use the arrows to browse. Press Esc to return to the grid." },
    ],
  },
  {
    id: "mobile-editor",
    platform: "phone",
    chapter: "mobile",
    title: "Pinch, swipe and drag in the phone editor",
    summary:
      "Frame a square photo, straighten it and place a logo with your fingers. Check the preview in fullscreen, then save and download your photo.",
    duration: "0:49",
    poster: "/help/mobile-editor-poster.jpg",
    webm: "/help/mobile-editor.webm",
    gif: "/help/mobile-editor.gif",
    steps: [
      "In My photos, tap Edit. The four tabs appear down the left or along the bottom, depending on how the photo fits.",
      "In Crop, tap Square for a 1:1 frame. Check Full resolution for the pixel dimensions. Pinch to zoom and drag to line up the photo.",
      "Tap the chevron above the tools to hide them, then tap Adjust to reopen them. You can also tap the selected tab to hide or show its tools.",
      "Choose Rotate and drag the ruler. Tap −0.1° for a small correction.",
      "Select Horizontal and swipe across the preview. Switch to Zoom to move the photo.",
      "Tap the preview to enter fullscreen and tap again to exit.",
      "In Brand, choose Add branding → Logo → Show logo. Pick a position in Layout and drag the mark to the edge.",
      "In Finish, check the preview, choose Save photo and tap Download.",
    ],
    transcript: [
      { at: "0:00", text: "On a phone, open My photos and tap Edit." },
      { at: "0:04", text: "In Crop, tap Square for a full-resolution 1:1 crop." },
      { at: "0:06", text: "Pinch to zoom. Spread two fingers to get closer, then drag the photo under the frame." },
      { at: "0:10", text: "Tap the chevron, then tap Adjust." },
      { at: "0:13", text: "Choose Rotate and drag the ruler. Tap −0.1° to fine-tune." },
      { at: "0:16", text: "Choose Horizontal and swipe across the photo." },
      { at: "0:19", text: "Choose Zoom and drag the photo to reframe it." },
      { at: "0:22", text: "Tap the preview for fullscreen. Tap again to return." },
      { at: "0:25", text: "In Brand, turn on Show logo. Pick a corner in Layout, then drag the mark to the edge." },
      { at: "0:32", text: "Open Finish, review the preview and tap Save photo." },
      { at: "0:36", text: "Tap Download for the saved photo with your edits and branding." },
      { at: "0:47", text: "Tap Done to close." },
    ],
  },
  {
    id: "submit-gallery",
    platform: "desktop",
    chapter: "gallery",
    title: "Share & update a Community post",
    summary:
      "Start from a saved photo, review which files will be public and send the post for review. Then update the caption on the same post.",
    duration: "0:58",
    poster: "/help/submit-gallery-poster.jpg",
    webm: "/help/submit-gallery.webm",
    gif: "/help/submit-gallery.gif",
    steps: [
      "In My photos, choose Share with Community on your paid photo.",
      "Read the terms. The original, enhanced 8K and final edit without branding become public when approved.",
      "Confirm consent, add an optional display name and caption, then submit. Save & share also saves the current version.",
      "The form closes. Keep the tab open while your post is prepared. You can keep using 8image. Look for confirmation in My photos.",
      "Each approved customer post earns 0.25 Community credit. Four approvals earn one token.",
      "To update the same post, choose Update Community post directly on your photo.",
      "Change your caption, confirm consent and submit again. Customer updates return to review without earning extra credit.",
    ],
    transcript: [
      { at: "0:00", text: "Open My photos and choose Share with Community on the photo." },
      { at: "0:05", text: "On approval, the original, enhanced 8K and unbranded edit become public." },
      { at: "0:08", text: "Confirm consent and submit." },
      { at: "0:10", text: "Keep this tab open. You can use the rest of 8image while your post is prepared." },
      { at: "0:31", text: "An admin reviews each customer post. Four approved posts earn one token." },
      { at: "0:34", text: "Choose Update Community post on the same photo." },
      { at: "0:38", text: "Change your caption, confirm the terms and send the update for review." },
      { at: "0:41", text: "Keep this tab open. You can use the rest of 8image while your post is prepared." },
      { at: "0:55", text: "Updates stay hidden during review and earn no extra credit." },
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
