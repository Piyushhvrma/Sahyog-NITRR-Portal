// PYQ analytics routing for AI Buddy: detects corpus-analysis questions (repeats, topic priorities,
// topic frequency, year-wise comparison, subject discovery and constrained paper search), carries the
// subject/branch/semester/year context across follow-ups, and calls the RAG service's read-only
// /analytics endpoints. The answers are rendered deterministically (pyqFormat.service), so Groq never
// produces analytics counts, sessions, examples or citations.
const http = require("http");
const https = require("https");

const rag = require("./ragClient.service");

const MAX_RESPONSE_SIZE = 2 * 1024 * 1024;

const INTENTS = [
  ["repeats", /\b(?:repeat(?:ed|s|ing)?|dohra\w*|dobara|baar[\s-]?baar|same\s+questions?|again\s+asked|exact\s+repeats?|near[\s-]?repeats?)\b/i],
  ["priorities", /\b(?:prepare\s+first|priorit\w*|which\s+topics?\s+should|what\s+(?:topics?\s+)?should\s+i\s+(?:prepare|study)\s+first|pehle\s+(?:kya|kaun\s?se)|kaun\s?se\s+topics?\s+pehle|focus\s+(?:on\s+)?first)\b/i],
  ["topics", /\b(?:most\s+(?:frequent|common|asked|important)\s+topics?|recurring\s+topics?|topic[\s-]?wise|frequent\s+topics?|topics?\s+(?:that\s+)?(?:appeared|came|come|asked)\s+(?:the\s+)?most|any\s+other\s+topics?|other\s+topics?|which\s+topics?\s+(?:appeared|came|are\s+(?:most\s+)?(?:common|frequent)))\b/i],
  ["compare", /\b(?:compare|comparison|year[\s-]?wise|session[\s-]?wise|across\s+(?:the\s+)?years|over\s+the\s+years|trends?)\b/i],
  ["coverage", /\b(?:maximum\s+(?:number\s+of\s+)?(?:pyqs?|papers?)|most\s+(?:pyqs?|papers?)|highest\s+(?:pyq\s+|paper\s+)?coverage|(?:pyq|paper)\s+coverage)\b/i],
  ["subjects", /\b(?:(?:which|what|all|any\s+other|other|available|list(?:\s+of)?)\s+(?:\w+\s+){0,2}subjects?|subjects?\s+(?:\w+\s+){0,3}(?:available|pyqs?|papers?)|kaun\s?se\s+subjects?|what\s+(?:pyqs?|papers?)\s+(?:are\s+|do\s+we\s+have\s+)?available|papers?\s+available)\b/i],
];
const PYQ_WORDS = /\b(?:pyqs?|pyps?|question\s+papers?|papers?|end[\s-]?sem|mid[\s-]?sem|mse|ese|exam\s+papers?|previous\s+year)\b/i;
const BRANCHES = [
  ["IT", /\bIT\b|\binformation\s+technology\b|\b(?:it\s+branch|branch\s+it|only\s+it|it\s+only)\b/],
  ["CSE", /\bCSE\b|\bcomputer\s+science\b/i],
  ["ECE", /\bECE\b|\belectronics\s+(?:and|&)\s+communication\b/i],
  ["EE", /\bEE\b|\belectrical\s+(?:engineering|branch)\b/i],
  ["ME", /\bME\b|\bmechanical\b/i],
  ["CE", /\bcivil\b/i],
  ["MINING", /\bmining\b/i],
  ["MME", /\bMME\b|\bmetallurg\w*\b/i],
  ["CHE", /\bchemical\s+(?:engineering|branch)\b/i],
  ["BT", /\bbio\s?tech\w*\b/i],
  ["BME", /\bBME\b|\bbio\s?medical\b/i],
];
const SEM_WORDS = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8 };
// Words that never name a subject; what remains after removing them is passed as `subject_query`.
const GENERIC = new Set(`pyq pyqs pyp pyps paper papers question questions exam exams end mid sem semester semesters
previous year years subject subjects nit nitrr raipur all any other another show list give me tell most repeated
repeat repeats repeating topics topic prepare first which what who do does did we have available the of in for and
to is are was were from on about only branch wise compare comparison trend trends teachers teacher sir madam
professors professor maximum number highest coverage exact near similar same again asked appeared came come
frequent frequently common recurring should i study focus priority priorities please pls batao bata dikhao kya hai
hain ke ki ka ko me mein se aur bhi kaun kaunse konse sawal sawaal saal pichle purane wale wala it its this that
these those them there their st nd rd th how many much can you find all? vs versus with between important imp
first second third fourth fifth sixth seventh eighth mse ese midsem endsem information technology computer
science electronics communication electrical mechanical civil mining metallurgy metallurgical chemical biotech
biomedical cse ece ee me mme che bt bme a an or but so just also not no yes my i be been has had will would could
there here than then if when where why how get got let lets now again please thanks thank`.split(/\s+/));

