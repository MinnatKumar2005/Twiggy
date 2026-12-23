"use client";
import { useState, useEffect } from "react";
import { api } from "@/lib/api";
interface Conversation {
  id: string;
  title: string;
}
interface SavedMessage {
  role: string;
  content: string;
}
export function useConversation() {
  const [history, setHistory] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState("");
  const [messages, setMessages] = useState<{ role: string; text: string }[]>(
    [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    api<Conversation[]>("conversations")
      .then(setHistory)
      .catch((e) => setError(e.message));
  }, []);
  async function selectConversation(id: string) {
    setActiveId(id);
    setMessages([]);
    if (!id) return;
    setBusy(true);
    try {
      const data = await api<{ messages: SavedMessage[] }>(
        `conversations/${id}`,
      );
      setMessages(
        data.messages.map((m) => ({
          role: m.role.toLowerCase(),
          text: m.content,
        })),
      );
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function send(text: string) {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      let id = activeId;
      if (!id) {
        const conversation = await api<Conversation>("conversations", "POST", {
          title: text.slice(0, 100),
        });
        id = conversation.id;
        setActiveId(id);
        setHistory((old) => [conversation, ...old]);
      }
      await api(`conversations/${id}/messages`, "POST", { content: text });
      setMessages((old) => [...old, { role: "user", text }]);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return {
    history,
    activeId,
    messages,
    send,
    selectConversation,
    busy,
    error,
    newConversation: () => {
      setActiveId("");
      setMessages([]);
    },
  };
}
