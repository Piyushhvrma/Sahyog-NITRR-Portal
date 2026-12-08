// End-to-end tests for POST /api/ai/chat with a local fake RAG service and a stubbed Groq API.
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const http = require("node:http");
const https = require("node:https");
const { PassThrough } = require("node:stream");
const { after, before, beforeEach, test } = require("node:test");

const express = require("express");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET = "ai-route-test-secret";
process.env.GROQ_API_KEY = "test-groq-key";
process.env.RAG_ENABLED = "true";
process.env.RAG_SERVICE_SECRET = "test-rag-secret";
process.env.RAG_TIMEOUT_MS = "2000";

const aiRoutes = require("./aiRoutes");
const { aiLimiter } = require("../middleware/rateLimiters");

const LOCATION_HINT =
  "(Do not suggest where to find or get college papers, notes or other resources: no websites, portals, Moodle/Canvas, drives or groups, libraries, offices, departments, professors or seniors, unless a provided college passage explicitly states it.)";

const DS_RESULTS = [
  { page: 1, text: "Hashing: value stores at next free slot." },
  { page: 8, text: "Graph Traversal: BFS and DFS." },
  { page: 11, text: "Trees / Binary Tree." },
].map(({ page, text }, index) => ({
  chunk_id: `ds-${index}`,
  text,
  document_id: "ds-u4",
  document_name: "DS U4.pdf",
  page_number: page,
  source_url: null,
  score: 0.5 - index * 0.1,
  metadata: { subject: "Data Structures" },
}));

let ragServer;
let appServer;
let ragRequests;
let ragHealthChecks = 0;
let ragReply;
// /analytics/* calls are recorded separately so the /search assertions below stay exact.
let analyticsRequests;
let analyticsReply;
let groqRequests;
let groqReply;
// Optional per-call override: (callIndex) => ({ status, body }). Default: groqReply, finish "stop".
let groqResponder;
const originalHttpsRequest = https.request;

function stubGroq() {
  https.request = (options, onResponse) => {
    assert.equal(options.hostname, "api.groq.com");
    const request = new EventEmitter();
    let body = "";
    request.setTimeout = () => request;
    request.destroy = (error) => request.emit("error", error);
    request.write = (chunk) => {
      body += chunk;
    };
    request.end = () => {
      groqRequests.push(JSON.parse(body));
      // A real stream, like http.IncomingMessage (supports setEncoding).
      const { status = 200, body: payload } = groqResponder
        ? groqResponder(groqRequests.length - 1)
        : { body: { choices: [{ message: { content: groqReply }, finish_reason: "stop" }] } };
      const response = new PassThrough();
      response.statusCode = status;
      onResponse(response);
      response.end(JSON.stringify(payload));
    };
    return request;
  };
}

async function chat(message, history = []) {
  const token = jwt.sign({ user: { id: "student-1" } }, process.env.JWT_SECRET);
  const response = await fetch(`http://127.0.0.1:${appServer.address().port}/api/ai/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-auth-token": token },
    body: JSON.stringify({ message, history }),
  });
  return { status: response.status, body: await response.json() };
}

before(async () => {
  ragServer = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      ragHealthChecks += 1;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok" }));
      return;
    }
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      if (req.url.startsWith("/analytics/")) {
        analyticsRequests.push({ url: req.url, secret: req.headers["x-rag-secret"], body: JSON.parse(body) });
        const { status, payload, delayMs = 0 } = analyticsReply(req.url, JSON.parse(body));
        setTimeout(() => {
          if (res.destroyed) {
            return;
          }
          res.writeHead(status, { "Content-Type": "application/json" });
          res.end(JSON.stringify(payload));
        }, delayMs);
        return;
      }
      ragRequests.push({ secret: req.headers["x-rag-secret"], body: JSON.parse(body) });
      const { status, payload } = ragReply();
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(payload));
    });
  });
  await new Promise((resolve) => ragServer.listen(0, "127.0.0.1", resolve));
  process.env.RAG_SERVICE_URL = `http://127.0.0.1:${ragServer.address().port}`;

  const app = express();
  app.use(express.json());
  app.use("/api/ai", aiRoutes);
  appServer = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => appServer.once("listening", resolve));
  stubGroq();
});

after(async () => {
  https.request = originalHttpsRequest;
  await new Promise((resolve) => appServer.close(resolve));
  await new Promise((resolve) => ragServer.close(resolve));
});

beforeEach(() => {
  // The suite sends more chat requests than the real per-IP AI limit (30 per 10 minutes);
  // reset the local test client's counter so each test starts fresh. The limiter is unchanged.
  for (const key of ["127.0.0.1", "::ffff:127.0.0.1", "::1"]) {
    aiLimiter.resetKey(key);
  }
  ragRequests = [];
  analyticsRequests = [];
  analyticsReply = () => ({ status: 404, payload: { detail: "Not Found" } });
  groqRequests = [];
  groqResponder = null;
  ragReply = () => ({
    status: 200,
    payload: { query: "q", rewritten_query: "q", count: DS_RESULTS.length, results: DS_RESULTS },
  });
  groqReply = "Important topics from your notes: hashing [1], graph traversal [2] and binary trees [1, 3].";
});