function detectBranch(text) {
  const hit = BRANCHES.find(([, rx]) => rx.test(text));
  return hit ? hit[0] : null;
}

function detectSemester(text) {
  const m = text.match(/\bsem(?:ester)?\s*[-:]?\s*([1-8])\b|\b([1-8])\s*(?:st|nd|rd|th)?\s*sem(?:ester)?\b/i) ||
    text.match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth)\s+sem(?:ester)?\b/i);
  if (!m) {
    return null;
  }
  const value = m[1] || m[2];
  return /^\d$/.test(value) ? Number(value) : SEM_WORDS[value.toLowerCase()];
}

function detectYear(text) {
  const years = [...text.matchAll(/\b(20\d{2})\b/g)].map((m) => Number(m[1]));
  return years.length === 1 ? years[0] : null;
}

function detectExamType(text) {
  if (/\b(?:mid[\s-]?sem\w*|mse|mid[\s-]?term)\b/i.test(text)) {
    return "mid";
  }
  if (/\b(?:end[\s-]?sem\w*|ese|final\s+exam)\b/i.test(text)) {
    return "end";
  }
  return null;
}

// The words left after removing generic/question words, branches, semesters and years: a possible subject.
function subjectText(text) {
  const cleaned = text
    .replace(/\b20\d{2}\b/g, " ")
    .replace(/\b[1-8](?:st|nd|rd|th)?\b/gi, " ")
    .replace(/[^A-Za-z&+\s]/g, " ");
  const words = cleaned.split(/\s+/).filter((w) => w && !GENERIC.has(w.toLowerCase()) && w.length > 1);
  return words.length ? words.join(" ") : null;
}

function analyse(text) {
  const intent = (INTENTS.find(([, rx]) => rx.test(text)) || [null])[0];
  return {
    intent,
    pyq: PYQ_WORDS.test(text),
    branch: detectBranch(text),
    semester: detectSemester(text),
    year: detectYear(text),
    examType: detectExamType(text),
    subjectQuery: subjectText(text),
  };
}

// Short refinements of the previous analytics question: "What about 2022?", "Only IT branch",
// "Any other topics?", "Which years?". Strong openers refine even when they name a new subject
// ("What about OS?"); weak ones ("show", "for", "in") only when they name no subject, so
// "Show Data Structure PYQs" stays a new question.
const STRONG_REFINEMENT = /^(?:(?:and|but|ok|okay|aur)\s+)?(?:what\s+about|how\s+about|only|just|sirf|any\s+other|which\s+years?|are\s+these|is\s+it|and)\b/i;
const WEAK_REFINEMENT = /^(?:show|for|in|from|with)\b/i;
const CAPS_ABBREVIATION = /\b[A-Z]{2,5}\b/;

/**
 * Returns {intent, filters, inherited} for a PYQ analytics question, or null for anything else
 * (general chat and ordinary college questions keep their existing routes).
 */
