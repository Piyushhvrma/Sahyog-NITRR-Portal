const assert = require("node:assert/strict");
const { test } = require("node:test");

const pyq = require("./pyqAnalytics.service");
const fmt = require("./pyqFormat.service");
const rag = require("./ragClient.service");

const detect = (m, h = []) => pyq.detectAnalyticsRequest(m, h);

test("detects every analytics intent with its constraints", () => {
  assert.deepEqual(detect("Do NIT Raipur teachers repeat PYQs?"), { intent: "repeats", filters: {}, inherited: [], kind: "all" });
  assert.deepEqual(detect("Sem 7 IT Distributed Systems PYQs?").filters,
    { subject_query: "Distributed Systems", branch: "IT", semester: 7 });
  assert.equal(detect("Sem 7 IT Distributed Systems PYQs?").intent, "papers");
  assert.equal(detect("Any other subjects' PYQs?").intent, "subjects");
  assert.deepEqual(detect("Most repeated questions in Data Structures?").filters, { subject_query: "Data Structures" });
  assert.deepEqual(detect("Which DS topics should I prepare first?"),
    { intent: "priorities", filters: { subject_query: "DS" }, inherited: [], kind: "all" });
  assert.equal(detect("Compare Data Structures PYQs year-wise.").intent, "compare");
  assert.equal(detect("Which subjects have the maximum number of PYQs?").intent, "coverage");
  assert.equal(detect("Which topics appeared most in DBMS papers?").intent, "topics");
  assert.deepEqual(detect("Which subjects are available for IT?").filters, { branch: "IT" });
  assert.deepEqual(detect("Show all Semester 7 papers.").filters, { semester: 7 });
  assert.equal(detect("Mining 5th sem Rock Mechanics end sem PYQ").filters.exam_type, "end");
});

test("follow-ups keep the subject, branch, semester and year context", () => {
  const h1 = ["Most repeated questions in Data Structures?"];
  assert.deepEqual(detect("Show exact repeats.", h1).filters, { subject_query: "Data Structures" });
  assert.equal(detect("Show exact repeats.", h1).kind, "exact");
  const h2 = [...h1, "Show exact repeats."];
  assert.deepEqual(detect("What about 2022?", h2),
    { intent: "repeats", filters: { subject_query: "Data Structures", year: 2022 }, inherited: ["intent", "subject"], kind: "all" });
  const h3 = [...h2, "What about 2022?"];
  assert.equal(detect("Any other topics?", h3).intent, "topics");
  assert.equal(detect("Any other topics?", h3).filters.subject_query, "Data Structures");
  const h4 = [...h3, "Any other topics?"];
  assert.deepEqual(detect("Only IT branch.", h4).filters, { subject_query: "Data Structures", branch: "IT" });
  const h5 = ["Show Data Structure PYQs.", "Which questions repeated?"];
  assert.equal(detect("Which years?", h5).intent, "compare");
  assert.equal(detect("Are these exact repeats or just similar topics?", h5).kind, "all");
  // A refinement after a semester-scoped question keeps the semester.
  assert.equal(detect("What about 2023?", ["Sem 5 IT Computer Networks PYQs"]).filters.semester, 5);
});

test("corpus-wide questions never inherit an earlier subject", () => {
  const h = ["Most repeated questions in Data Structures?"];
  assert.deepEqual(detect("Do NIT Raipur teachers repeat PYQs?", h).filters, {});
  assert.deepEqual(detect("Any other subjects' PYQs?", h).filters, {});
});

test("IT is the branch, not the pronoun, and 'it' stays a pronoun", () => {
  assert.equal(rag.isFollowUp("Sem 7 IT Distributed Systems PYQs?"), false);
  assert.equal(rag.isFollowUp("IT 5th sem papers"), false);
  assert.equal(rag.isFollowUp("what about it"), true);
  assert.equal(rag.isFollowUp("Explain it again"), true);
  assert.equal(pyq.detectBranch("Only IT branch."), "IT");
  assert.equal(pyq.detectBranch("is it hard?"), null);
  assert.equal(pyq.detectBranch("for it only"), "IT");
});

