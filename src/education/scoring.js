export function quizMark(fields, values) {
  const clean = s => s.trim().toLowerCase().replace(/[\s.-]+/g, '');
  return fields.map(({ answers, tolerance }, i) => {
    const text = values[i].trim();
    if (tolerance) return /^\d+(\.\d+)?$/.test(text) && Math.abs(+text - Number(answers[0])) <= tolerance;
    return answers.some(answer => clean(text) === clean(answer));
  });
}

export function quizReview(previous, correct, now) {
  const streak = correct ? (previous?.streak ?? 0) + 1 : 0;
  return { streak, due: now + (correct ? Math.min(30, 2 ** (streak - 1)) * 86400000 : 600000) };
}

export function quizSeconds(deadline, now) {
  return deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
}
