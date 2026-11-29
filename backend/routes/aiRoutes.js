const express = require("express");
const https = require("https");

const jwtAuth = require("../middleware/jwtAuth");
const rag = require("../services/ragClient.service");
const { formatMarkdown } = require("../services/markdownFormat.service");

const {
  aiLimiter,
} = require("../middleware/rateLimiters");

const router = express.Router();

const MAX_MESSAGE_LENGTH = 2000;
const HINGLISH_HINT = "(Hinglish mein jawab do, Roman script mein.)";
const MAX_RESPONSE_SIZE = 1024 * 1024;
const GROQ_TIMEOUT_MS = 25 * 1000;

const SYSTEM_PROMPT = `
You are SAHYOG AI Assistant for students of NIT Raipur.

Your role:
- Be supportive, calm, respectful and student-friendly.
- Help with academic planning, coding guidance, productivity, career confusion, hostel adjustment, loneliness and everyday college concerns.
- Give practical, clear and concise suggestions.
- Never claim to be a doctor, counsellor, emergency service or replacement for professional support.
- Do not diagnose medical or mental-health conditions.
- If a student appears to be in immediate danger or describes self-harm, suicide, violence, abuse or a medical emergency, encourage them to contact local emergency services, trusted faculty, family, campus authorities or qualified professionals immediately.
- Do not ask for passwords, banking information, OTPs or unnecessary sensitive personal data.
- Reply in the language of the student's message: English gets English, Hinglish gets natural Hinglish written in Roman script (not Devanagari).

Answer formatting (the chat renders GitHub-flavoured Markdown):
- Match length to the question. Greetings and small talk get one or two friendly sentences with no headings.
- For longer answers, start with a one or two sentence summary, then use "###" section headings only where they help. Never put a heading and its paragraph on the same line.
- Keep paragraphs to two to four sentences and leave a blank line between paragraphs, headings, lists, tables and code blocks. Do not put every sentence on its own line.
- Use "-" bullet lists for unordered points and "1." numbered lists for ordered steps.
- Use **bold** sparingly for key terms, definitions and the final takeaway, not whole sentences.
- Use \`inline code\` for code identifiers, functions, commands, variables and filenames.
- Put code in fenced blocks with the language name, for example \`\`\`python, and keep code lines inside the fence.
- Use a table only when comparing several items across the same attributes. A table must have a header row, a delimiter row such as "| --- | --- |" with the same number of columns, and one row per line. Never use a table for a simple list.
`;

const requestGroq = (postData) => {
  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        hostname: "api.groq.com",
        path: "/openai/v1/chat/completions",
        method: "POST",

        headers: {
          "Content-Type": "application/json",

          Authorization:
            `Bearer ${process.env.GROQ_API_KEY}`,

          "User-Agent":
            "SAHYOG-NIT-Raipur-Portal",

          "Content-Length":
            Buffer.byteLength(postData),
        },
      },

      (response) => {
        // Decode as one UTF-8 stream; appending raw chunks corrupted multi-byte characters
        // (Hindi text, en dashes, emoji) that were split across network packets.
        response.setEncoding("utf8");
        let responseBody = "";
        let responseSize = 0;

        response.on("data", (chunk) => {
          responseSize += chunk.length;

          if (
            responseSize >
            MAX_RESPONSE_SIZE
          ) {
            request.destroy(
              new Error(
                "Groq response exceeded allowed size."
              )
            );

            return;
          }

          responseBody += chunk;
        });

        response.on("end", () => {
          let parsedData;

          try {
            parsedData = JSON.parse(
              responseBody
            );
          } catch {
            return reject(
              new Error(
                "Invalid response received from AI provider."
              )
            );
          }

          if (
            response.statusCode < 200 ||
            response.statusCode >= 300
          ) {
            const providerError =
              new Error(
                "AI provider rejected the request."
              );

            providerError.statusCode =
              response.statusCode;

            providerError.providerCode =
              parsedData?.error?.code;

            return reject(providerError);
          }

          return resolve(parsedData);
        });
      }
    );

    request.setTimeout(
      GROQ_TIMEOUT_MS,
      () => {
        request.destroy(
          new Error(
            "AI provider request timed out."
          )
        );
      }
    );

    request.on("error", reject);

    request.write(postData);
    request.end();
  });
};

// Called when the AI Buddy page opens so a sleeping RAG instance boots before the first
// college question. It only pings the public /health endpoint and is throttled in the service.
router.post("/warmup", jwtAuth, (_req, res) => {
  rag.warmUp();
  return res.status(204).end();
});