test("general chat and ordinary college questions do not trigger analytics", () => {
  for (const message of [
    "What is the capital of France?", "How do I reverse a linked list in Python?", "Compare Python and Java",
    "What subjects should I take for MBA?", "Do you repeat yourself?", "Data Structures ke important topics batao",
    "Maths II ke first year PYQ batao", "Rock Mechanics PYQ", "NIT Raipur data structure pyqs", "Show Data Structure PYQs.",
  ]) {
    assert.equal(detect(message), null, message);
  }
  assert.equal(detect("Compare Python and Java", ["Most repeated questions in Data Structures?"]), null);
});

test("'any other' and generic words never become a subject", () => {
  assert.equal(pyq.subjectText("any other subject pyqs?"), null);
  assert.equal(pyq.subjectText("Are these exact repeats or just similar topics?"), null);
  assert.equal(pyq.subjectText("Sem 7 IT distributed systums pyqs?"), "distributed systums");
});

test("runAnalytics sends the right endpoint and rejects malformed responses", async () => {
  const calls = [];
  const post = async (path, body) => {
    calls.push({ path, body });
    return { summary: {}, exact: [], teacher_attribution: {}, coverage: {} };
  };
  await pyq.runAnalytics(detect("Show exact repeats.", ["Most repeated questions in Data Structures?"]), post);
  assert.deepEqual(calls[0], { path: "analytics/repeats", body: { subject_query: "Data Structures", kind: "exact" } });
  await assert.rejects(() => pyq.runAnalytics(detect("Any other subjects' PYQs?"), async () => ({ query: "q", results: [] })),
    /unexpected response/);
  await assert.rejects(() => pyq.runAnalytics(detect("Any other subjects' PYQs?"), async () => { throw new rag.RagUnavailableError("down", 503); }),
    /down/);
});

// ---- deterministic formatting ------------------------------------------------------------------------
const COVERAGE = {
  approved_documents_indexed: 361, documents_without_extractable_questions: 9, papers_in_scope: 16,
  papers_in_scope_with_known_session: 9, questions_in_scope_with_unknown_session: 40, papers_without_page_numbers: 1,
};
const cite = (file, page, session, exam = "end") => ({ file_name: file, folder: "1ST YEAR/PYQs/OFFLINE 2023", page, session, exam_type: exam });

const REPEATS = {
  resolution: { subjects: ["Data Structures"] },
  summary: { papers_compared: 9, papers_in_scope: 16, sessions_compared: 7, exact_repeats: 1, changed_value_repeats: 0,
    possible_near_repeats: 1, conclusion: "Exact repetition is limited: 1 question(s) re-appeared in a later examination (9 papers with a known session compared)." },
  exact: [{ subject: "Data Structures", text: "Explain the representation of a sparse matrix.", distinct_examinations: 2,
    appeared_in: [{ session: "Autumn 2020", exam_type: null }, { session: "Autumn 2025", exam_type: null }],
    citations: [cite("DS 2021.pdf", 1, "Autumn 2020"), cite("Mid sem 1.pdf", 5, "Autumn 2025", "mid")] }],
  changed_values: [],
  possible_near: [{ subject: "Data Structures", similarity: 0.71, a: { text: "Create a sparse matrix and explain it.", ...cite("a.pdf", 2, "Spring 2022") },
    b: { text: "Create a sparse matrix from yourself and explain.", ...cite("b.pdf", null, "Autumn 2023") } }],
  recurring_topics: [{ subject: "Data Structures", topic: "Linked lists", kind: "curated topic", papers: 11, papers_total: 13, sessions: ["Autumn 2020", "Autumn 2025"] }],
  teacher_attribution: { available: false, statement: "These documents can show question repetition across examinations, but they cannot establish whether a particular teacher repeats questions." },
  coverage: COVERAGE,
};

