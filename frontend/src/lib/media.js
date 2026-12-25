import { api } from "@/lib/api";

/** Download a Blob with a filename without leaving the page. */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Fetch the full-resolution result bytes. Clean (unwatermarked) results are
 * fetched directly from Kie's Cloudflare CDN using the short-lived URL from
 * /source; watermarked results and fallbacks go through 8image's /file proxy.
 */
export async function fetchGenerationBytes(gen) {
  if (!gen) throw new Error("Generation is missing.");
  if (gen.direct_available) {
    try {
      const data = await api(`/api/generations/${gen.id}/source`);
      if (data?.url) {
        const direct = await fetch(data.url, { mode: "cors" });
        if (direct.ok) return await direct.blob();
      }
    } catch {
      // Fall through to the authenticated 8image proxy.
    }
  }
  const res = await fetch(gen.file_url, { credentials: "same-origin" });
  if (!res.ok) {
    let detail = "";
    try {
      detail = (await res.json())?.error || "";
    } catch {
      // non-JSON error body
    }
    if (res.status === 401) {
      window.dispatchEvent(new Event("8image:unauthorized"));
    }
    throw new Error(detail || "Could not download this image from Kie.ai.");
  }
  return await res.blob();
}

/** Load an image blob into an HTMLImageElement for canvas rendering. */
export function loadImageFromBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not open the image for editing."));
    };
    img.src = url;
  });
}

/** Map an API saved-edit recipe to the frontend editor's edit shape. */
export function editorEditFromSaved(edit) {
  return {
    rotation: Number(edit?.rotation || 0),
    crop: {
      x: Number(edit?.crop?.x ?? 0),
      y: Number(edit?.crop?.y ?? 0),
      w: Number(edit?.crop?.w ?? 1),
      h: Number(edit?.crop?.h ?? 1),
    },
    presetId: edit?.preset_id || "custom",
    outW: Number(edit?.out_w || 1),
    outH: Number(edit?.out_h || 1),
    customW: String(edit?.out_w || ""),
    customH: String(edit?.out_h || ""),
    label: edit?.label || "Edited",
  };
}

export function canvasToBlob(canvas, type = "image/png", quality = undefined) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not build the image."))),
      type,
      quality
    );
  });
}
