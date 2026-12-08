// Deterministic Markdown for PYQ analytics answers. Every count, session, question and citation comes
// from the RAG analytics response; nothing is generated, so nothing can be invented. Output follows the
// existing chat Markdown (headings, bullet lists, valid GitHub tables).
const MAX_ROWS = 10;

function esc(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .replace(/([\\`*_[\]|<>#])/g, "\\$1")
    .trim();
}

function trunc(text, n = 170) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
}

function shortFolder(folder) {
  const parts = String(folder || "").split("/").map((p) => p.trim()).filter(Boolean);
  return parts.slice(-3).join(" / ");
}

function cite(c) {
  if (!c) {
    return "";
  }
  const page = Number.isInteger(c.page) ? `, p. ${c.page}` : ", page not recorded";
  const folder = shortFolder(c.folder);
  const session = c.session ? `${c.session}${c.exam_type ? ` ${c.exam_type}-sem` : ""}` : "session unknown";
  return `${esc(c.file_name)}${page}${folder ? ` (${esc(folder)})` : ""} — ${esc(session)}`;
}

// Question text for display: the RAG service's OCR-cleaned `display_text` when present (the original `text`
// otherwise), with a visible label when the scan is partly unreadable. Citations are rendered separately and
// always come from the untouched source reference.
function qtext(item, n = 170) {
  const shown = esc(trunc(item?.display_text || item?.text, n));
  return item?.ocr_quality === "partial" ? `${shown} _(partly unreadable scan)_` : shown;
}

function scopeLabel(filters = {}, resolution = {}) {
  const parts = [];
  const subjects = resolution.subjects || [];
  if (subjects.length === 1) {
    parts.push(subjects[0]);
  } else if (subjects.length > 1) {
    parts.push(subjects.join(" / "));
  }
  if (filters.branch) {
    parts.push(`${filters.branch} branch`);
  }
  if (filters.semester) {
    parts.push(`Semester ${filters.semester}`);
  }
  if (filters.exam_type) {
    parts.push(`${filters.exam_type}-sem`);
  }
  if (filters.year) {
    parts.push(String(filters.year));
  }
  return parts.length ? parts.join(", ") : "all approved NIT Raipur PYQs";
}

function coverageLine(cov = {}, { repeats = false } = {}) {
  const bits = [
    `${cov.papers_in_scope ?? 0} paper(s) in scope`,
    `${cov.papers_in_scope_with_known_session ?? 0} with a known exam session`,
    `searched across all ${cov.approved_documents_indexed ?? "?"} approved documents`,
  ];
  if (repeats && cov.questions_in_scope_with_unknown_session) {
    bits.push(`${cov.questions_in_scope_with_unknown_session} question(s) from papers with an unknown session were not used for repeat counts`);
  }
  if (cov.documents_without_extractable_questions) {
    bits.push(`${cov.documents_without_extractable_questions} document(s) had no readable questions`);
  }
  if (cov.papers_without_page_numbers) {
    bits.push(`${cov.papers_without_page_numbers} paper(s) come from DOCX files without page numbers`);
  }
  if (cov.papers_without_known_session_excluded_by_year_filter) {
    bits.push(`${cov.papers_without_known_session_excluded_by_year_filter} paper(s) with an unknown session could not be included in the year filter`);
  }
  return `_Coverage: ${bits.join("; ")}. Questions are read from scanned papers, so counts are lower bounds._`;
}

function table(headers, rows) {
  if (!rows.length) {
    return "";
  }
  return [
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");
}

function intro(hinglish, english, roman) {
  return hinglish ? roman : english;
}

// ---- intents -----------------------------------------------------------------------------------------
function formatRepeats(data, request, hinglish) {
  const s = data.summary || {};
  const scope = scopeLabel(request.filters, data.resolution);
  const out = [
    `### PYQ repetition analysis — ${esc(scope)}`,
    intro(hinglish, "Compared the stored question papers question by question:",
      "Stored question papers ko question-by-question compare kiya gaya:"),
    "",
    `- **Papers compared** (known exam session): ${s.papers_compared ?? 0} of ${s.papers_in_scope ?? 0} in scope, across ${s.sessions_compared ?? 0} session(s)`,
    `- **Exact repeated questions:** ${s.exact_repeats ?? 0}`,
    `- **Same question with changed values:** ${s.changed_value_repeats ?? 0}`,
    `- **Possible near-repeats (not confirmed):** ${s.possible_near_repeats ?? 0}`,
  ];
  const exact = [...(data.exact || []), ...(data.changed_values || [])].slice(0, MAX_ROWS);
  if (exact.length) {
    out.push("", "**Exact repeats**", "", table(["Question", "Appeared in", "Evidence"], exact.map((r) => [
      qtext(r.text ? r : { ...r, text: (r.texts || [])[0] }) + (r.texts ? " _(values changed)_" : ""),
      esc((r.appeared_in || []).map((o) => `${o.session}${o.exam_type ? ` ${o.exam_type}-sem` : ""}`).join("; ")),
      (r.citations || []).slice(0, 3).map(cite).join(" · "),
    ])));
  }
  const near = (data.possible_near || []).slice(0, 5);
  if (near.length) {
    out.push("", "**Possible near-repeats** (similar wording, not confirmed — compare both questions)");
    near.forEach((n, i) => {
      out.push("", `${i + 1}. "${qtext(n.a, 150)}" — ${cite(n.a)}`,
        `   "${qtext(n.b, 150)}" — ${cite(n.b)}`);
    });
  }
  const topics = (data.recurring_topics || []).slice(0, 6);
  if (topics.length) {
    out.push("", "**Recurring topics** (distinct papers containing the topic — not repeated questions)", "",
      table(["Topic", "Subject", "Papers", "Sessions"], topics.map((t) => [
        esc(t.topic) + (t.kind === "automatic key phrase" ? " _(auto)_" : ""), esc(t.subject),
        `${t.papers} of ${t.papers_total}`, esc((t.sessions || []).join(", ") || "unknown"),
      ])));
  }
  out.push("", `**Conclusion:** ${esc(s.conclusion || "")}`);
  out.push("", `_${esc(data.teacher_attribution?.statement || "")}_`);
  out.push("", coverageLine(data.coverage, { repeats: true }));
  return out.join("\n");
}

function formatTopics(data, request, hinglish, priorities = false) {
  const scope = scopeLabel(request.filters, data.resolution);
  const rows = (data.topics || []).slice(0, priorities ? 12 : MAX_ROWS);
  const out = [priorities ? `### Topics to prepare first — ${esc(scope)}` : `### Recurring PYQ topics — ${esc(scope)}`];
  if (!rows.length) {
    out.push("", priorities
      ? "Not enough papers with readable questions were found to rank topics for this subject."
      : "No topic appeared in at least two distinct papers in this scope.");
    out.push("", coverageLine(data.coverage));
    return out.join("\n");
  }
  out.push(intro(hinglish, "Ranked by how many distinct past papers contained each topic:",
    "Har topic kitne alag past papers mein aaya, us hisaab se:"), "");
  const headers = priorities
    ? ["Topic", "Papers", "Coverage", "Priority", "Latest", "Example (source)"]
    : ["Topic", "Subject", "Papers", "Sessions", "Example (source)"];
  out.push(table(headers, rows.map((t) => {
    const ex = (t.examples || [])[0];
    const example = ex ? `"${qtext(ex, 110)}" — ${cite(ex)}` : "";
    return priorities
      ? [esc(t.topic) + (t.kind === "automatic key phrase" ? " _(auto)_" : ""), `${t.papers} of ${t.papers_total}`,
        `${t.coverage_pct}%`, t.priority, esc(t.latest_session || "unknown"), example]
      : [esc(t.topic) + (t.kind === "automatic key phrase" ? " _(auto)_" : ""), esc(t.subject),
        `${t.papers} of ${t.papers_total}`, esc((t.sessions || []).join(", ") || "unknown"), example];
  })));
  if (priorities) {
    out.push("", `_${esc(data.note || "")}_`);
  } else if (data.note) {
    out.push("", `_${esc(data.note)}_`);
  }
  out.push("", coverageLine(data.coverage));
  return out.join("\n");
}

function formatCompare(data, request) {
  const scope = scopeLabel(request.filters, data.resolution);
  const rows = data.sessions || [];
  const out = [`### Year-wise PYQ comparison — ${esc(scope)}`, ""];
  if (!rows.length) {
    out.push("No paper with a known exam session was found in this scope.");
  } else {
    out.push(table(["Session", "Papers", "Exam types", "Questions read", "Topics seen"], rows.map((r) => [
      esc(r.session), String(r.papers),
      esc(Object.entries(r.exam_types || {}).map(([k, v]) => `${k} ×${v}`).join(", ")),
      String(r.questions), esc((r.topics || []).slice(0, 5).join(", ") || "—"),
    ])));
  }
  if (data.papers_with_unknown_session) {
    out.push("", `_${data.papers_with_unknown_session} more paper(s) have no readable exam session and are not placed on the timeline (e.g. ${esc((data.unknown_session_files || []).slice(0, 3).join(", "))})._`);
  }
  out.push("", coverageLine(data.coverage));
  return out.join("\n");
}

function formatSubjects(data, request, hinglish, coverageView = false) {
  const rows = data.subjects || [];
  const scope = scopeLabel(request.filters, {});
  if (coverageView) {
    const top = rows.slice(0, 15);
    return [
      `### Subjects with the most stored PYQ papers`, "",
      table(["Subject", "Distinct papers", "With known session", "Sessions", "Branch / semester"], top.map((r) => [
        esc(r.subject) + (r.mapping_confidence !== "high" ? " _(uncertain name)_" : ""), String(r.papers),
        String(r.papers_with_known_session),
        esc(r.sessions ? `${r.sessions.first} – ${r.sessions.latest}` : "unknown"),
        esc(`${(r.branches || []).join(", ") || "—"}; sem ${(r.semesters || []).join(", ") || "?"}`),
      ])),
      "", `_Counts are distinct papers (copies of the same paper in several files are counted once). ${data.total_subjects} subjects in total._`,
      "", coverageLine(data.coverage),
    ].join("\n");
  }
  const groups = new Map();
  for (const r of rows) {
    const branches = (r.branches || []).length ? r.branches : ["Branch not stated"];
    const sems = (r.semesters || []).length ? r.semesters : ["?"];
    const key = branches.includes("First year (common)") ? "First year (common)"
      : `${branches.filter((b) => b !== "First year (common)").join("/")} — Sem ${sems.join("/")}`;
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    const inferred = Object.keys(r.match_evidence || {}).every((k) => k !== "header");
    groups.get(key).push(`${esc(r.subject)} (${r.papers})${inferred ? "\\*" : ""}`);
  }
  const out = [
    `### Subjects with stored PYQs — ${esc(scope)}`,
    intro(hinglish, `${data.total_subjects} subjects found; number = distinct papers.`,
      `${data.total_subjects} subjects mile; number = alag-alag papers.`), "",
  ];
  const keys = [...groups.keys()].sort((a, b) => (a.startsWith("First") ? -1 : b.startsWith("First") ? 1 : a.localeCompare(b)));
  for (const key of keys) {
    out.push(`- **${esc(key)}:** ${groups.get(key).join(", ")}`);
  }
  out.push("", "_\\* subject read from the file or folder name or a course code, not from the printed paper header._");
  if (data.papers_without_identified_subject) {
    out.push(`_${data.papers_without_identified_subject} paper(s) have no readable subject and are not listed._`);
  }
  out.push("", coverageLine(data.coverage));
  return out.join("\n");
}

function formatPapers(data, request) {
  const res = data.resolution || {};
  const scope = scopeLabel(request.filters, res);
  if (!data.total_papers) {
    const out = [`### ${esc(scope)} — PYQ search`, ""];
    out.push(`**No matching approved paper was found.** ${esc(data.no_match_reason || "")}`);
    const related = data.related_questions || [];
    if (related.length) {
      out.push("", "**Related questions from other subjects** (not papers of the requested subject):");
      for (const r of related.slice(0, 6)) {
        out.push(`- "${qtext(r, 150)}" — ${esc(r.subject || "subject unknown")}, ${cite(r)}`);
      }
    }
    out.push("", coverageLine(data.coverage));
    return out.join("\n");
  }
  const out = [`### ${esc(scope)} — stored PYQ papers`, "",
    table(["Session", "Exam", "Course code", "Questions read", "Source"], (data.papers || []).map((p) => [
      esc(p.session || "unknown"), esc(p.exam_type || "unknown"), esc(p.course_code || "—"), String(p.question_count),
      (p.files || []).slice(0, 2).map((f) => `${esc(f.file_name)}${f.pages ? `, p. ${f.pages[0]}${f.pages.length > 1 ? `–${f.pages[f.pages.length - 1]}` : ""}` : ", page not recorded"}`).join(" · "),
    ]))];
  if (data.total_papers > (data.papers || []).length) {
    out.push("", `_Showing ${(data.papers || []).length} of ${data.total_papers} papers._`);
  }
  const samples = (data.papers || []).filter((p) => (p.sample_questions || []).length).slice(0, 3);
  for (const p of samples) {
    out.push("", `**${esc(p.subject || "Subject not stated")} — ${esc(p.session || "session unknown")}${p.exam_type ? ` ${esc(p.exam_type)}-sem` : ""}**`);
    for (const q of p.sample_questions.slice(0, 4)) {
      out.push(`- ${q.question_number ? `${esc(q.question_number)}: ` : ""}${qtext(q, 160)} — ${cite(q)}`);
    }
  }
  out.push("", coverageLine(data.coverage));
  return out.join("\n");
}

function formatAnalytics(intent, data, request, { hinglish = false } = {}) {
  switch (intent) {
    case "repeats":
      return formatRepeats(data, request, hinglish);
    case "priorities":
      return formatTopics(data, request, hinglish, true);
    case "topics":
      return formatTopics(data, request, hinglish, false);
    case "compare":
      return formatCompare(data, request);
    case "coverage":
      return formatSubjects(data, request, hinglish, true);
    case "subjects":
      return formatSubjects(data, request, hinglish, false);
    case "papers":
      return formatPapers(data, request);
    default:
      throw new Error(`Unknown analytics intent: ${intent}`);
  }
}

module.exports = { cite, esc, formatAnalytics, qtext, scopeLabel };
