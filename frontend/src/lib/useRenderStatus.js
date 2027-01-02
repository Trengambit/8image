import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { recordRenderSeconds } from "@/components/RenderProgress";

// A phone can leave a network request hanging when the tab goes into the
// background. Bound every read, including the response body. Never POST here.
export async function readPhotoData(url, controller) {
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  try {
    return await api(url, { signal: controller.signal });
  } finally {
    window.clearTimeout(timeout);
  }
}

export function useRenderStatus(items, onResult, refreshUser) {
  const [delayed, setDelayed] = useState(false);
  const callbacks = useRef(null);
  callbacks.current = { onResult, refreshUser };
  const observedRefunds = useRef(new Set());
  useEffect(() => {
    // A refund can first appear in the initial list, including after leaving
    // this page while the last credit was still reserved.
    let changed = false;
    for (const item of items) {
      if (!item.refunded || observedRefunds.current.has(item.id)) continue;
      observedRefunds.current.add(item.id);
      changed = true;
    }
    if (changed) Promise.resolve(callbacks.current.refreshUser?.()).catch(() => {});
  }, [items]);

  const processing = items.filter((item) => item.status === "processing").map((item) => item.id).join(",");

  useEffect(() => {
    setDelayed(false);
    if (!processing) return;
    const controllers = new Map();
    const ids = processing.split(",");
    let timer;

    async function check(id) {
      // Give each photo its own timeout so a stalled request can't block the next one.
      if (controllers.has(id)) return;
      const controller = new AbortController();
      controllers.set(id, controller);
      try {
        const { generation } = await readPhotoData(`/api/generations/${id}`, controller);
        if (controllers.get(id) !== controller || generation?.id !== id) return;
        setDelayed(false);
        if (generation.status === "processing") return;
        callbacks.current.onResult(generation);
        if (generation.status === "success") recordRenderSeconds(generation.duration_seconds);
        if (!generation.refunded) Promise.resolve(callbacks.current.refreshUser?.()).catch(() => {});
      } catch {
        if (controllers.get(id) === controller) setDelayed(true);
      } finally {
        if (controllers.get(id) === controller) controllers.delete(id);
      }
    }

    function stop() {
      window.clearInterval(timer);
      controllers.forEach((controller) => controller.abort());
      controllers.clear();
    }
    function resume() {
      stop();
      if (document.hidden) return;
      if (!navigator.onLine) {
        setDelayed(true);
        return;
      }
      const poll = () => ids.forEach(check);
      poll();
      timer = window.setInterval(poll, 3000);
    }
    resume();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    window.addEventListener("offline", resume);
    window.addEventListener("focus", resume);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", resume);
      window.removeEventListener("focus", resume);
    };
  }, [processing]);
  return !!processing && delayed;
}
