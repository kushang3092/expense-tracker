"use client";

import { useEffect, useRef } from "react";
import type { FormEvent } from "react";

import { ChatMessages } from "@/components/chat/ChatMessages";
import type { ChatMessage } from "@/lib/chatStream";

type ChatDrawerProps = {
  open: boolean;
  messages: ChatMessage[];
  input: string;
  isStreaming: boolean;
  error: string;
  onClose: () => void;
  onInputChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onNewChat: () => void;
  onRetry: () => void;
  onPromptSelect: (prompt: string) => void;
};

export function ChatDrawer({
  open,
  messages,
  input,
  isStreaming,
  error,
  onClose,
  onInputChange,
  onSubmit,
  onNewChat,
  onRetry,
  onPromptSelect,
}: ChatDrawerProps) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, isStreaming]);

  return (
    <>
      <div
        className={`fixed inset-0 z-40 bg-slate-950/20 transition-opacity ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={`fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-[-24px_0_80px_rgba(15,23,42,0.18)] transition-transform duration-300 ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
        aria-hidden={!open}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <p className="text-xs uppercase tracking-[0.22em] text-teal-700">Assistant</p>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">Ask about your money</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onNewChat}
              className="rounded-full border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-slate-300"
            >
              New chat
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-slate-300"
            >
              Close
            </button>
          </div>
        </div>

        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <ChatMessages messages={messages} isStreaming={isStreaming} onPromptSelect={onPromptSelect} />
        </div>

        {error ? (
          <div className="mx-5 mb-3 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <p>{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-2 text-sm font-medium text-rose-800 underline"
            >
              Retry
            </button>
          </div>
        ) : null}

        <form onSubmit={onSubmit} className="border-t border-slate-100 p-4">
          <div className="flex gap-2">
            <input
              value={input}
              onChange={(event) => onInputChange(event.target.value)}
              placeholder={isStreaming ? "Waiting for an answer..." : "Ask about expenses, income, or budgets"}
              className="input"
              disabled={isStreaming}
            />
            <button type="submit" className="button-dark shrink-0 px-4" disabled={isStreaming || !input.trim()}>
              {isStreaming ? "..." : "Send"}
            </button>
          </div>
        </form>
      </aside>
    </>
  );
}