function detectAnalyticsRequest(message, history = []) {
  if (typeof message !== "string" || !message.trim()) {
    return null;
  }
  const current = analyse(message);
  const words = message.trim().split(/\s+/).length;
  const previous = (Array.isArray(history) ? history : [])
    .slice(-6)
    .reverse()
    .filter((item) => typeof item === "string" && item.trim())
    .map((item) => ({ text: item, ...analyse(item) }));
  const lastAnalytics = previous.find((p) => p.intent || (p.pyq && (p.branch || p.semester)));
  const lastSubject = previous.find((p) => p.subjectQuery && (p.pyq || p.intent) && rag.isCollegeRelated(p.text));

  let intent = current.intent;
  const constrained = current.pyq && (current.branch || current.semester);
  if (!intent && constrained) {
    intent = current.subjectQuery ? "papers" : "subjects";
  }
  const trimmed = message.trim();
  const isRefinement = words <= 8 && (STRONG_REFINEMENT.test(trimmed) || (!current.subjectQuery &&
    (WEAK_REFINEMENT.test(trimmed) || current.year || current.branch || current.examType)));
  const inherited = [];
  if (!intent && isRefinement && lastAnalytics) {
    intent = lastAnalytics.intent || (lastAnalytics.subjectQuery ? "papers" : "subjects");
    inherited.push("intent");
  }
  if (intent && /^\s*which\s+years?\b/i.test(trimmed) && (lastAnalytics || lastSubject)) {
    intent = "compare";
  }
  if (!intent) {
    return null;
  }
  // Only college PYQ questions reach analytics: "Compare Python and Java" or "What subjects should I take
  // for an MBA?" stay general chat.
  const listing = intent === "subjects" || intent === "coverage";
  const collegeSignal = current.pyq || current.branch || current.semester ||
    (!listing && rag.isCollegeRelated(message)) ||
    (!listing && current.subjectQuery && CAPS_ABBREVIATION.test(current.subjectQuery)) ||
    (!current.subjectQuery && Boolean(lastAnalytics || lastSubject));
  if (!collegeSignal) {
    return null;
  }
  // Corpus-wide questions ("Do NIT Raipur teachers repeat PYQs?", "Any other subjects?") never inherit a
  // subject; refinements and short repeat/topic questions continue the previous subject.
  const corpusWide = intent === "subjects" || intent === "coverage" || /\b(?:teachers?|professors?|faculty|nit\s+raipur)\b/i.test(message);
  const filters = {};
  let subjectQuery = current.subjectQuery;
  if (!subjectQuery && !corpusWide && lastSubject && words <= 10) {
    subjectQuery = lastSubject.subjectQuery;
    inherited.push("subject");
  }
  if (subjectQuery && intent !== "subjects" && intent !== "coverage") {
    filters.subject_query = subjectQuery.slice(0, 300);
  }
  const source = isRefinement && lastAnalytics ? lastAnalytics : {};
  for (const [key, value, fallback] of [
    ["branch", current.branch, source.branch],
    ["semester", current.semester, source.semester],
    ["year", current.year, source.year],
    ["exam_type", current.examType, source.examType],
  ]) {
    if (value) {
      filters[key] = value;
    } else if (fallback && !corpusWide) {
      filters[key] = fallback;
      inherited.push(key);
    }
  }
  const exact = /\bexact\b/i.test(message);
  const similar = /\b(?:near|similar|reworded)\b/i.test(message);
  return { intent, filters, inherited, kind: exact && !similar ? "exact" : similar && !exact ? "near" : "all" };
}

const ENDPOINTS = {
  repeats: "analytics/repeats",
  priorities: "analytics/priorities",
  topics: "analytics/topics",
  compare: "analytics/compare",
  coverage: "analytics/subjects",
  subjects: "analytics/subjects",
  papers: "analytics/papers",
};

function postAnalytics(path, payload) {
  let config;
  try {
    config = rag.getRequestConfig(path);
  } catch (error) {
    return Promise.reject(error);
  }
  const postData = JSON.stringify(payload);
  const transport = config.endpoint.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    let total;
    const finish = (error, value) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(total);
      if (error) {
        reject(error);
      } else {
        resolve(value);
      }
    };
    const request = transport.request(config.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(postData),
        "X-RAG-Secret": config.secret,
      },
    }, (response) => {
      response.on("data", (chunk) => {
        size += chunk.length;
        if (size > MAX_RESPONSE_SIZE) {
          request.destroy(new rag.RagUnavailableError("Analytics response exceeded the allowed size."));
          return;
        }
        chunks.push(chunk);
      });
      response.on("error", () => finish(new rag.RagUnavailableError("Analytics response failed.")));
      response.on("end", () => {
        if (response.statusCode < 200 || response.statusCode >= 300) {
          const error = new rag.RagUnavailableError(`Analytics returned HTTP ${response.statusCode}.`, response.statusCode);
          // The RAG service explains a 503: {"detail": {"status": "warming_up", "retry_after": 25}}.
          try {
            const detail = JSON.parse(Buffer.concat(chunks).toString("utf8"))?.detail;
            if (detail && typeof detail.status === "string") {
              error.analyticsStatus = detail.status;
              error.retryAfter = Number.isInteger(detail.retry_after) ? detail.retry_after : null;
            }
          } catch {
            // Not the analytics service's JSON (e.g. a proxy page): treated as a plain HTTP failure.
          }
          finish(error);
          return;
        }
        try {
          finish(null, JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          finish(new rag.RagUnavailableError("Analytics returned invalid JSON."));
        }
      });
    });
    const timeout = new rag.RagUnavailableError("Analytics request timed out.");
    total = setTimeout(() => request.destroy(timeout), config.timeoutMs);
    request.setTimeout(config.timeoutMs, () => request.destroy(timeout));
    request.on("error", (error) => finish(error instanceof rag.RagUnavailableError ? error : new rag.RagUnavailableError("Analytics request failed.")));
    request.write(postData);
    request.end();
  });
}

