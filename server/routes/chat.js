const express = require("express")

const { protect } = require("../middleware/auth")
const { runChatStream, sendEvent } = require("../utils/groqChat")

const router = express.Router()

router.use(protect)

router.post("/stream", async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream")
  res.setHeader("Cache-Control", "no-cache, no-transform")
  res.setHeader("Connection", "keep-alive")
  res.setHeader("X-Accel-Buffering", "no")
  res.flushHeaders?.()

  const abortController = new AbortController()
  res.on("close", () => {
    if (!res.writableEnded) {
      abortController.abort()
    }
  })

  try {
    await runChatStream({
      res,
      userId: req.user.id,
      messages: req.body?.messages,
      abortSignal: abortController.signal,
    })
  } catch (error) {
    console.log("error in chat stream", error);
    
    if (!abortController.signal.aborted) {
      sendEvent(res, {
        type: "error",
        message: error instanceof Error ? error.message : "Unable to complete chat.",
      })
    }
  } finally {
    res.end()
  }
})

module.exports = router
