const { executeTool, toolDefinitions } = require("./chatTools")

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
const GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-20b"
const MAX_TOOL_ROUNDS = 3
const MAX_MESSAGES = 20
const MAX_MESSAGE_LENGTH = 2000

const SYSTEM_PROMPT = `You are a personal finance assistant for Xpense Tracker.
Answer only from tool results for the signed-in user.
Use Indian rupees (INR) for money.
If a tool returns found: false or empty items, say the information is not available. Never invent amounts, categories, or dates.
Do not talk about other users. Refuse questions unrelated to this user's expenses, income, budgets, or savings.
Keep answers concise. Mention the month or category when the tools include them.
When calling tools, use month as YYYY-MM (for example 2026-11). For "this month" use the current calendar month.`

function sendEvent(res, payload) {
  if (!res.writableEnded) {
    res.write(`data: ${JSON.stringify(payload)}\n\n`)
  }
}

function messageText(message) {
  if (!message) {
    return ""
  }

  if (typeof message.content === "string" && message.content.trim()) {
    return message.content
  }

  if (Array.isArray(message.content)) {
    return message.content
      .map((part) => (typeof part === "string" ? part : part?.text || ""))
      .join("")
      .trim()
  }

  return ""
}

function sanitizeMessages(rawMessages) {
  if (!Array.isArray(rawMessages)) {
    return []
  }

  return rawMessages
    .filter((message) => message && (message.role === "user" || message.role === "assistant"))
    .slice(-MAX_MESSAGES)
    .map((message) => ({
      role: message.role,
      content: String(message.content || "").slice(0, MAX_MESSAGE_LENGTH),
    }))
    .filter((message) => message.content.trim())
}

function fallbackFromToolResult(result) {
  if (!result || result.found === false || result.count === 0) {
    return "That information is not available in your records."
  }

  if (typeof result.total === "number") {
    return `I found ${result.count} matching record(s) totaling ₹${result.total}.`
  }

  return "I found matching records in your account."
}

async function groqRequest({ apiKey, messages, stream = false, includeTools = true }) {
  const body = {
    model: GROQ_MODEL,
    messages,
    temperature: 0.2,
    stream,
  }

  if (includeTools) {
    body.tools = toolDefinitions
    body.tool_choice = "auto"
  }

  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  })

  if (!response.ok) {
    const errorBody = await response.text().catch(() => "")
    let message = `Groq request failed with status ${response.status}`

    try {
      const parsed = JSON.parse(errorBody)
      message = parsed.error?.message || parsed.message || message
    } catch (error) {
      if (errorBody) {
        message = errorBody
      }
    }

    throw new Error(message)
  }

  return response
}

async function streamGroqContent(response, res, abortSignal) {
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let receivedText = ""

  while (true) {
    if (abortSignal?.aborted) {
      await reader.cancel().catch(() => undefined)
      return receivedText
    }

    const { done, value } = await reader.read()
    if (done) {
      break
    }

    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split("\n")
    buffer = lines.pop() || ""

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith("data:")) {
        continue
      }

      const data = trimmed.slice(5).trim()
      if (data === "[DONE]") {
        return receivedText
      }

      try {
        const parsed = JSON.parse(data)
        const token = parsed.choices?.[0]?.delta?.content
        if (token) {
          receivedText += token
          sendEvent(res, { type: "token", content: token })
        }
      } catch (error) {
        // Ignore malformed SSE chunks from the provider.
      }
    }
  }

  return receivedText
}

function buildAssistantToolMessage(choice, toolCalls) {
  const message = {
    role: "assistant",
    tool_calls: toolCalls,
  }

  const content = messageText(choice)
  if (content) {
    message.content = content
  }

  if (choice.reasoning) {
    message.reasoning = choice.reasoning
  }

  return message
}

async function runChatStream({ res, userId, messages, abortSignal }) {
  const apiKey = process.env.GROQ_API_KEY
  if (!apiKey) {
    sendEvent(res, {
      type: "error",
      message: "Chat is not configured. Add GROQ_API_KEY on the server.",
    })
    return
  }

  const conversation = [
    { role: "system", content: SYSTEM_PROMPT },
    ...sanitizeMessages(messages),
  ]

  if (conversation.length < 2) {
    sendEvent(res, { type: "error", message: "Please enter a question about your finances." })
    return
  }

  let lastToolResult = null

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    if (abortSignal?.aborted) {
      return
    }

    const response = await groqRequest({
      apiKey,
      messages: conversation,
      stream: false,
      includeTools: true,
    })
    const completion = await response.json()
    const choice = completion.choices?.[0]?.message

    if (!choice) {
      sendEvent(res, { type: "error", message: "The assistant returned an empty response." })
      return
    }

    const toolCalls = choice.tool_calls
    if (!toolCalls?.length) {
      const text = messageText(choice) || fallbackFromToolResult(lastToolResult)
      sendEvent(res, { type: "token", content: text })
      sendEvent(res, { type: "done" })
      return
    }

    conversation.push(buildAssistantToolMessage(choice, toolCalls))

    for (const toolCall of toolCalls) {
      let args = {}
      try {
        args = toolCall.function?.arguments ? JSON.parse(toolCall.function.arguments) : {}
      } catch (error) {
        args = {}
      }

      lastToolResult = await executeTool(toolCall.function?.name, userId, args)
      conversation.push({
        role: "tool",
        tool_call_id: toolCall.id,
        name: toolCall.function?.name,
        content: JSON.stringify(lastToolResult),
      })
    }
  }

  if (abortSignal?.aborted) {
    return
  }

  try {
    const streamed = await groqRequest({
      apiKey,
      messages: conversation,
      stream: true,
      includeTools: false,
    })
    const streamedText = await streamGroqContent(streamed, res, abortSignal)

    if (!streamedText && !abortSignal?.aborted) {
      sendEvent(res, { type: "token", content: fallbackFromToolResult(lastToolResult) })
    }
  } catch (error) {
    sendEvent(res, { type: "token", content: fallbackFromToolResult(lastToolResult) })
  }

  if (!abortSignal?.aborted) {
    sendEvent(res, { type: "done" })
  }
}

module.exports = {
  runChatStream,
  sendEvent,
}
