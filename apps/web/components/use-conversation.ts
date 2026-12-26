"use client";
import { useState, useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { useCart } from "./store";
import type { AgentEvent } from "@twiggy/server/agent-contracts";
interface Conversation {
  id: string;
  title: string;
}
interface Trace {
  id: string;
  name: string;
  label: string;
  status: "running" | "succeeded" | "failed";
  durationMs?: number;
  arguments?: Record<string, unknown>;
  result?: Record<string, unknown>;
}
type Preview = Extract<AgentEvent, { type: "preview" }>["preview"];
type Restrictions = Extract<
  AgentEvent,
  { type: "restrictions" }
>["restrictions"];
export function useConversation() {
  const { refresh } = useCart();
  const [history, setHistory] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState("");
  const [messages, setMessages] = useState<
    { id: string; role: string; text: string }[]
  >([]);
  const [traces, setTraces] = useState<Trace[]>([]);
  const [restrictions, setRestrictions] = useState<Restrictions>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  const inFlight = useRef(false);
  useEffect(() => {
    void api<Conversation[]>("conversations")
      .then(setHistory)
      .catch((e) => setError(e.message));
    return () => controller.current?.abort();
  }, []);
  async function selectConversation(id: string) {
    if (inFlight.current) return;
    setActiveId(id);
    setMessages([]);
    setTraces([]);
    setPreview(null);
    setRestrictions({});
    setError("");
    if (!id) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const data = await api<{
        messages: { id: string; role: string; content: string }[];
        toolLogs: {
          id: string;
          toolName: string;
          status: string;
          durationMs: number;
          metadata: {
            callId?: string;
            arguments?: Record<string, unknown>;
            result?: Record<string, unknown>;
          } | null;
        }[];
        agentState: { restrictions?: Restrictions; preview?: Preview | null };
      }>(`conversations/${id}`);
      setMessages(
        data.messages
          .filter((m) => m.role !== "TOOL")
          .map((m) => ({
            id: m.id,
            role: m.role.toLowerCase(),
            text: m.content,
          })),
      );
      setTraces(
        data.toolLogs.map((log) => ({
          id: log.metadata?.callId ?? log.id,
          name: log.toolName,
          label: log.toolName.replaceAll("_", " "),
          status: log.status === "SUCCEEDED" ? "succeeded" : "failed",
          durationMs: log.durationMs,
          arguments: log.metadata?.arguments,
          result: log.metadata?.result,
        })),
      );
      setRestrictions(data.agentState?.restrictions ?? {});
      setPreview(data.agentState?.preview ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load conversation.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function send(
    text: string,
    approval?: { previewId: string; additionalConfirmed?: boolean },
  ) {
    if (!text.trim() || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setStatus("Connecting to Genie");
    const abort = new AbortController();
    controller.current = abort;
    const assistantId = crypto.randomUUID();
    setMessages((old) => [
      ...old,
      { id: crypto.randomUUID(), role: "user", text },
    ]);
    setPreview(null);
    let complete = false;
    function event(event: AgentEvent) {
      switch (event.type) {
        case "conversation":
          setActiveId(event.id);
          setHistory((old) => [
            { id: event.id, title: event.title },
            ...old.filter((c) => c.id !== event.id),
          ]);
          break;
        case "status":
          setStatus(event.message);
          break;
        case "restrictions":
          setRestrictions(event.restrictions);
          break;
        case "text":
          setMessages((old) =>
            old.some((m) => m.id === assistantId)
              ? old.map((m) =>
                  m.id === assistantId
                    ? { ...m, text: m.text + event.delta }
                    : m,
                )
              : [
                  ...old,
                  { id: assistantId, role: "assistant", text: event.delta },
                ],
          );
          break;
        case "tool_start":
          setStatus(event.label);
          setTraces((old) => [
            ...old,
            {
              id: event.id,
              name: event.name,
              label: event.label,
              status: "running",
              arguments: event.arguments,
            },
          ]);
          break;
        case "tool_end":
          setTraces((old) =>
            old.map((t) =>
              t.id === event.id
                ? {
                    ...t,
                    status: event.success ? "succeeded" : "failed",
                    durationMs: event.durationMs,
                    result: event.result,
                  }
                : t,
            ),
          );
          if (
            event.success &&
            ["add_to_cart", "place_order", "cancel_order"].includes(event.name)
          )
            void refresh();
          break;
        case "preview":
          setPreview(event.preview);
          break;
        case "done":
          complete = true;
          break;
        case "error":
          complete = true;
          setError(event.message);
          break;
      }
    }
    try {
      const response = await fetch("/api/genie", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: activeId || undefined,
          message: text,
          approval,
        }),
        signal: abort.signal,
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : (data.error?.message ?? "Genie is unavailable."),
        );
      }
      const reader = response.body?.getReader();
      if (!reader) throw new Error("Streaming is unavailable.");
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let end: number;
        while ((end = buffer.indexOf("\n\n")) >= 0) {
          const frame = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          if (frame.startsWith("data: "))
            event(JSON.parse(frame.slice(6)) as AgentEvent);
        }
      }
      if (!complete)
        throw new Error(
          "The connection ended early. Refresh the cart before retrying.",
        );
    } catch (e) {
      setError(
        abort.signal.aborted
          ? "Stopped. Completed cart changes remain saved."
          : e instanceof Error
            ? e.message
            : "Could not contact Genie.",
      );
    } finally {
      setTraces((old) =>
        old.map((t) =>
          t.status === "running" ? { ...t, status: "failed" } : t,
        ),
      );
      inFlight.current = false;
      controller.current = null;
      setBusy(false);
      setStatus("");
      void refresh();
    }
  }
  return {
    history,
    activeId,
    messages,
    traces,
    restrictions,
    preview,
    status,
    busy,
    error,
    send,
    selectConversation,
    stop: () => controller.current?.abort(),
    confirmOrder: (additionalConfirmed = false) => {
      if (!preview) return;
      if (Date.parse(preview.expiresAt) <= Date.now()) {
        setError(
          "This preview expired. Ask Genie for a fresh checkout preview.",
        );
        setPreview(null);
        return;
      }
      return send("I confirm the order shown in this checkout preview.", {
        previewId: preview.id,
        additionalConfirmed,
      });
    },
    newConversation: () => {
      if (!inFlight.current) {
        setActiveId("");
        setMessages([]);
        setTraces([]);
        setPreview(null);
        setRestrictions({});
        setError("");
      }
    },
  };
}