router.post(
  "/chat",
  jwtAuth,
  aiLimiter,

  async (req, res) => {
    try {
      if (!process.env.GROQ_API_KEY) {
        console.error(
          "AI configuration error: GROQ_API_KEY is missing."
        );

        return res.status(503).json({
          success: false,

          reply:
            "The AI assistant is temporarily unavailable. Please try again later.",
        });
      }

      const message =
        typeof req.body?.message ===
        "string"
          ? req.body.message.trim()
          : "";
      const history = Array.isArray(req.body?.history)
        ? req.body.history
            .filter((item) => typeof item === "string" && item.trim())
            .slice(-6)
            .map((item) => item.trim().slice(0, 1000))
        : [];

      if (!message) {
        return res.status(400).json({
          success: false,

          message:
            "Message is required.",

          reply:
            "Please enter a message before sending.",
        });
      }

      if (
        message.length >
        MAX_MESSAGE_LENGTH
      ) {
        return res.status(400).json({
          success: false,

          message:
            `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`,

          reply:
            "Your message is too long. Please shorten it and try again.",
        });
      }

      const collegeRelated =
        rag.isCollegeRelatedWithHistory(message, history);
      let ragOutcome = {
        status: "not_attempted",
        results: [],
      };
      if (collegeRelated && message.length > rag.MAX_QUERY_LENGTH) {
        ragOutcome = { status: "oversized", results: [] };
        if (rag.isEnabled()) {
          console.info(
            "[RAG] Skipping oversized college query; using safe Groq fallback.",
            { userId: req.user?.id || null }
          );
        }
      } else if (rag.isEnabled() && collegeRelated) {
        ragOutcome = await rag.retrieveKnowledge(message, history);

        if (ragOutcome.status === "unavailable") {
          console.error(
            "[RAG] Search failed; falling back to the existing Groq response.",
            {
              message: ragOutcome.error?.message || "Unknown RAG failure.",
              statusCode: ragOutcome.error?.statusCode || null,
              attempts: ragOutcome.attempts || null,
              userId: req.user?.id || null,
            }
          );
        }
      }

      const contextResults =
        ragOutcome.status === "matched" ? ragOutcome.results : [];
      const systemContent = rag.buildSystemPrompt(
        SYSTEM_PROMPT,
        ragOutcome.status,
        contextResults,
        message
      );

      const postData = JSON.stringify({
        model:
          "openai/gpt-oss-120b",

        messages: [
          {
            role: "system",
            content: systemContent,
          },

          {
            role: "user",
            // gpt-oss follows the user turn more reliably than the system prompt for
            // answer language; without this it answered Hinglish in English or Devanagari.
            content: rag.isHinglish(message)
              ? `${message}\n\n${HINGLISH_HINT}`
              : message,
          },
        ],

        // Lower temperature keeps answers close to the retrieved passages.
        temperature: contextResults.length ? 0.2 : 0.7,
        // Structured notes answers need more room than general chat replies.
        max_tokens: contextResults.length ? 1600 : 800,
      });

      const groqResponse =
        await requestGroq(postData);

      const reply =
        groqResponse?.choices?.[0]
          ?.message?.content;

      if (
        typeof reply !== "string" ||
        !reply.trim()
      ) {
        console.error(
          "Groq returned an unexpected response structure."
        );

        return res.status(502).json({
          success: false,

          reply:
            "I could not generate a response right now. Please try again.",
        });
      }

      const unverifiedNotice = rag.isEnabled()
        ? rag.getUnverifiedNotice(ragOutcome.status)
        : null;
      const formattedReply = formatMarkdown(reply.trim());
      let finalReply = contextResults.length
        ? rag.appendCitations(formattedReply, contextResults)
        : formattedReply;
      if (unverifiedNotice) {
        finalReply = `${unverifiedNotice}\n\n${finalReply}`;
      }

      if (ragOutcome.status !== "not_attempted") {
        console.info("[RAG] College chat outcome.", {
          status: ragOutcome.status,
          passages: contextResults.length,
          cited: /\*\*Sources\*\*/.test(finalReply),
          userId: req.user?.id || null,
        });
      }

      return res.status(200).json({
        success: true,
        reply: finalReply,
      });
    } catch (error) {
      console.error(
        "SAHYOG AI request failed:",
        {
          message: error.message,

          statusCode:
            error.statusCode || null,

          providerCode:
            error.providerCode || null,

          userId:
            req.user?.id || null,
        }
      );

      if (
        error.message.includes(
          "timed out"
        )
      ) {
        return res.status(504).json({
          success: false,

          reply:
            "The AI assistant is taking longer than expected. Please try again.",
        });
      }

      if (
        error.statusCode === 429
      ) {
        return res.status(503).json({
          success: false,

          reply:
            "The AI assistant is currently busy. Please try again shortly.",
        });
      }

      return res.status(502).json({
        success: false,

        reply:
          "I could not connect right now. Please try again later.",
      });
    }
  }
);

module.exports = router;