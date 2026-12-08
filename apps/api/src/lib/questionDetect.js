/**
 * Exam-paper question detector.
 *
 * Pipeline: PDF -> positioned text -> lines -> question blocks -> per-question classification.
 * Scanned / photographed papers (no text layer) go through OCR first (see ocr.js).
 * Classification is a transparent rule-based NLP scorer (keywords, structure, marks, section headers)
 * so every decision comes with a human-readable reason the teacher can review and override.
 * Getting the type exactly right is not required: when unsure we default to a long-answer box
 * (it fits any answer) and the teacher can change it in review.
 */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { ocrDocument } from './ocr.js';

// ---------- PDF -> lines ----------

function openPdf(buffer) {
  return pdfjs.getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
  });
}

export async function pdfToLines(buffer) {
  const task = openPdf(buffer);
  const doc = await task.promise;
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const rows = [];
    for (const it of content.items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const x = it.transform[4];
      const y = it.transform[5];
      const h = Math.abs(it.transform[3]) || it.height || 10;
      let row = rows.find((r) => Math.abs(r.y - y) <= Math.max(2, h * 0.4));
      if (!row) {
        row = { y, items: [] };
        rows.push(row);
      }
      row.items.push({ x, str: it.str, w: it.width || 0 });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x);
      let text = '';
      let lastEnd = null;
      for (const it of r.items) {
        if (lastEnd !== null && it.x - lastEnd > 1.5 && !text.endsWith(' ')) text += ' ';
        text += it.str;
        lastEnd = it.x + it.w;
      }
      text = text.replace(/\s+/g, ' ').trim();
      if (text) lines.push({ page: p, text });
    }
  }
  const pages = doc.numPages;
  await task.destroy();
  return { lines, pages };
}

// ---------- patterns ----------

/**
 * University-style headers, tolerant of OCR noise:
 *   "Q 1 [20 Credits](CLO1)", "Q.2 (10 Marks)", "Question 3 [15]", OCR'd "Q 4120 Credits" (= "Q 4 [20 Credits").
 */