const REQUIRED_KEYS = {
  repeats: ["summary", "exact", "teacher_attribution", "coverage"],
  priorities: ["topics", "eligible_papers", "coverage"],
  topics: ["topics", "coverage"],
  compare: ["sessions", "coverage"],
  coverage: ["subjects", "coverage"],
  subjects: ["subjects", "coverage"],
  papers: ["papers", "total_papers", "coverage"],
};

const RETRY_DELAY_MS = 1500;

// A dropped connection or a bare proxy 502/503/504 (Render waking the service) is worth one quick retry.
// A structured "warming_up"/"unavailable" answer or a timeout is not: the service already waited for it.
function isTransientAnalyticsError(error) {
  return error instanceof rag.RagUnavailableError && !error.analyticsStatus &&
    (error.message === "Analytics request failed." || error.message === "Analytics response failed." ||
      [502, 503, 504].includes(error.statusCode));
}

/** Calls the analytics endpoint for a detected request; rejects on transport, HTTP or shape errors. */
async function runAnalytics(request, post = postAnalytics, delayMs = RETRY_DELAY_MS) {
  const payload = { ...request.filters };
  if (request.intent === "repeats") {
    payload.kind = request.kind;
  }
  if (request.intent === "coverage") {
    payload.limit = 15;
  }
  if (request.intent === "papers") {
    payload.limit = 8;
  }
  let data;
  try {
    data = await post(ENDPOINTS[request.intent], payload);
  } catch (error) {
    if (!isTransientAnalyticsError(error)) {
      throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    data = await post(ENDPOINTS[request.intent], payload);
  }
  const missing = REQUIRED_KEYS[request.intent].filter((key) => !(data && key in data));
  if (missing.length) {
    throw new rag.RagUnavailableError("Analytics returned an unexpected response.");
  }
  return data;
}

/**
 * The reply when a requested corpus analysis could not run. It is explicit (no generic answer is shown
 * as if it came from the stored papers) and tells the student when to ask again.
 */
function unavailableReply(error, { hinglish = false } = {}) {
  const warming = error?.analyticsStatus === "warming_up";
  const seconds = Math.min(Math.max(Number(error?.retryAfter) || 30, 10), 120);
  if (warming) {
    return [
      "### PYQ analysis is getting ready",
      "",
      `The index of stored NIT Raipur papers is still loading after the service restarted, so I can't analyse them yet. **Please send the same question again in about ${seconds} seconds.**`,
      hinglish ? "\n_Papers ka index abhi load ho raha hai — thodi der baad wahi sawal dobara poochiye._" : "",
      "",
      "_No answer was generated, so nothing unverified is shown._",
    ].join("\n").replace(/\n{3,}/g, "\n\n");
  }
  return [
    "### PYQ analysis is temporarily unavailable",
    "",
    "I couldn't complete the analysis of the stored NIT Raipur papers right now, so I'm not giving a guessed answer. **Please try again in a minute.**",
    hinglish ? "\n_Abhi stored papers ka analysis nahi ho paaya — ek minute baad dobara try kijiye._" : "",
    "",
    "_No answer was generated, so nothing unverified is shown._",
  ].join("\n").replace(/\n{3,}/g, "\n\n");
}

module.exports = {
  ENDPOINTS,
  isTransientAnalyticsError,
  unavailableReply,
  detectAnalyticsRequest,
  detectBranch,
  detectSemester,
  detectYear,
  postAnalytics,
  runAnalytics,
  subjectText,
};
