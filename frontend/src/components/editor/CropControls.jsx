import { CheckCircle2, ChevronDown } from "lucide-react";
import { ActionHelp } from "@/components/PhotoActions";
import {
  CROP_GROUPS, SAVED_CROP, ORIGINAL_PRESET, presetById,
} from "@/lib/editor";

const SHAPES = [
  ["original", "Original", "Keep the original shape. Pull a corner to trim the edges or use Reset to bring the whole photo back."],
  ["instagram-post", "Square", "Use a 1:1 frame for a square post. The crop keeps the full resolution of your enhanced photo."],
  ["instagram-portrait", "Portrait", "Use a 4:5 frame for a tall Instagram post. Drag the photo to choose what stays in the frame."],
  ["instagram-story", "Story", "Use a tall 9:16 frame for a Story or Reel. Pinch to zoom and drag to line it up."],
  ["instagram-landscape", "Wide", "Use a wide 1.91:1 frame for a landscape post. Line the horizon up with the grid."],
];

export function CropControls({
  presetId, onPreset, width, height, targetW, targetH, busy, cropOnly, cropHint,
}) {
  const saved = presetId === SAVED_CROP;
  const preset = presetById(presetId);
  return (
    <div className="edit-crop" data-testid="editor-panel-crop">
      {!cropOnly && (
        <div className="edit-choices" role="group" aria-label="Common aspect ratios">
          {SHAPES.map(([id, name, help]) => {
            const shape = presetById(id);
            const ratio = shape?.aspect || width / height;
            return (
              <div key={id} className="edit-choice">
                <button type="button" aria-label={shape ? `${name} ${shape.ratio}` : name}
                  data-testid={"editor-preset-" + id} aria-pressed={presetId === id}
                  disabled={busy} onClick={() => onPreset(id)}>
                  <svg viewBox="0 0 28 24" fill="none" aria-hidden="true">
                    <rect x={14 - Math.min(12, 10 * ratio)} y={12 - Math.min(10, 12 / ratio)}
                      width={Math.min(24, 20 * ratio)} height={Math.min(20, 24 / ratio)}
                      stroke="currentColor" strokeWidth="1.7" rx="2" />
                  </svg>
                  <span>{name}</span>
                </button>
                <ActionHelp label={name}>{help}</ActionHelp>
              </div>
            );
          })}
        </div>
      )}
      <div className="edit-size-row">
        <label htmlFor="editor-preset" className="edit-size-menu">
          <span>{saved ? "Saved crop" : preset ? preset.label + " · " + preset.ratio : cropOnly ? "Full image" : "Original aspect ratio"}</span>
          <ChevronDown size={16} aria-hidden="true" />
          <select id="editor-preset" data-testid="editor-preset" aria-label="Aspect ratio"
            value={presetId} onChange={(e) => onPreset(e.target.value)} disabled={busy}>
            <option value={ORIGINAL_PRESET}>{cropOnly ? "Full image" : "Original aspect ratio"}</option>
            {saved && <option value={SAVED_CROP}>Saved crop</option>}
            {CROP_GROUPS.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.presets.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label} — {item.ratio}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <ActionHelp label="Aspect ratio">
          Choose a shape for your post. Your crop keeps the full resolution of the area inside the frame.
        </ActionHelp>
      </div>
      <div className="edit-dimensions" data-testid="editor-size-output">
        <span className="flex items-center gap-1.5">
          <CheckCircle2 className="text-emerald-400" size={14} aria-hidden="true" />
          Full resolution
          <ActionHelp label="Full resolution">
            Cropping removes the edges. We keep the remaining pixels at full size, even for social posts. These numbers show the dimensions of your download.
          </ActionHelp>
        </span>
        <strong data-testid="editor-crop-target-dims">{targetW.toLocaleString()} × {targetH.toLocaleString()} px</strong>
      </div>
      {cropOnly && cropHint && <p className="text-xs text-zinc-400">{cropHint}</p>}
    </div>
  );
}
