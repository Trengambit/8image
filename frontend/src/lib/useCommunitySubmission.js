import { useEffect, useRef, useState } from "react";
import { api, withRequestTimeout } from "@/lib/api";
import { communityMessage } from "@/lib/community";

// Save the version the person actually reviewed, including an untouched 8K
// result. A different edit from another tab must never be silently committed.
export async function saveCurrentPhoto(generation, edit, signal) {
  if (edit?.finalized) return edit;
  if (edit && !edit.revision) {
    throw new Error("Your draft hasn’t finished saving. Reopen this photo and try again.");
  }
  const data = await withRequestTimeout(signal, 30000, (requestSignal) =>
    api(`/api/generations/${generation.id}/finalize`, {
      method: "POST",
      body: { save_current: true, expected_edit_revision: edit?.revision ?? null },
      signal: requestSignal,
    })
  );
  if (!data?.edit?.finalized || !data.edit.revision) {
    throw new Error("We couldn’t confirm the saved photo. Check My photos before trying again.");
  }
  return data.edit;
}

// One request per account, above the router. No automatic replay of a public
// post, even when the network drops after the server has received the request.
export function useCommunitySubmission(userId, path) {
  const [state, setState] = useState(null);
  const active = useRef(null);
  const job = state?.owner === userId ? state : null;
  const busy = job?.phase === "working";

  useEffect(() => {
    setState(null);
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [userId]);

  useEffect(() => {
    // Following a route while reviewing consent cancels only the open form.
    setState((prev) => prev?.phase === "confirm" ? null : prev);
  }, [path]);

  useEffect(() => {
    if (job?.phase !== "complete") return;
    const timeout = setTimeout(() => setState(null), 8000);
    return () => clearTimeout(timeout);
  }, [job]);

  function open(details) {
    if (!active.current && userId) setState({ ...details, owner: userId, phase: "confirm" });
  }

  async function submit(fields) {
    if (job?.phase !== "confirm" || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    const { generation, update } = job;
    let attempt = { ...job, ...fields, phase: "working", startedAt: performance.now() };
    setState(attempt);
    const timeout = setTimeout(() => controller.abort(), 180000);
    try {
      const edit = await saveCurrentPhoto(generation, job.edit, signal);
      if (active.current !== controller) return;
      if (signal.aborted) throw new Error("Unconfirmed submission");
      if (edit !== job.edit) {
        attempt = { ...attempt, edit, saved: true };
        setState(attempt);
      }
      const data = await api("/api/showcase/submissions", {
        method: "POST",
        body: {
          generation_id: generation.id,
          display_name: fields.displayName,
          caption: fields.caption,
          consent: true,
          expected_edit_revision: edit.revision,
          ...(update ? { update: true, entry_id: generation.showcase.entry_id } : {}),
        },
        signal,
      });
      if (active.current !== controller) return;
      const entry = data?.entry;
      if (!entry?.id || (entry.generation_id && entry.generation_id !== generation.id) ||
          !["pending", "published"].includes(entry.status)) {
        throw new Error("Unconfirmed submission");
      }
      setState({ ...attempt, edit, phase: "complete", entry });
    } catch (error) {
      if (active.current !== controller) return;
      // A gateway can give up waiting even though the server commits the post.
      const uncertain = !error?.status || signal.aborted || [408, 502, 503, 504, 520, 522, 524].includes(error.status);
      const needsRefresh = uncertain || ["edit_changed", "already_submitted", "edit_not_finalized",
        "not_found", "temp_expired"].includes(error?.code);
      setState({
        ...attempt,
        phase: "error",
        needsRefresh,
        message: uncertain
          ? "We couldn’t confirm your post. Check My photos before trying again."
          : communityMessage(error.message, "Couldn’t share this photo. Please try again."),
      });
    } finally {
      clearTimeout(timeout);
      if (active.current === controller) active.current = null;
    }
  }

  function dismiss() {
    if (!active.current) setState(null);
  }

  return { job, open, busy, submit, dismiss };
}