test("repeat answers keep exact, near and topic evidence separate with citations and limits", () => {
  const out = fmt.formatAnalytics("repeats", REPEATS, { filters: { subject_query: "Data Structures" } });
  assert.match(out, /### PYQ repetition analysis — Data Structures/);
  assert.match(out, /\*\*Exact repeated questions:\*\* 1/);
  assert.match(out, /\*\*Possible near-repeats \(not confirmed\):\*\* 1/);
  assert.match(out, /\| Explain the representation of a sparse matrix\. \| Autumn 2020; Autumn 2025 \| DS 2021\.pdf, p\. 1/);
  assert.match(out, /Possible near-repeats\*\* \(similar wording, not confirmed/);
  assert.match(out, /b\.pdf, page not recorded/);                        // missing page stays missing
  assert.match(out, /Recurring topics\*\* \(distinct papers containing the topic — not repeated questions\)/);
  assert.match(out, /\| Linked lists \| Data Structures \| 11 of 13 \|/);
  assert.match(out, /cannot establish whether a particular teacher repeats questions/);
  assert.match(out, /40 question\(s\) from papers with an unknown session were not used for repeat counts/);
  assert.match(out, /counts are lower bounds/);
});

test("no-match paper search says so and labels related questions", () => {
  const out = fmt.formatAnalytics("papers", {
    resolution: { subjects: ["Distributed Systems"], absent: true }, total_papers: 0, papers: [],
    no_match_reason: "No approved paper for Distributed Systems exists in the corpus (361 approved documents searched).",
    related_questions: [{ text: "Explain a loosely coupled peer to peer architecture of the distributed system.", subject: "Operating Systems", ...cite("ECE 5th sem 2023.pdf", 2, "Autumn 2023", "mid") }],
    coverage: { ...COVERAGE, papers_in_scope: 0 },
  }, { filters: { subject_query: "Distributed Systems", branch: "IT", semester: 7 } });
  assert.match(out, /### Distributed Systems, IT branch, Semester 7 — PYQ search/);
  assert.match(out, /\*\*No matching approved paper was found\.\*\* No approved paper for Distributed Systems/);
  assert.match(out, /Related questions from other subjects\*\* \(not papers of the requested subject\)/);
  assert.match(out, /Operating Systems, ECE 5th sem 2023\.pdf, p\. 2/);
});

test("priorities are labelled as historical coverage, not predictions", () => {
  const out = fmt.formatAnalytics("priorities", {
    resolution: { subjects: ["Data Structures"] }, eligible_papers: 13,
    topics: [{ topic: "Linked lists", subject: "Data Structures", papers: 11, papers_total: 13, coverage_pct: 85,
      priority: "High coverage", latest_session: "Autumn 2025", examples: [{ text: "Write an algorithm to insert a node.", ...cite("x.pdf", 3, "Autumn 2025") }] }],
    note: "Priority reflects how many past papers contained each topic (historical coverage). It is not a prediction of future examination questions.",
    coverage: COVERAGE,
  }, { filters: { subject_query: "DS" } });
  assert.match(out, /\| Linked lists \| 11 of 13 \| 85% \| High coverage \| Autumn 2025 \|/);
  assert.match(out, /not a prediction of future examination questions/);
});

test("year-wise comparison discloses papers without a session; subject lists count distinct papers", () => {
  const cmp = fmt.formatAnalytics("compare", {
    resolution: { subjects: ["Data Structures"] }, papers_with_unknown_session: 7, unknown_session_files: ["MSE QUE.pdf"],
    sessions: [{ session: "Autumn 2020", papers: 1, exam_types: { end: 1 }, questions: 9, topics: ["Linked lists"] }],
    coverage: COVERAGE,
  }, { filters: { subject_query: "Data Structures" } });
  assert.match(cmp, /\| Autumn 2020 \| 1 \| end ×1 \| 9 \| Linked lists \|/);
  assert.match(cmp, /7 more paper\(s\) have no readable exam session/);
  const subjects = fmt.formatAnalytics("subjects", {
    total_subjects: 2, papers_without_identified_subject: 3, coverage: COVERAGE,
    subjects: [
      { subject: "Data Structures", papers: 13, branches: ["First year (common)"], semesters: [1, 2], match_evidence: { header: 13 } },
      { subject: "Internet of Things", papers: 2, branches: ["IT"], semesters: [7], match_evidence: { "file or folder name": 2 } },
    ],
  }, { filters: {} });
  assert.match(subjects, /- \*\*First year \(common\):\*\* Data Structures \(13\)/);
  assert.match(subjects, /- \*\*IT — Sem 7:\*\* Internet of Things \(2\)\\\*/);
  assert.match(subjects, /3 paper\(s\) have no readable subject/);
});

test("markdown in source text is escaped so tables cannot break", () => {
  assert.equal(fmt.esc("a|b *c* [d]"), "a\\|b \\*c\\* \\[d\\]");
  assert.equal(fmt.cite({ file_name: "ECE_25.pdf", folder: "", page: null, session: null }),
    "ECE\\_25.pdf, page not recorded — session unknown");
});

// ---- first-request reliability and OCR display ----------------------------------------------------
test("only plain transient failures are retried; structured warming-up and timeouts are not", async () => {
  const transient = new rag.RagUnavailableError("Analytics returned HTTP 502.", 502);
  const warming = Object.assign(new rag.RagUnavailableError("Analytics returned HTTP 503.", 503),
    { analyticsStatus: "warming_up", retryAfter: 25 });
  assert.equal(pyq.isTransientAnalyticsError(transient), true);
  assert.equal(pyq.isTransientAnalyticsError(new rag.RagUnavailableError("Analytics request failed.")), true);
  assert.equal(pyq.isTransientAnalyticsError(warming), false);
  assert.equal(pyq.isTransientAnalyticsError(new rag.RagUnavailableError("Analytics request timed out.")), false);

  let calls = 0;
  const ok = { summary: {}, exact: [], teacher_attribution: {}, coverage: {} };
  await pyq.runAnalytics(detect("Do NIT Raipur teachers repeat PYQs?"),
    async () => { calls += 1; if (calls === 1) throw transient; return ok; }, 0);
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(() => pyq.runAnalytics(detect("Do NIT Raipur teachers repeat PYQs?"),
    async () => { calls += 1; throw warming; }, 0));
  assert.equal(calls, 1);
});

test("unavailable replies are explicit, give a retry time and never contain an answer", () => {
  const warming = pyq.unavailableReply({ analyticsStatus: "warming_up", retryAfter: 25 });
  assert.match(warming, /^### PYQ analysis is getting ready/);
  assert.match(warming, /about 25 seconds/);
  assert.match(warming, /No answer was generated/);
  const down = pyq.unavailableReply(new rag.RagUnavailableError("Analytics request timed out."), { hinglish: true });
  assert.match(down, /^### PYQ analysis is temporarily unavailable/);
  assert.match(down, /dobara try kijiye/);
  assert.match(pyq.unavailableReply({ analyticsStatus: "warming_up", retryAfter: 9999 }), /about 120 seconds/);
});

test("display text replaces OCR debris and is labelled; plain text is shown as is", () => {
  assert.equal(fmt.qtext({ text: "Explain hashing.", display_text: "Explain hashing.", ocr_quality: "good" }),
    "Explain hashing.");
  assert.equal(fmt.qtext({ text: "Explain hashing. Vi Va", display_text: "Explain hashing. [unreadable text omitted]",
    ocr_quality: "partial" }), "Explain hashing. \\[unreadable text omitted\\] _(partly unreadable scan)_");
  assert.equal(fmt.qtext({ text: "Older response without display fields." }), "Older response without display fields.");
});
