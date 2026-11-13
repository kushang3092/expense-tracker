export type ChatRole = "user" | "assistant";

export type ChatMessage = {
  role: ChatRole;
  content: string;
};

type StreamChatArgs = {
  token: string;
  messages: ChatMessage[];
  signal?: AbortSignal;
  onToken: (token: string) => void;
};

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

export async function streamChat({ token, messages, signal, onToken }: StreamChatArgs) {
  const response = await fetch(`${apiUrl}/api/chat/stream`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ messages }),
    signal,
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({ message: "Unable to start chat." }));
    throw new Error(payload.message || "Unable to start chat.");
  }

  if (!response.body) {
    throw new Error("Chat stream is not available.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let streamError = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split("\n\n");
    buffer = events.pop() || "";

    for (const event of events) {
      const line = event
        .split("\n")
        .find((entry) => entry.startsWith("data:"));

      if (!line) {
        continue;
      }

      const payload = JSON.parse(line.slice(5).trim()) as {
        type: "token" | "done" | "error";
        content?: string;
        message?: string;
      };

      if (payload.type === "token" && payload.content) {
        onToken(payload.content);
      }

      if (payload.type === "error") {
        streamError = payload.message || "Unable to complete chat.";
      }
    }
  }

  if (streamError) {
    throw new Error(streamError);
  }
}