test("Hinglish Data Structures query is grounded in RAG passages with only cited sources", async () => {
  const { status, body } = await chat("Data Structures ke important topics batao");

  assert.equal(status, 200);
  assert.equal(ragRequests.length, 1);
  assert.equal(ragRequests[0].secret, "test-rag-secret");
  assert.equal(ragRequests[0].body.query, "Data Structures ke important topics batao");

  const [groq] = groqRequests;
  assert.equal(groq.temperature, 0.2);
  const systemPrompt = groq.messages[0].content;
  assert.match(systemPrompt, /\[2\] Source: DS U4\.pdf, page 8\nGraph Traversal: BFS and DFS\./);
  assert.match(systemPrompt, /Build the main answer only from the passages/);
  assert.match(groq.messages[1].content, /^Data Structures ke important topics batao/);
  assert.equal(groq.max_tokens, 1600);
  assert.equal(ragRequests[0].body.top_k, 10);

  assert.match(body.reply, /binary trees \[1\]\[3\]/);
  assert.match(body.reply, /\*\*Sources\*\*/);
  assert.ok(body.reply.includes("- [1] DS U4\\.pdf, p. 1"));
  assert.ok(body.reply.includes("- [2] DS U4\\.pdf, p. 8"));
  assert.ok(body.reply.includes("- [3] DS U4\\.pdf, p. 11"));
  assert.doesNotMatch(body.reply, /not verified/);
});

// Same shape as production DS U4.pdf: nine one-line topic headings, returned in page order.
const DS_U4_FULL = [
  [1, "Trees Binary Tree"],
  [2, "Expression Tree"],
  [3, "Array Representation of Binary Tree"],
  [4, "Linked List Representation of Binary Tree Tree Traversal"],
  [5, "Binary Search Tree"],
  [6, "Graphs Sequential Representation"],
  [8, "Graph Traversal"],
  [9, "Hashing"],
  [11, "Value stores at next free slot."],
].map(([page, text], index) => ({
  chunk_id: `ds-full-${index}`,
  text,
  document_id: "ds-u4",
  document_name: "DS U4.pdf",
  page_number: page,
  source_url: null,
  score: 0.1,
  metadata: { subject: "Data Structures", study_year: 1 },
}));

