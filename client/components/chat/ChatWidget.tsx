"use client";

import { useSession } from "next-auth/react";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import type { FormEvent } from "react";

import { ChatDrawer } from "@/components/chat/ChatDrawer";
import { streamChat, type ChatMessage } from "@/lib/chatStream";

export function ChatWidget() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const token = session?.accessToken;
  const abortRef = useRef<AbortController | null>(null);

  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState("");

  if (!token || pathname === "/") {
    return null;
  }

  function resetChat() {
    abortRef.current?.abort();
    abortRef.current = null;
    setMessages([]);
    setInput("");
    setError("");
    setIsStreaming(false);
  }

  async function sendMessages(nextMessages: ChatMessage[]) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsStreaming(true);
    setError("");
    setMessages([...nextMessages, { role: "assistant", content: "" }]);

    try {
      await streamChat({
        token: token as string,
        messages: nextMessages,
        signal: controller.signal,
        onToken(tokenChunk) {
          setMessages((current) => {
            const updated = [...current];
            const last = updated[updated.length - 1];
            if (last?.role === "assistant") {
              updated[updated.length - 1] = {
                ...last,
                content: last.content + tokenChunk,
              };
            }
            return updated;
          });
        },
      });
    } catch (streamError) {
      if (controller.signal.aborted) {
        return;
      }

      setError(streamError instanceof Error ? streamError.message : "Unable to complete chat.");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setIsStreaming(false);
      }
    }
  }

  async function sendPrompt(content: string) {
    if (!content || isStreaming) {
      return;
    }

    const nextMessages = [...messages.filter((message) => message.content.trim()), { role: "user" as const, content }];
    setInput("");
    await sendMessages(nextMessages);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await sendPrompt(input.trim());
  }

  async function handleRetry() {
    const lastUserIndex = [...messages].map((message) => message.role).lastIndexOf("user");
    if (lastUserIndex < 0) {
      return;
    }

    const nextMessages = messages.slice(0, lastUserIndex + 1).filter((message) => message.role === "user" || message.content.trim());
    await sendMessages(nextMessages);
  }

  function handleClose() {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
    setOpen(false);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-5 right-5 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-slate-900 text-white shadow-[0_18px_40px_rgba(15,23,42,0.28)] transition hover:bg-slate-800"
        aria-label="Open finance chat"
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      </button>
      <ChatDrawer
        open={open}
        messages={messages}
        input={input}
        isStreaming={isStreaming}
        error={error}
        onClose={handleClose}
        onInputChange={setInput}
        onSubmit={handleSubmit}
        onNewChat={resetChat}
        onRetry={handleRetry}
        onPromptSelect={sendPrompt}
      />
    </>
  );
}
