import { quizDeck, quizTopics, quizQuestion } from '../src/education/quiz.js';
import { quizMark, quizReview, quizSeconds } from '../src/education/scoring.js';
import { renderSVG } from '../src/render/svg.js';
import { toolText } from './tools.js';

export function quizTool({ root, download }) {
  const get = id => root.querySelector('#' + id);
  const storageKey = 'ecg.review.v1';
  let history = {};
  try { history = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { /* session only */ }
  let questions, results, index, immediate, typed, deadline, timer;
  const answer = q => q.fields.map(f => `${f.prompt}: ${f.answers[0]}`).join(' · ');
  function paper(q) {
    const options = { header:false, footer:false, title:'Practice ECG', measurements:false };
    if (!q.reference) return renderSVG(q.ecg,options);
    const strip = { ...options, layout:'strip', stripLeads:['II','V2','V5'] };
    return `<b>Clean reference</b>${renderSVG(q.reference,strip)}<b>Recorded signal · identify the simulated change</b>${renderSVG(q.ecg,strip)}`;
  }
  function setup() {
    clearInterval(timer);
    root.innerHTML = `<h3>Practice or take an exam</h3><div class="toolrow">
      <label>Topic <select id="topic">${['Mixed', ...quizTopics].map(s => `<option>${s}</option>`).join('')}</select></label>
      <label>Level <select id="level"><option>Foundation</option><option>Advanced</option></select></label>
      <label>Answers <select id="format"><option>Multiple choice</option><option>Free text</option></select></label>
      <label>Feedback <select id="feedback"><option>Immediate</option><option>End of exam</option></select></label>
      <label>Questions <input type="number" id="questionCount" min="1" max="30" value="5"></label>
      <label>Minutes (0 = untimed) <input type="number" id="minutes" min="0" max="180" value="0"></label>
      <button class="primary" id="startQuiz">Start</button></div>
      <p>Due cards come first, followed by unseen cases. Missed cards return after 10 minutes; correct answers double the interval from 1 day to 30 days. Review dates stay in this browser when storage is available.</p>
      <div class="toolrow"><span>${Object.values(history).filter(h => h.due <= Date.now()).length} cards due across all topics</span><button id="resetReview">Reset review history</button></div>
      <p>Free text uses short names or common abbreviations. For numerical answers enter numbers only. Full interpretation uses a structured seven-part answer.</p>`;
    get('resetReview').onclick = () => {
      history = {};
      try { localStorage.removeItem(storageKey); } catch { /* unavailable */ }
      setup();
    };
    get('startQuiz').onclick = () => {
      for (const input of root.querySelectorAll('input')) {
        input.required = true;
        if (!input.reportValidity()) return;
      }
      const advanced = get('level').selectedIndex === 1;
      typed = get('format').selectedIndex === 1;
      immediate = get('feedback').selectedIndex === 0;
      const minutes = +get('minutes').value;
      questions = quizDeck(get('topic').value, advanced, +get('questionCount').value, history, Date.now()).map(c => quizQuestion(c, advanced));
      begin(minutes);
    };
  }
  function begin(minutes) {
    results = []; index = 0;
    deadline = minutes ? Date.now() + minutes * 60000 : null;
    show();
    if (deadline) timer = setInterval(tick, 250);
  }
  function tick() {
    const seconds = quizSeconds(deadline, Date.now());
    if (seconds === 0) { finish(true); return false; }
    get('remaining').textContent = seconds === null ? 'Untimed' : `${seconds} s remaining`;
    return true;
  }
  function record(q, values) {
    const marks = quizMark(q.fields, values);
    const correct = marks.every(Boolean);
    results.push({ values, marks, correct });
    history[q.card.key] = quizReview(history[q.card.key], correct, Date.now());
    try { localStorage.setItem(storageKey, JSON.stringify(history)); } catch { /* session only */ }
  }
  function show() {
    const q = questions[index];
    root.innerHTML = `<div class="toolrow"><b>Question ${index + 1} / ${questions.length}</b><span id="remaining"></span>25 mm/s · 10 mm/mV
      <button id="printQuestions">Save printable exam</button><button id="endQuiz">End &amp; mark</button></div>
      <div class="sheet">${paper(q)}</div>
      <form id="responses" class="toolrow">${q.fields.map(f => `<label>${f.prompt} ${typed ? '<input type="text" maxlength="100">' :
        `<select><option value="">Choose…</option>${f.options.map(s => `<option>${s}</option>`).join('')}</select>`}</label>`).join('')}
      <button class="primary" id="submitQuiz">Submit</button></form><div id="outcome"></div>`;
    tick();
    get('printQuestions').onclick = () => printable(false);
    get('endQuiz').onclick = () => finish(false);
    get('responses').onsubmit = e => {
      e.preventDefault();
      if (!tick() || results.length > index) return;
      const fields = [...root.querySelectorAll('#responses input,#responses select')];
      record(q, fields.map(el => el.value));
      const next = () => ++index === questions.length ? finish(false) : show();
      if (!immediate) return next();
      fields.forEach(el => { el.disabled = true; });
      get('submitQuiz').disabled = true;
      get('outcome').innerHTML = `<p>${feedback(q, results[index])}</p><button id="nextQuiz">Continue</button>`;
      get('nextQuiz').onclick = next;
    };
  }
  function feedback(q, r) {
    return `<b>${r.correct ? 'Correct' : 'Review'} · ${r.marks.filter(Boolean).length}/${r.marks.length}</b>
      <p>Your response: ${r.values.map(v => toolText(v || '—')).join(' · ')}</p><p>${answer(q)}</p>${toolText(q.explanation)}`;
  }
  function finish(expired) {
    clearInterval(timer);
    while (results.length < questions.length) {
      const q = questions[results.length];
      record(q, q.fields.map(() => ''));
    }
    const score = results.filter(r => r.correct).length;
    const marks = results.flatMap(r => r.marks);
    root.innerHTML = `<h3>${expired ? 'Time expired · ' : ''}Score ${score}/${results.length} (${Math.round(100 * score / results.length)}%) · ${marks.filter(Boolean).length}/${marks.length} fields</h3>
      <div class="toolrow"><button id="retryQuiz" ${score === results.length ? 'disabled' : ''}>Retry missed cases</button>
      <button id="newQuiz">New quiz</button><button id="printQuestions">Save printable exam</button><button id="printKey">Save answer key</button></div>
      ${questions.map((q,i) => `<details><summary>${i + 1}. ${q.card.topic} · ${results[i].correct ? 'Correct' : 'Review'}</summary>
        <div class="sheet">${paper(q)}</div>${feedback(q, results[i])}</details>`).join('')}`;
    get('retryQuiz').onclick = () => { questions = questions.filter((q,i) => !results[i].correct); begin(0); };
    get('newQuiz').onclick = setup;
    get('printQuestions').onclick = () => printable(false);
    get('printKey').onclick = () => printable(true);
  }
  function printable(key) {
    const title = key ? 'Answer key' : 'Practice exam';
    const html = `<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{font:14px sans-serif}svg{width:100%;height:auto}article{break-after:page}article:last-child{break-after:auto}</style>
      <h1>${title} · Synthetic ECGs</h1>25 mm/s · 10 mm/mV · Measure using grid squares.` + questions.map((q,i) =>
      `<article><h2>Case ${i + 1}</h2>${key ? answer(q) + '<p>' + toolText(q.explanation) + '</p>' :
        paper(q) + q.fields.map(f => `<p>${f.prompt}: ${typed ? '_________________' : f.options.join(' / ')}</p>`).join('')}</article>`).join('');
    download(key ? 'answer-key.html' : 'exam.html', new Blob([html], { type: 'text/html' }));
  }
  setup();
  return () => clearInterval(timer);
}