test("structured notes answer keeps every DS U4 passage aligned with its page", async () => {
  ragReply = () => ({
    status: 200,
    payload: { query: "q", rewritten_query: "q", count: DS_U4_FULL.length, results: DS_U4_FULL },
  });
  groqReply = [
    "### Data Structures — Notes mein covered topics",
    "**1. Trees**",
    "- Binary Tree [1], Expression Tree [2]",
    "- Representation: array [3] aur linked list [4]; Tree Traversal [4]",
    "- Binary Search Tree [5]",
    "**2. Graphs**",
    "- Sequential Representation [6], Graph Traversal [7]",
    "**3. Hashing**",
    "- Hashing [8]; notes mein likha hai value next free slot mein store hoti hai [9]",
    "### General explanation (not verified from college notes)",
    "- BST: left subtree mein chhoti values hoti hain.",
    "### Quick Revision",
    "- Trees [1-5], Graphs [6, 7], Hashing [8][9]",
    "### Sources",
    "- DS U4.pdf, p. 12",
  ].join("\n");

  const { body } = await chat("Data Structures ke important topics batao");

  const systemPrompt = groqRequests[0].messages[0].content;
  DS_U4_FULL.forEach((result, index) => {
    assert.ok(
      systemPrompt.includes(`[${index + 1}] Source: DS U4.pdf, page ${result.page_number}\n${result.text}`),
      result.text
    );
  });
  assert.match(body.reply, /### General explanation \(not verified from college notes\)\n\n- BST: left subtree/);
  assert.match(body.reply, /Trees \[1\]\[2\]\[3\]\[4\]\[5\], Graphs \[6\]\[7\]/);
  assert.ok(!body.reply.includes("p. 12"), "model-written source list must be dropped");

  const sources = body.reply.split("**Sources**\n\n")[1].split("\n");
  assert.deepEqual(sources, [
    "- [1] DS U4\\.pdf, p. 1",
    "- [2] DS U4\\.pdf, p. 2",
    "- [3] DS U4\\.pdf, p. 3",
    "- [4] DS U4\\.pdf, p. 4",
    "- [5] DS U4\\.pdf, p. 5",
    "- [6] DS U4\\.pdf, p. 6",
    "- [7] DS U4\\.pdf, p. 8",
    "- [8] DS U4\\.pdf, p. 9",
    "- [9] DS U4\\.pdf, p. 11",
  ]);
});

test("grounded prompt forbids unsupported generic topics and asks for insufficiency notes", async () => {
  await chat("Data Structures ke important topics batao");
  const systemPrompt = groqRequests[0].messages[0].content;

  assert.match(systemPrompt, /If a common topic of the subject is missing from the passages, do not list it\./);
  assert.match(systemPrompt, /the available notes do not establish the rest/);
  assert.match(systemPrompt, /Never put \[n\] markers in that section/);
  assert.match(systemPrompt, /a Hinglish question gets a natural Hinglish answer/);
  assert.match(systemPrompt, /LANGUAGE: The student's question is in Hinglish/);
  assert.equal(
    groqRequests[0].messages[1].content,
    `Data Structures ke important topics batao\n\n${LOCATION_HINT}\n(Hinglish mein jawab do, Roman script mein.)`
  );
});

test("English college questions get English language rules and no Hinglish hint", async () => {
  await chat("Data Structures important topics");

  const systemPrompt = groqRequests[0].messages[0].content;
  assert.match(systemPrompt, /LANGUAGE: The student's question is in English\. Write the whole answer/);
  assert.match(systemPrompt, /### <Subject> — Topics covered in the notes/);
  assert.doesNotMatch(systemPrompt, /LANGUAGE: The student's question is in Hinglish/);
  assert.doesNotMatch(systemPrompt, /Notes mein|ke andar/);
  assert.equal(groqRequests[0].messages[1].content, `Data Structures important topics\n\n${LOCATION_HINT}`);
});

test("Hinglish college questions keep the Hinglish heading and language rule", async () => {
  await chat("Data Structures ke important topics batao");

  const systemPrompt = groqRequests[0].messages[0].content;
  assert.match(systemPrompt, /### <Subject> — Notes mein covered topics/);
  assert.doesNotMatch(systemPrompt, /Topics covered in the notes|LANGUAGE: The student's question is in English/);
});

test("fallback answers are told not to invent where college resources are located", async () => {
  for (const [label, reply] of [
    ["unavailable", () => ({ status: 503, payload: { detail: "down" } })],
    ["empty", () => ({ status: 200, payload: { query: "q", rewritten_query: "q", count: 0, results: [] } })],
  ]) {
    groqRequests = [];
    ragReply = reply;
    groqReply = "General study advice.";
    const { status, body } = await chat("Rock Mechanics end sem PYQ");

    const systemPrompt = groqRequests[0].messages[0].content;
    assert.equal(status, 200, label);
    assert.match(systemPrompt, /Never say or suggest where a college document, past paper, notes, syllabus or other resource can be found/, label);
    assert.match(systemPrompt, /Moodle, Canvas or Google Classroom/, label);
    assert.doesNotMatch(systemPrompt, /You may suggest checking the official NIT Raipur website/, label);
    assert.match(body.reply, /^_.*not verified from NIT Raipur sources/, label);
    assert.doesNotMatch(body.reply, /\*\*Sources\*\*/, label);
    assert.equal(
      groqRequests[0].messages[1].content,
      `Rock Mechanics end sem PYQ\n\n${LOCATION_HINT}`,
      label
    );
  }
});

test("college questions with passages also get the location hint; general chat does not", async () => {
  groqReply = "The approved college documents do not cover this.";
  const { body } = await chat("Where can I find quantum chromodynamics end sem papers?");
  assert.equal(ragRequests.length, 1);
  assert.equal(
    groqRequests[0].messages[1].content,
    `Where can I find quantum chromodynamics end sem papers?\n\n${LOCATION_HINT}`
  );
  assert.match(groqRequests[0].messages[0].content, /only if a passage explicitly states that location/);
  assert.match(body.reply, /^_The approved Sahyog college documents did not directly cover this/);

  groqRequests = [];
  await chat("Where can I learn Python online?");
  assert.equal(groqRequests[0].messages[1].content, "Where can I learn Python online?");
});

test("general chat is not restricted by the college location rules", async () => {
  groqReply = "Try the official Python tutorial.";
  const { body } = await chat("Where can I learn Python online?");

  assert.equal(ragRequests.length, 0);
  assert.doesNotMatch(groqRequests[0].messages[0].content, /Never say or suggest where a college document/);
  assert.equal(body.reply, "Try the official Python tutorial.");
});

test("uncited passages are not listed as sources", async () => {
  groqReply = "Graph traversal is covered [2].";
  const { body } = await chat("Data Structures");

  assert.ok(body.reply.includes("- [2] DS U4\\.pdf, p. 8"));
  assert.ok(!body.reply.includes("p. 1"));
  assert.ok(!body.reply.includes("p. 11"));
});

test("general questions skip RAG and keep the normal Groq chat", async () => {
  for (const message of ["Hello, how are you?", "Tell me a joke"]) {
    groqReply = "Hi there!";
    const { status, body } = await chat(message);

    assert.equal(status, 200, message);
    assert.equal(body.reply, "Hi there!", message);
  }
  assert.equal(ragRequests.length, 0);
  assert.equal(groqRequests[0].temperature, 0.7);
  assert.equal(groqRequests[0].max_tokens, 800);
  assert.equal(groqRequests[1].messages[1].content, "Tell me a joke");
  assert.doesNotMatch(groqRequests[0].messages[0].content, /college-document passages/);
});

test("college query with zero RAG results is labelled as unverified", async () => {
  ragReply = () => ({
    status: 200,
    payload: { query: "q", rewritten_query: "q", count: 0, results: [] },
  });
  groqReply = "I could not find hostel fee details.";
  const { body } = await chat("What is the NIT Raipur hostel fee for 2027?");

  assert.equal(ragRequests.length, 1);
  assert.match(groqRequests[0].messages[0].content, /did not verify it/);
  assert.match(body.reply, /^_I could not find this in the approved Sahyog college documents/);
  assert.doesNotMatch(body.reply, /\*\*Sources\*\*/);
});

test("RAG failure still answers but says the knowledge base was unreachable", async () => {
  ragReply = () => ({ status: 503, payload: { detail: "down" } });
  groqReply = "General answer.";
  const { status, body } = await chat("Maths II ke first year PYQ batao");

  assert.equal(status, 200);
  assert.match(groqRequests[0].messages[0].content, /did not verify it/);
  assert.match(body.reply, /^_The Sahyog college knowledge base could not be reached/);
  assert.doesNotMatch(body.reply, /\*\*Sources\*\*/);
});

test("follow-up questions send college history to RAG", async () => {
  await chat("what about trees?", ["Data Structures ke important topics batao"]);

  assert.equal(ragRequests.length, 1);
  assert.deepEqual(ragRequests[0].body.history, ["Data Structures ke important topics batao"]);
});

test("warm-up route requires login and returns 204", async () => {
  const base = `http://127.0.0.1:${appServer.address().port}/api/ai/warmup`;
  const anonymous = await fetch(base, { method: "POST" });
  assert.equal(anonymous.status, 401);

  const token = jwt.sign({ user: { id: "student-1" } }, process.env.JWT_SECRET);
  const authed = await fetch(base, { method: "POST", headers: { "x-auth-token": token } });
  assert.equal(authed.status, 204);
  for (let waited = 0; !ragHealthChecks && waited < 3000; waited += 20) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(ragHealthChecks, 1);
  assert.equal(ragRequests.length, 0);
});

test("general answers are cleaned into readable Markdown with code and tables intact", async () => {
  groqReply = [
    "### Stack vs Queue",
    "A stack is **LIFO** and a queue is **FIFO**.",
    "| Structure | Order |",
    "| Stack | LIFO |",
    "| Queue | FIFO |",
    "Example:",
    "```python",
    "stack = []",
    "",
    "",
    "stack.append(1)",
    "```",
  ].join("\n");
  const { body } = await chat("Explain recursion with stack vs queue in python");

  assert.equal(ragRequests.length, 0);
  assert.equal(
    body.reply,
    [
      "### Stack vs Queue",
      "",
      "A stack is **LIFO** and a queue is **FIFO**.",
      "",
      "| Structure | Order |",
      "| --- | --- |",
      "| Stack | LIFO |",
      "| Queue | FIFO |",
      "",
      "Example:",
      "",
      "```python",
      "stack = []",
      "",
      "",
      "stack.append(1)",
      "```",
    ].join("\n")
  );
  assert.match(groqRequests[0].messages[0].content, /GitHub-flavoured Markdown/);
});

test("Hinglish hint also applies when no college passages are found", async () => {
  ragReply = () => ({
    status: 200,
    payload: { query: "q", rewritten_query: "q", count: 0, results: [] },
  });
  await chat("NIT Raipur hostel fee kitni hai?");

  assert.equal(
    groqRequests[0].messages[1].content,
    `NIT Raipur hostel fee kitni hai?\n\n${LOCATION_HINT}\n(Hinglish mein jawab do, Roman script mein.)`
  );
  assert.match(groqRequests[0].messages[0].content, /Never invent website addresses, email addresses/);
  assert.match(groqRequests[0].messages[0].content, /Roman script \(not Devanagari\)/);
});

test("Groq replies with multi-byte characters split across packets are decoded intact", async () => {
  const text = "Hashing ka matlab — हैश टेबल ✅";
  const bytes = Buffer.from(
    JSON.stringify({ choices: [{ message: { content: text } }] }),
    "utf8"
  );
  const splitAt = bytes.indexOf(Buffer.from("ह", "utf8")) + 1; // inside a 3-byte character
  const previous = https.request;
  https.request = (_options, onResponse) => {
    const request = new EventEmitter();
    request.setTimeout = () => request;
    request.destroy = (error) => request.emit("error", error);
    request.write = () => {};
    request.end = () => {
      const response = new PassThrough();
      response.statusCode = 200;
      onResponse(response);
      response.write(bytes.subarray(0, splitAt));
      response.end(bytes.subarray(splitAt));
    };
    return request;
  };
  try {
    const { body } = await chat("Tell me a joke");
    assert.equal(body.reply, text);
  } finally {
    https.request = previous;
  }
});

test("Hinglish follow-up sends only college history to RAG", async () => {
  await chat("aur Graph Traversal ke baare mein notes kya kehte hain?", [
    "How do I make pancakes?",
    "Data Structures ke important topics batao",
  ]);

  assert.equal(ragRequests.length, 1);
  assert.deepEqual(ragRequests[0].body.history, ["Data Structures ke important topics batao"]);
});

test("matched passages that the answer does not cite are labelled as unverified", async () => {
  groqReply = "The approved college documents do not cover quantum chromodynamics.";
  const { body } = await chat("Data Structures and quantum chromodynamics");

  assert.equal(ragRequests.length, 1);
  assert.match(body.reply, /^_The approved Sahyog college documents did not directly cover this/);
  assert.doesNotMatch(body.reply, /\*\*Sources\*\*/);
});

test("PYQ query cites the retrieved paper with its folder and page", async () => {
  ragReply = () => ({
    status: 200,
    payload: {
      query: "q",
      rewritten_query: "q",
      count: 1,
      results: [{
        chunk_id: "c1",
        text: "Q3 Explain the triaxial compression test of rock. [10]",
        document_id: "d1",
        document_name: "Rock Mechanics endsem.pdf",
        page_number: 1,
        source_url: null,
        score: 0.03,
        metadata: { source_path: "Older Materials/Mining/5th Sem/Question Papers/End Sem/Rock Mechanics endsem.pdf" },
      }],
    },
  });
  groqReply = "### Rock Mechanics PYQs\n\n- Explain the triaxial compression test of rock (10 marks) [1]";
  const { body } = await chat("Rock Mechanics PYQ");

  assert.match(ragRequests[0].body.query, /Rock Mechanics PYQ/);
  assert.ok(body.reply.includes(
    "- [1] Rock Mechanics endsem\\.pdf, p. 1 (Mining / 5th Sem / Question Papers / End Sem)"
  ));
  assert.doesNotMatch(body.reply, /not verified/);
});

// ---- Groq completeness: reasoning effort, finish_reason, empty and malformed replies ----

const groqChoice = (content, finishReason) => ({
  body: { choices: [{ message: { content }, finish_reason: finishReason }] },
});
const FAILED_REPLY = { success: false, reply: "I could not generate a response right now. Please try again." };

test("a complete answer (finish_reason stop) is returned once with low reasoning effort", async () => {
  groqResponder = () => groqChoice("Graph traversal is covered [2].", "stop");
  const { status, body } = await chat("Data Structures important topics");

  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body).sort(), ["reply", "success"]);
  assert.equal(body.success, true);
  assert.equal(groqRequests.length, 1);
  assert.equal(groqRequests[0].reasoning_effort, "low");
  assert.equal(groqRequests[0].model, "openai/gpt-oss-120b");
  assert.equal(groqRequests[0].max_tokens, 1600);
  assert.ok(body.reply.startsWith("Graph traversal is covered [2]."));
  assert.ok(body.reply.endsWith("- [2] DS U4\\.pdf, p. 8"));
});

test("a cut-off answer (finish_reason length) is retried once with a larger budget", async () => {
  groqResponder = (call) => call === 0
    ? groqChoice("Graph traversal is cov", "length")
    : groqChoice("Graph traversal is covered [2].", "stop");
  const { status, body } = await chat("Data Structures important topics");

  assert.equal(status, 200);
  assert.equal(groqRequests.length, 2);
  assert.equal(groqRequests[1].max_tokens, 3200);
  assert.equal(groqRequests[1].reasoning_effort, "low");
  assert.deepEqual(groqRequests[1].messages, groqRequests[0].messages, "the retry asks the same question");
  assert.doesNotMatch(body.reply, /is cov\b/, "the cut-off text is never returned");
  assert.ok(body.reply.includes("- [2] DS U4\\.pdf, p. 8"));
});

test("an answer that is still cut off after the retry becomes a controlled error", async () => {
  groqResponder = () => groqChoice("Here is a partial ans", "length");
  const { status, body } = await chat("What is the capital of France?");

  assert.equal(status, 502);
  assert.deepEqual(body, FAILED_REPLY);
  assert.equal(groqRequests.length, 2);
  assert.deepEqual(groqRequests.map((request) => request.max_tokens), [800, 1600]);
});

test("empty, missing and malformed Groq replies are retried once, then fail cleanly", async () => {
  for (const [label, payload] of [
    ["empty content", groqChoice("", "stop")],
    ["whitespace content", groqChoice("  \n ", "stop")],
    ["empty with length", groqChoice("", "length")],
    ["no choices", { body: { choices: [] } }],
    ["no message", { body: { choices: [{ finish_reason: "stop" }] } }],
    ["non-string content", groqChoice({ text: "x" }, "stop")],
    ["unknown finish reason", groqChoice("Partial", "content_filter")],
    ["empty object", { body: {} }],
  ]) {
    groqRequests = [];
    groqResponder = () => payload;
    const { status, body } = await chat("What is the capital of France?");

    assert.equal(status, 502, label);
    assert.deepEqual(body, FAILED_REPLY, label);
    assert.equal(groqRequests.length, 2, label);
  }
});

test("a malformed first reply followed by a complete one succeeds", async () => {
  groqResponder = (call) => call === 0 ? { body: { choices: [] } } : groqChoice("Paris.", "stop");
  const { status, body } = await chat("What is the capital of France?");

  assert.equal(status, 200);
  assert.deepEqual(body, { success: true, reply: "Paris." });
});

test("a rate limit on the retry still returns the existing busy message", async () => {
  groqResponder = (call) => call === 0
    ? groqChoice("Partial", "length")
    : { status: 429, body: { error: { code: "rate_limit_exceeded" } } };
  const { status, body } = await chat("What is the capital of France?");

  assert.equal(status, 503);
  assert.deepEqual(body, {
    success: false,
    reply: "The AI assistant is currently busy. Please try again shortly.",
  });
});

test("complete answers keep grounding, language, notices and routing in every chat mode", async () => {
  const cases = [
    {
      label: "English college answer with citations",
      message: "What do the uploaded Data Structures documents say about binary trees?",
      reply: "### Data Structures — Topics covered in the notes\n\n- Binary Tree [3]",
      check: (body, groq) => {
        assert.match(groq.messages[0].content, /LANGUAGE: The student's question is in English/);
        assert.ok(body.reply.endsWith("**Sources**\n\n- [3] DS U4\\.pdf, p. 11"));
        assert.doesNotMatch(body.reply, /not verified/);
      },
    },
    {
      label: "Hinglish college answer with citations",
      message: "Data Structures ke important topics batao",
      reply: "### Data Structures — Notes mein covered topics\n\n- Hashing [1] aur Graph Traversal [2]",
      check: (body, groq) => {
        assert.match(groq.messages[0].content, /LANGUAGE: The student's question is in Hinglish/);
        assert.match(groq.messages[1].content, /\(Hinglish mein jawab do, Roman script mein\.\)$/);
        assert.ok(body.reply.includes("- [1] DS U4\\.pdf, p. 1\n- [2] DS U4\\.pdf, p. 8"));
      },
    },
    {
      label: "mixed college + general answer",
      message: "Which Data Structures PYQs asked about hashing, and how is hashing used in real software?",
      reply: "### Hashing — PYQ questions\n\n- Value stores at next free slot [1]\n\n### General explanation (not verified from college notes)\n\n- Hash tables power caches and databases.",
      check: (body) => {
        assert.match(body.reply, /### General explanation \(not verified from college notes\)\n\n- Hash tables power caches/);
        assert.ok(body.reply.endsWith("**Sources**\n\n- [1] DS U4\\.pdf, p. 1"));
        const generalSection = body.reply.split("### General explanation")[1].split("**Sources**")[0];
        assert.doesNotMatch(generalSection, /\[\d\]/, "no citation markers in the general section");
      },
    },
    {
      label: "no-match fallback",
      message: "Quantum chromodynamics end sem PYQ",
      rag: () => ({ status: 200, payload: { query: "q", rewritten_query: "q", count: 0, results: [] } }),
      reply: "General QCD study tips.",
      check: (body) => {
        assert.match(body.reply, /^_I could not find this in the approved Sahyog college documents/);
        assert.doesNotMatch(body.reply, /\*\*Sources\*\*/);
      },
    },
    {
      label: "RAG-unreachable fallback",
      message: "Rock Mechanics end sem PYQ",
      rag: () => ({ status: 503, payload: { detail: "down" } }),
      reply: "General Rock Mechanics study tips.",
      check: (body) => {
        assert.match(body.reply, /^_The Sahyog college knowledge base could not be reached/);
        assert.doesNotMatch(body.reply, /\*\*Sources\*\*/);
      },
    },
    {
      label: "general chat",
      message: "What is the capital of France?",
      reply: "Paris.",
      check: (body, groq) => {
        assert.equal(body.reply, "Paris.");
        assert.equal(groq.messages[1].content, "What is the capital of France?");
        assert.equal(groq.max_tokens, 800);
      },
      noRag: true,
    },
  ];

  for (const { label, message, reply, rag: ragResponse, check, noRag } of cases) {
    ragRequests = [];
    groqRequests = [];
    if (ragResponse) {
      ragReply = ragResponse;
    } else {
      ragReply = () => ({
        status: 200,
        payload: { query: "q", rewritten_query: "q", count: DS_RESULTS.length, results: DS_RESULTS },
      });
    }
    groqResponder = () => groqChoice(reply, "stop");
    const { status, body } = await chat(message);

    assert.equal(status, 200, label);
    assert.deepEqual(Object.keys(body).sort(), ["reply", "success"], label);
    assert.equal(body.success, true, label);
    assert.equal(groqRequests.length, 1, label);
    assert.equal(groqRequests[0].reasoning_effort, "low", label);
    assert.equal(ragRequests.length, noRag ? 0 : ragResponse?.().status === 503 ? 2 : 1, label);
    check(body, groqRequests[0]);
  }
});

// ---- PYQ analytics -------------------------------------------------------------------------------------
const ANALYTICS_COVERAGE = {
  approved_documents_indexed: 361, documents_without_extractable_questions: 9, papers_in_scope: 934,
  papers_in_scope_with_known_session: 543, questions_in_scope_with_unknown_session: 1458,
};
const REPEATS_FIXTURE = {
  resolution: { requested: null, subjects: [], absent: false },
  summary: { papers_compared: 543, papers_in_scope: 934, sessions_compared: 28, exact_repeats: 2,
    changed_value_repeats: 0, possible_near_repeats: 66,
    conclusion: "Exact repetition is limited: 2 question(s) re-appeared in a later examination (543 papers with a known session compared); 66 possible near-repeat pair(s) need manual checking." },
  exact: [{ subject: "Power System Analysis", text: "Discuss Decoupled Newton method for load flow studies.",
    appeared_in: [{ session: "Autumn 2021", exam_type: null }, { session: "Autumn 2023", exam_type: null }],
    citations: [{ file_name: "EE End sem 2021 pyqs.pdf", folder: "3RD YEAR/5TH SEMESTER/ELECTRICAL ENGINEERING/PYQS", page: 5, session: "Autumn 2021", exam_type: "end" }] }],
  changed_values: [], possible_near: [], recurring_topics: [],
  teacher_attribution: { available: false, statement: "These documents can show question repetition across examinations, but they cannot establish whether a particular teacher repeats questions." },
  coverage: ANALYTICS_COVERAGE,
};

test("PYQ analytics questions are answered from the analytics index without Groq or /search", async () => {
  analyticsReply = () => ({ status: 200, payload: REPEATS_FIXTURE });
  const { status, body } = await chat("Do NIT Raipur teachers repeat PYQs?");

  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body).sort(), ["reply", "success"]);
  assert.equal(analyticsRequests.length, 1);
  assert.equal(analyticsRequests[0].url, "/analytics/repeats");
  assert.equal(analyticsRequests[0].secret, "test-rag-secret");
  assert.deepEqual(analyticsRequests[0].body, { kind: "all" });
  assert.equal(groqRequests.length, 0, "Groq never writes analytics counts");
  assert.equal(ragRequests.length, 0);
  assert.match(body.reply, /\*\*Exact repeated questions:\*\* 2/);
  assert.match(body.reply, /543 of 934 in scope/);
  assert.match(body.reply, /EE End sem 2021 pyqs\.pdf, p\. 5/);
  assert.match(body.reply, /cannot establish whether a particular teacher repeats questions/);
});

test("constrained subject PYQ requests send branch and semester as real filters", async () => {
  analyticsReply = () => ({ status: 200, payload: {
    resolution: { subjects: ["Distributed Systems"], absent: true }, total_papers: 0, papers: [],
    no_match_reason: "No approved paper for Distributed Systems exists in the corpus (361 approved documents searched).",
    related_questions: [], coverage: { ...ANALYTICS_COVERAGE, papers_in_scope: 0 } } });
  const { body } = await chat("Sem 7 IT distributed systums pyqs?", ["NIT Raipur data structure pyqs", "any other subject pyqs?"]);

  assert.deepEqual(analyticsRequests[0].body, { subject_query: "distributed systums", branch: "IT", semester: 7, limit: 8 });
  assert.equal(ragRequests.length, 0);
  assert.match(body.reply, /No matching approved paper was found/);
  assert.doesNotMatch(body.reply, /Data Structures/);
});

test("analytics follow-ups carry subject and year from the earlier question", async () => {
  analyticsReply = () => ({ status: 200, payload: REPEATS_FIXTURE });
  await chat("What about 2022?", ["Most repeated questions in Data Structures?", "Show exact repeats."]);

  assert.deepEqual(analyticsRequests[0].body, { subject_query: "Data Structures", year: 2022, kind: "all" });
});

test("a failed corpus analysis returns an explicit retry message, never a generic answer", async () => {
  // Default fake: the analytics endpoint answers 404 (e.g. not deployed yet).
  const { status, body } = await chat("Which DS topics should I prepare first?");

  assert.equal(status, 200, "the AI Buddy page shows `reply` only for 2xx responses");
  assert.equal(body.success, false);
  assert.equal(analyticsRequests.length, 1);
  assert.equal(ragRequests.length, 0, "no fallback document search is passed off as the analysis");
  assert.equal(groqRequests.length, 0, "no generic Groq advice");
  assert.match(body.reply, /^### PYQ analysis is temporarily unavailable/);
  assert.match(body.reply, /not giving a guessed answer/);
});

test("malformed analytics data is never rendered", async () => {
  analyticsReply = () => ({ status: 200, payload: { query: "q", count: 0, results: [] } });
  const { body } = await chat("Any other subjects' PYQs?");

  assert.equal(body.success, false);
  assert.match(body.reply, /PYQ analysis is temporarily unavailable/);
  assert.equal(groqRequests.length, 0);
});

test("first analytics request after a restart: warming up is explained with a retry time", async () => {
  analyticsReply = () => ({ status: 503, payload: { detail: { status: "warming_up", retry_after: 25,
    message: "The PYQ analytics index is being prepared; retry shortly." } } });
  const { status, body } = await chat("Do NIT Raipur teachers repeat PYQs?");

  assert.equal(status, 200);
  assert.equal(body.success, false);
  assert.equal(analyticsRequests.length, 1, "a structured warming-up answer is not retried in a loop");
  assert.equal(groqRequests.length, 0);
  assert.equal(ragRequests.length, 0);
  assert.match(body.reply, /^### PYQ analysis is getting ready/);
  assert.match(body.reply, /send the same question again in about 25 seconds/);
});

test("then the same question succeeds once the index is ready", async () => {
  let call = 0;
  analyticsReply = () => (call++ === 0
    ? { status: 503, payload: { detail: { status: "warming_up", retry_after: 20 } } }
    : { status: 200, payload: REPEATS_FIXTURE });
  const first = await chat("Do NIT Raipur teachers repeat PYQs?");
  const second = await chat("Do NIT Raipur teachers repeat PYQs?");

  assert.match(first.body.reply, /getting ready/);
  assert.equal(second.body.success, true);
  assert.match(second.body.reply, /\*\*Exact repeated questions:\*\* 2/);
});

test("a transient proxy error during wake-up is retried once and then answered", async () => {
  let call = 0;
  analyticsReply = () => (call++ === 0
    ? { status: 502, payload: "Bad Gateway" }
    : { status: 200, payload: REPEATS_FIXTURE });
  const { body } = await chat("Do NIT Raipur teachers repeat PYQs?");

  assert.equal(analyticsRequests.length, 2);
  assert.equal(body.success, true);
  assert.match(body.reply, /PYQ repetition analysis/);
});

test("an analytics timeout is reported as unavailable, not as a generic answer", async () => {
  analyticsReply = () => ({ status: 200, payload: REPEATS_FIXTURE, delayMs: 3500 });   // RAG_TIMEOUT_MS=2000
  const started = Date.now();
  const { body } = await chat("Do NIT Raipur teachers repeat PYQs?");

  assert.ok(Date.now() - started < 3400, "the portal gives up at its timeout");
  assert.equal(body.success, false);
  assert.match(body.reply, /PYQ analysis is temporarily unavailable/);
  assert.equal(groqRequests.length, 0);
});

test("no matching subject is a normal answer, not an analytics failure", async () => {
  analyticsReply = () => ({ status: 200, payload: {
    resolution: { subjects: ["Distributed Systems"], absent: true }, total_papers: 0, papers: [],
    no_match_reason: "No approved paper for Distributed Systems exists in the corpus (361 approved documents searched).",
    related_questions: [], coverage: { ...ANALYTICS_COVERAGE, papers_in_scope: 0 } } });
  const { body } = await chat("Sem 7 IT Distributed Systems PYQs?");

  assert.equal(body.success, true);
  assert.match(body.reply, /No matching approved paper was found/);
  assert.doesNotMatch(body.reply, /temporarily unavailable|getting ready/);
});

test("general chat is answered immediately while an analytics request is still waiting", async () => {
  analyticsReply = () => ({ status: 200, payload: REPEATS_FIXTURE, delayMs: 1500 });
  groqReply = "Paris.";
  const slow = chat("Do NIT Raipur teachers repeat PYQs?");
  const started = Date.now();
  const general = await chat("What is the capital of France?");

  assert.ok(Date.now() - started < 1000, "general chat does not wait for analytics");
  assert.equal(general.body.reply, "Paris.");
  await slow;
});

test("OCR-cleaned text is displayed with a label while citations stay the original source", async () => {
  analyticsReply = () => ({ status: 200, payload: { ...REPEATS_FIXTURE, exact: [{
    ...REPEATS_FIXTURE.exact[0],
    text: "Apply BFS to traverse the graph considering V1 as the starting point. Vi is Va Mera) : Ms , pie ~S",
    display_text: "Apply BFS to traverse the graph considering V1 as the starting point. [unreadable text omitted]",
    ocr_quality: "partial",
  }] } });
  const { body } = await chat("Do NIT Raipur teachers repeat PYQs?");

  assert.match(body.reply, /starting point\. \\\[unreadable text omitted\\\] _\(partly unreadable scan\)_/);
  assert.doesNotMatch(body.reply, /Va Mera/);
  assert.match(body.reply, /EE End sem 2021 pyqs\.pdf, p\. 5/, "the citation is unchanged");
});

test("general chat never calls the analytics endpoints", async () => {
  groqReply = "Paris.";
  for (const message of ["What is the capital of France?", "Compare Python and Java"]) {
    await chat(message);
  }
  assert.equal(analyticsRequests.length, 0);
  assert.equal(ragRequests.length, 0);
});

test("analytics is skipped when RAG is disabled", async () => {
  process.env.RAG_ENABLED = "false";
  try {
    groqReply = "General study advice.";
    await chat("Do NIT Raipur teachers repeat PYQs?");
    assert.equal(analyticsRequests.length, 0);
  } finally {
    process.env.RAG_ENABLED = "true";
  }
});
