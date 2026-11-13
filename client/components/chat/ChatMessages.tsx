import type { ChatMessage } from "@/lib/chatStream";

type ChatMessagesProps = {
  messages: ChatMessage[];
  isStreaming: boolean;
  onPromptSelect?: (prompt: string) => void;
};

const starterPrompts = [
  "What did I spend on Food this month?",
  "How much income did I record last month?",
  "Am I over budget anywhere?",
];

export function ChatMessages({ messages, isStreaming, onPromptSelect }: ChatMessagesProps) {
  if (messages.length === 0) {
    return (
      <div className="grid gap-3 px-1 py-2">
        <p className="text-sm text-slate-500">Ask about your expenses, income, or budgets.</p>
        <div className="grid gap-2">
          {starterPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onPromptSelect?.(prompt)}
              className="rounded-2xl bg-slate-50 px-3 py-2 text-left text-sm text-slate-600 transition hover:bg-slate-100"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {messages.map((message, index) => {
        const isLast = index === messages.length - 1;
        const showCursor = isStreaming && isLast && message.role === "assistant";

        return (
          <div
            key={`${message.role}-${index}`}
            className={`max-w-[90%] rounded-2xl px-3 py-2 text-sm leading-6 ${
              message.role === "user"
                ? "justify-self-end bg-slate-900 text-white"
                : "justify-self-start bg-slate-50 text-slate-800"
            }`}
          >
            {message.content || (showCursor ? "" : "...")}
            {showCursor ? <span className="ml-0.5 inline-block animate-pulse">▍</span> : null}
          </div>
        );
      })}
    </div>
  );
}