const Q_HEADER = /^Q(?:uestion)?\s*(?:No\.?)?\s*[.#:-]?\s*(\d{1,2}?)\s*[.):-]?\s*[[|{(lI1]\s*(\d{1,3})\s*(?:credits?|marks?|mks?|pts?|points?)?\s*[\]|})]?\s*(?:\(?\s*CLO\s*\d+\s*\)?)?\s*(.*)$/i;
/** Lettered sub-part with marks: "(a)[2+4] ...", "(b) [5] ...", OCR'd "(€){2x3] ..." */
const SUB_MARKS = /^[({[]?\s*[^\s()[\]{}]{1,3}\s*[)\]}]?\s*[[{(|]\s*(\d[\d\s+x×*$§.-]*)\s*[\]})|]\s*(.*)$/;
/** OCR often runs two sub-parts into one line: "... derived? {c)[2] Explain ..." — split before the marker. */
const INLINE_SUB = /\s(?=[({][a-z€¢£#$5][)\]}]?\s?[[{(|]\d)/g;
const Q_START = /^(?:Q(?:uestion)?\s*(?:No\.?)?\s*[.#\-:]?\s*(\d{1,3})\s*[.):\-]?|(\d{1,3})\s*[.)]|\((\d{1,3})\))\s+(.+)$/i;
const OPT_LINE = /^[([]?([a-hA-H])[).\]]\s+(.+)$/;
const OPT_INLINE = /(?:^|\s)[([]?([a-hA-H])[).\]]\s+/g;
const MARKS = /[[(]\s*(\d+(?:\.\d+)?)\s*(?:marks?|mks?|pts?|points?|credits?)?\s*[\])]\s*$|(?:marks?|pts?)\s*[:=]\s*(\d+(?:\.\d+)?)\s*$|\(\s*(\d+(?:\.\d+)?)\s*marks?\s*\)/i;
const ANSWER = /^(?:ans(?:wer)?|key|correct(?:\s*answer)?)\s*[:.\-]\s*[([]?([a-hA-H])[)\]]?\b/i;
const SUBPART = /^(?:\(?(?:i{1,3}|iv|v|vi{0,3}|ix|x)\)|\(?(?:i{1,3}|iv|v|vi{0,3})\.)\s+/i;

const SECTION_HINTS = [
  { type: 'mcq', re: /\b(multiple[\s-]*choice|mcqs?|objective(?:\s*type)?)\b/i },
  { type: 'short', re: /\bshort[\s-]*(?:answer)?[\s-]*(?:questions?|type)?\b|\bshort\s+notes?\b/i },
  { type: 'long', re: /\b(long[\s-]*(?:answer)?[\s-]*(?:questions?|type)?|descriptive|subjective|essay(?:\s*type)?)\b/i },
];

const LONG_WORDS = [
  'explain', 'discuss', 'describe', 'elaborate', 'derive', 'prove', 'compare', 'contrast', 'analyze', 'analyse',
  'evaluate', 'justify', 'critically', 'design', 'illustrate', 'in detail', 'essay', 'with the help of',
  'with examples', 'step by step', 'implement', 'construct', 'solve', 'develop', 'write a program', 'algorithm for',
];
const SHORT_WORDS = [
  'define', 'list', 'name', 'state', 'what is', 'what are', 'give', 'mention', 'identify', 'briefly', 'short note',
  'true or false', 'true/false', 'fill in', 'blank', 'one word', 'expand', 'abbreviation', 'differentiate', 'enlist',
];

// ---------- helpers ----------

function extractMarks(text) {
  const m = text.match(MARKS);
  if (!m) return { marks: null, text };
  const val = Number(m[1] || m[2] || m[3]);
  return { marks: Number.isFinite(val) ? val : null, text: text.replace(m[0], '').trim() };
}

/** "2+4" -> 6, "2x3" -> 6, OCR'd "3+3$2+2" -> 10. */
export function sumMarks(expr) {
  const e = expr.replace(/\s+/g, '').replace(/[$§-]/g, '+');
  const m = e.match(/^(\d+)[x×*](\d+)$/);
  if (m) return Number(m[1]) * Number(m[2]);
  const parts = e.split('+').map(Number).filter((n) => Number.isFinite(n) && n > 0 && n <= 100);
  return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
}

function sectionHintFor(line) {
  if (line.length > 90) return null;
  if (Q_START.test(line) || Q_HEADER.test(line)) return null;
  for (const h of SECTION_HINTS) if (h.re.test(line)) return h.type;
  return null;
}

function splitInlineOptions(text) {
  // "Which is X? (a) foo (b) bar (c) baz (d) qux"
  const matches = [...text.matchAll(OPT_INLINE)];
  if (matches.length < 2) return null;
  const letters = matches.map((m) => m[1].toLowerCase());
  if (letters[0] !== 'a' || letters[1] !== 'b') return null;
  const stem = text.slice(0, matches[0].index).trim();
  const options = [];
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
    options.push(text.slice(start, end).trim());
  }
  return { stem, options };
}

function countWords(text, words) {
  const t = ` ${text.toLowerCase()} `;
  return words.filter((w) => t.includes(w)).length;
}

export function classify({ text, options, marks, sectionHint, subparts }) {
  const reasons = [];
  const validOpts = options.filter((o) => o && o.length <= 160 && !MARKS.test(o));
  if (validOpts.length >= 2 && validOpts.length === options.length) {
    reasons.push(`${options.length} lettered answer options found`);
    if (sectionHint === 'mcq') reasons.push('under a multiple-choice section heading');
    return { type: 'mcq', confidence: sectionHint && sectionHint !== 'mcq' ? 0.8 : 0.96, reasons };
  }
  if (sectionHint === 'mcq' && options.length === 0) {
    reasons.push('in MCQ section but no options could be read');
  }

  let longScore = 0;
  let shortScore = 0;
  const lw = countWords(text, LONG_WORDS);
  const sw = countWords(text, SHORT_WORDS);
  if (lw) { longScore += lw * 1.2; reasons.push(`${lw} long-answer cue word(s) (e.g. explain/discuss/derive)`); }
  if (sw) { shortScore += sw * 1.2; reasons.push(`${sw} short-answer cue word(s) (e.g. define/list/state)`); }
  if (marks != null) {
    if (marks >= 5) { longScore += 2; reasons.push(`${marks} marks suggests a long answer`); }
    else if (marks <= 3) { shortScore += 2; reasons.push(`${marks} marks suggests a short answer`); }
    else { longScore += 0.5; shortScore += 0.5; }
  }
  if (subparts > 0) { longScore += 1.5; reasons.push(`${subparts} sub-part(s) found`); }
  if (text.length > 240) { longScore += 1; reasons.push('lengthy question text'); }
  else if (text.length < 90) { shortScore += 0.5; }
  if (sectionHint === 'long') { longScore += 3; reasons.push('under a long-question section heading'); }
  if (sectionHint === 'short') { shortScore += 3; reasons.push('under a short-question section heading'); }

  const total = longScore + shortScore;
  const type = shortScore > longScore ? 'short' : 'long';
  const margin = total ? Math.abs(longScore - shortScore) / total : 0;
  const confidence = total === 0 ? 0.5 : Math.min(0.95, 0.55 + margin * 0.4 + Math.min(total, 6) * 0.03);
  if (!reasons.length || longScore === shortScore) reasons.push('no strong cues; defaulted to a long-answer box (fits any answer)');
  return { type, confidence: Number(confidence.toFixed(2)), reasons };
}

// ---------- lines -> questions ----------

function pushText(cur, line) {
  const m = extractMarks(line);
  if (m.marks != null && cur.lineMarks == null) {
    cur.lineMarks = m.marks;
    cur.textLines.push(m.text);
  } else {
    cur.textLines.push(line);
  }
}

export function detectQuestions(lines) {
  const questions = [];
  const preamble = [];
  let section = null;
  let cur = null;

  const flush = () => {
    if (!cur) return;
    let text = cur.textLines.join(' ').replace(/\s+/g, ' ').trim();
    let options = cur.options;
    if (options.length === 0) {
      const inline = splitInlineOptions(text);
      if (inline) { text = inline.stem; options = inline.options; }
    }
    // marks may be on stem or trailing on last option
    let { marks, text: cleaned } = extractMarks(text);
    if (cur.headerMarks != null) marks = cur.headerMarks;
    if (marks == null && cur.lineMarks != null) marks = cur.lineMarks;
    if (marks == null && cur.subMarks > 0) marks = cur.subMarks;
    if (marks == null && options.length) {
      const last = extractMarks(options[options.length - 1]);
      if (last.marks != null) { marks = last.marks; options[options.length - 1] = last.text; }
    }
    const meta = classify({ text: cleaned, options, marks, sectionHint: cur.section, subparts: cur.subparts });
    const type = meta.type;
    let correct = null;
    if (type === 'mcq' && cur.answer) correct = cur.answer.charCodeAt(0) - 97;
    questions.push({
      number: cur.number,
      page: cur.page,
      type,
      text: type === 'mcq' ? cleaned : [cleaned, ...cur.subLines].join('\n').trim() || `Question ${cur.number}`,
      options: type === 'mcq' ? options : [],
      correct_option: correct != null && correct >= 0 && correct < options.length ? correct : null,
      marks: marks ?? (type === 'mcq' ? 1 : type === 'short' ? 2 : 5),
      marks_detected: marks != null,
      detect_meta: { confidence: meta.confidence, reasons: meta.reasons, section: cur.section },
    });
    cur = null;
  };

  const split = lines.flatMap(({ text, page }) => text.split(INLINE_SUB).map((t) => ({ text: t, page })));
  let headerMode = false; // paper uses "Q n [marks]" headers: only those start questions
  for (const { text: raw, page } of split) {
    const line = raw.trim();
    if (!line) continue;
    if (/^page\s+\d+(\s+of\s+\d+)?$/i.test(line)) continue;

    const hint = sectionHintFor(line);
    if (hint && (!cur || cur.textLines.length > 0)) {
      flush();
      section = hint;
      continue;
    }

    const newQ = (number, rest, headerMarks = null) => {
      flush();
      cur = {
        number,
        page,
        section,
        textLines: [],
        lineMarks: null,
        headerMarks,
        subMarks: 0,
        options: [],
        subLines: [],
        subparts: 0,
        answer: null,
      };
      if (rest) {
        const sm = rest.match(SUB_MARKS);
        if (sm) addSub(sm); else pushText(cur, rest);
      }
    };
    const addSub = (sm) => {
      cur.subparts++;
      const m = sumMarks(sm[1]);
      if (m) cur.subMarks += m;
      // relabel in order — OCR often misreads "(a)" as "(2)" or "(€)"
      const letter = String.fromCharCode(96 + Math.min(cur.subparts, 26));
      const expr = sm[1].replace(/\s+/g, '').replace(/[$§]/g, '+');
      cur.subLines.push(`(${letter}) [${expr}] ${sm[2].trim()}`.trim());
    };

    const h = line.match(Q_HEADER);
    if (h && Number(h[1]) > 0 && Number(h[2]) > 0 && Number(h[2]) <= 200) {
      headerMode = true;
      newQ(Number(h[1]), h[3].trim(), Number(h[2]));
      continue;
    }
    const q = line.match(Q_START);
    const qn = q ? Number(q[1] || q[2] || q[3]) : 0;
    const acceptQ = q && qn > 0
      && (!headerMode || /^Q/i.test(line))
      // "(1)"/"(ii)" read inside a question are sub-parts, not a new question
      && (!cur || qn > cur.number);
    if (acceptQ) {
      newQ(Number(q[1] || q[2] || q[3]), q[4]);
      continue;
    }

    if (!cur) {
      preamble.push(line);
      continue;
    }

    const ans = line.match(ANSWER);
    if (ans) { cur.answer = ans[1].toLowerCase(); continue; }

    const sm = line.match(SUB_MARKS);
    if (sm) { addSub(sm); continue; }

    if (SUBPART.test(line)) {
      cur.subparts++;
      cur.subLines.push(line);
      continue;
    }

    const opt = line.match(OPT_LINE);
    if (opt) {
      // lettered lines with question verbs / marks are sub-parts, not MCQ options
      const body = opt[2];
      const looksLikeSubpart = MARKS.test(body) || countWords(body, LONG_WORDS) > 0 || body.length > 160;
      if (looksLikeSubpart) {
        cur.subparts++;
        cur.subLines.push(line);
      } else {
        const inline = splitInlineOptions(line);
        if (inline && inline.options.length > 1 && !inline.stem) cur.options.push(...inline.options);
        else cur.options.push(body.trim());
      }
      continue;
    }

    if (cur.options.length) {
      // continuation of the last option
      cur.options[cur.options.length - 1] += ` ${line}`;
    } else if (cur.subLines.length) {
      cur.subLines[cur.subLines.length - 1] += ` ${line}`;
    } else {
      pushText(cur, line);
    }
  }
  flush();

  const summary = questions.reduce(
    (acc, q) => ({ ...acc, [q.type]: (acc[q.type] || 0) + 1 }),
    { mcq: 0, short: 0, long: 0 },
  );
  const suggestedMode = questions.length === 0 ? 'paper' : 'online';
  return {
    questions,
    summary,
    preamble: preamble.slice(0, 12).join('\n'),
    suggestedMode,
    warnings: questions.length === 0
      ? ['No numbered questions could be found. Add questions manually, or run it as a paper exam (the PDF is still shown to students).']
      : [],
  };
}

/** A page with less than this much embedded text is treated as scanned. */
const MIN_TEXT_CHARS_PER_PAGE = 40;

export async function analyzePdf(buffer, { ocr = true } = {}) {
  let { lines, pages } = await pdfToLines(buffer);
  const textChars = lines.reduce((n, l) => n + l.text.length, 0);
  let source = 'text';
  let ocrInfo = null;
  if (ocr && textChars < MIN_TEXT_CHARS_PER_PAGE * Math.max(1, pages)) {
    const task = openPdf(buffer);
    try {
      const doc = await task.promise;
      ocrInfo = await ocrDocument(doc);
      if (ocrInfo.lines.length) {
        lines = ocrInfo.lines;
        source = 'ocr';
      }
    } catch (e) {
      console.error('OCR failed:', e.message);
    } finally {
      await task.destroy();
    }
  }
  const result = detectQuestions(lines);
  if (source === 'ocr') {
    result.warnings.unshift(`This PDF is a scanned image, so its text was read with OCR (${ocrInfo.confidence}% confidence${ocrInfo.pagesRead < pages ? `, first ${ocrInfo.pagesRead} of ${pages} pages` : ''}). Check the wording, especially numbers and symbols.`);
  } else if (lines.length === 0) {
    result.warnings = ['No text could be read from this PDF. Add questions manually or run it as a paper exam.'];
  }
  return { ...result, pages, source, ocr_confidence: ocrInfo?.confidence ?? null };
}
