const { ollamaChat } = require('./ollama-client.js');

const MIN_ANSWER_LENGTH = 40;

const ATTEMPT1_FIXED = [
  { questionKey: 'learnedText', label: 'What did you learn from this exercise?' },
  { questionKey: 'difficultiesText', label: 'What difficulties did you encounter while solving the task?' }
];

const ATTEMPT2_FIXED_BEFORE_AI = [
  {
    questionKey: 'revisionChangeText',
    label: 'What did you change after feedback and reflection, and why should that improve your solution?'
  },
  {
    questionKey: 'revisionUnderstandText',
    label: 'Compared to your first submission, what do you understand better now—and what is still unclear?'
  }
];

const ATTEMPT2_FIXED_AFTER_AI = {
  questionKey: 'revisionNextIterationText',
  label: 'If you had one more iteration, what would you still change and why?'
};

function parseJsonFromResponse(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

function buildContextPayload(assignment, result, attemptNumber, priorReflection, steps) {
  return {
    assignmentTitle: assignment?.title || 'Assignment',
    assignmentDescription: assignment?.description || '',
    assignmentDetails: Array.isArray(assignment?.details) ? assignment.details : [],
    score: result?.score ?? null,
    passedTests: result?.passedTests ?? null,
    totalTests: result?.totalTests ?? null,
    feedback: result?.feedback || 'No detailed feedback available.',
    attemptNumber,
    priorReflection: priorReflection
      ? {
          learnedText: priorReflection.learnedText,
          difficultiesText: priorReflection.difficultiesText,
          aiToolUsage: priorReflection.aiToolUsage
        }
      : null,
    previousAnswers: (steps || []).map((s) => ({
      question: s.question,
      answer: s.answer,
      source: s.source
    }))
  };
}

function fallbackFollowUpQuestion(ctx) {
  const feedback = ctx.feedback || '';
  const failedMatch = feedback.match(/test_[\w]+/);
  const testName = failedMatch ? failedMatch[0] : 'the failing test';
  const hasFailures = ctx.totalTests != null && ctx.passedTests != null && ctx.passedTests < ctx.totalTests;

  if (hasFailures) {
    return {
      question: `Your submission passed ${ctx.passedTests}/${ctx.totalTests} tests. What do you think caused ${testName} to fail, and what specific change would you make in your code?`,
      targetsConcept: testName,
      rationale: 'Fallback tied to test feedback (AI unavailable)'
    };
  }

  const detail = ctx.assignmentDetails[0] || ctx.assignmentDescription;
  return {
    question: `For "${ctx.assignmentTitle}": which requirement (${detail}) was hardest to implement, and how did you verify your solution met it?`,
    targetsConcept: ctx.assignmentTitle,
    rationale: 'Fallback assignment-specific question (AI unavailable)'
  };
}

function fallbackProbeQuestion(ctx, priorQuestion) {
  return {
    question: `Your previous answer was quite general. Please explain concretely how it relates to this assignment requirement or test result: ${ctx.feedback?.split('\n')[0] || ctx.assignmentTitle}`,
    targetsConcept: 'specificity',
    rationale: 'Fallback probe (AI unavailable)'
  };
}

async function generateFollowUpQuestion(ctx, purpose = 'followup') {
  const systemPrompt = `You generate reflection follow-up questions for programming students.
Return JSON only with keys: question (string), targetsConcept (string), rationale (string).
Rules:
- Reference a specific assignment requirement OR a failed test from the feedback.
- If the student claimed no difficulties but tests failed, challenge that directly.
- No generic questions like "tell me more" or "anything else".
- One question only, max 2 sentences.`;

  const userPrompt =
    purpose === 'probe'
      ? `Generate a PROBE question because the student's answer was too vague.

Context:
${JSON.stringify(ctx, null, 2)}

Ask them to be specific about the assignment or failing tests.`
      : `Generate the next reflection follow-up question.

Context:
${JSON.stringify(ctx, null, 2)}`;

  const raw = await ollamaChat(systemPrompt, userPrompt);
  const parsed = parseJsonFromResponse(raw);
  if (parsed?.question && String(parsed.question).trim().length > 10) {
    return {
      question: String(parsed.question).trim(),
      targetsConcept: String(parsed.targetsConcept || '').trim(),
      rationale: String(parsed.rationale || '').trim()
    };
  }

  return purpose === 'probe' ? fallbackProbeQuestion(ctx) : fallbackFollowUpQuestion(ctx);
}

function heuristicQualityCheck(ctx, answer) {
  const text = String(answer || '').trim();
  const flags = [];
  let specificEnough = text.length >= MIN_ANSWER_LENGTH;

  const vaguePatterns = /^(no|none|nothing|n\/a|idk|don't know|no difficulties|no difficulty)/i;
  if (vaguePatterns.test(text)) {
    specificEnough = false;
    flags.push('shallow');
  }

  const difficultiesStep = ctx.previousAnswers.find((a) =>
    /difficult/i.test(a.question) || a.source === 'fixed' && ctx.previousAnswers.indexOf(a) === 1
  );
  const claimedNoDifficulty = difficultiesStep && vaguePatterns.test(String(difficultiesStep.answer || '').trim());
  const hasTestFailures = ctx.totalTests != null && ctx.passedTests != null && ctx.passedTests < ctx.totalTests;

  if (claimedNoDifficulty && hasTestFailures) {
    flags.push('contradiction');
    specificEnough = false;
  }

  const assignmentTokens = [
    ...ctx.assignmentDetails,
    ctx.assignmentTitle,
    ctx.assignmentDescription
  ]
    .join(' ')
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 4);

  const answerLower = text.toLowerCase();
  const mentionsAssignment = assignmentTokens.some((token) => answerLower.includes(token));
  if (!mentionsAssignment && hasTestFailures) {
    const mentionsTest = /test|fail|error|assert|bug|fix|code/i.test(text);
    if (!mentionsTest) {
      specificEnough = false;
      if (!flags.includes('shallow')) flags.push('shallow');
    }
  }

  return {
    specificEnough,
    qualityFlags: flags,
    reason: specificEnough ? '' : 'Answer should mention concrete assignment concepts or test failures.'
  };
}

async function validateAnswerQuality(ctx, question, answer) {
  const heuristic = heuristicQualityCheck(ctx, answer);
  if (heuristic.specificEnough) {
    return { ...heuristic, source: 'heuristic' };
  }

  const systemPrompt = `You evaluate student reflection answers. Return JSON only:
{ "specificEnough": boolean, "qualityFlags": string[], "reason": string }
qualityFlags may include: shallow, contradiction, off_topic.
specificEnough is false if the answer is generic, contradicts prior answers, or ignores test failures.`;

  const userPrompt = `Context:
${JSON.stringify(ctx, null, 2)}

Question: ${question}
Answer: ${answer}

Evaluate whether this answer is specific enough.`;

  const raw = await ollamaChat(systemPrompt, userPrompt);
  const parsed = parseJsonFromResponse(raw);
  if (parsed && typeof parsed.specificEnough === 'boolean') {
    return {
      specificEnough: parsed.specificEnough,
      qualityFlags: Array.isArray(parsed.qualityFlags) ? parsed.qualityFlags : heuristic.qualityFlags,
      reason: String(parsed.reason || heuristic.reason),
      source: 'ai'
    };
  }

  return { ...heuristic, source: 'heuristic_fallback' };
}

function getFixedQuestions(attemptNumber) {
  return attemptNumber >= 2 ? [...ATTEMPT2_FIXED_BEFORE_AI] : [...ATTEMPT1_FIXED];
}

function getTotalQuestionSteps(attemptNumber) {
  // fixed before AI + 1 AI (+ possible probe) + terminal phase
  const fixedBefore = getFixedQuestions(attemptNumber).length;
  return attemptNumber >= 2 ? fixedBefore + 2 + 1 : fixedBefore + 2; // +AI +likert phase counted separately
}

function getAnswerByKey(steps, key) {
  const step = steps.find((s) => s.questionKey === key);
  return step?.answer || '';
}

function createSession({ submissionId, assignmentId, userId, attemptNumber, assignment, result, priorReflection }) {
  const fixed = getFixedQuestions(attemptNumber);
  return {
    submissionId,
    assignmentId,
    userId,
    attemptNumber,
    status: 'in_progress',
    phase: 'question',
    currentStepIndex: 0,
    aiFollowUpCount: 0,
    probeUsed: false,
    qualityFlags: [],
    steps: [],
    context: {
      assignment,
      result,
      priorReflection
    },
    pendingQuestion: {
      questionKey: fixed[0].questionKey,
      question: fixed[0].label,
      source: 'fixed',
      stepIndex: 0
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function getProgress(session) {
  const fixedCount = getFixedQuestions(session.attemptNumber).length;
  const aiSteps = session.steps.filter((s) => s.source === 'ai').length;
  const terminal = session.phase === 'likert' || session.phase === 'final_fixed' ? 1 : 0;
  const current = session.steps.length + 1 + terminal;
  const total = fixedCount + 2 + (session.attemptNumber >= 2 ? 1 : 0); // up to 2 AI + terminal
  return { current: Math.min(current, total), total };
}

async function processAnswer(session, answerText) {
  const text = String(answerText || '').trim();
  if (!text) {
    return { error: 'Answer is required.' };
  }

  const pending = session.pendingQuestion;
  if (!pending) {
    return { error: 'No pending question in this session.' };
  }

  session.steps.push({
    questionKey: pending.questionKey,
    question: pending.question,
    source: pending.source,
    answer: text,
    stepIndex: pending.stepIndex,
    aiMeta: pending.aiMeta || null,
    answeredAt: new Date().toISOString()
  });

  session.updatedAt = new Date().toISOString();
  session.pendingQuestion = null;

  // Attempt 2: terminal fixed question answered — ready to finish
  if (session.attemptNumber >= 2 && pending.questionKey === ATTEMPT2_FIXED_AFTER_AI.questionKey) {
    session.phase = 'complete';
    return {
      session,
      phase: 'complete',
      progress: getProgress(session)
    };
  }

  const { assignment, result, priorReflection } = session.context;
  const ctx = buildContextPayload(assignment, result, session.attemptNumber, priorReflection, session.steps);
  const fixed = getFixedQuestions(session.attemptNumber);
  const answeredFixed = session.steps.filter((s) => s.source === 'fixed').length;

  // Still in fixed questions before AI
  if (answeredFixed < fixed.length) {
    const next = fixed[answeredFixed];
    session.pendingQuestion = {
      questionKey: next.questionKey,
      question: next.label,
      source: 'fixed',
      stepIndex: session.steps.length
    };
    return {
      session,
      phase: 'question',
      step: session.pendingQuestion,
      progress: getProgress(session)
    };
  }

  // Need first AI follow-up
  const aiSteps = session.steps.filter((s) => s.source === 'ai');
  if (aiSteps.length === 0) {
    const generated = await generateFollowUpQuestion(ctx, 'followup');
    session.aiFollowUpCount += 1;
    session.pendingQuestion = {
      questionKey: `ai_followup_${session.aiFollowUpCount}`,
      question: generated.question,
      source: 'ai',
      stepIndex: session.steps.length,
      aiMeta: generated
    };
    return {
      session,
      phase: 'question',
      step: session.pendingQuestion,
      progress: getProgress(session)
    };
  }

  // Just answered an AI question — validate quality
  const lastAi = aiSteps[aiSteps.length - 1];
  const isProbeStep = lastAi.questionKey.includes('probe');

  if (!isProbeStep && !session.probeUsed) {
    const quality = await validateAnswerQuality(ctx, lastAi.question, text);
    session.qualityFlags = [...new Set([...session.qualityFlags, ...quality.qualityFlags])];

    if (!quality.specificEnough) {
      session.probeUsed = true;
      const probe = await generateFollowUpQuestion(ctx, 'probe');
      session.aiFollowUpCount += 1;
      session.pendingQuestion = {
        questionKey: `ai_probe_${session.aiFollowUpCount}`,
        question: probe.question,
        source: 'ai',
        stepIndex: session.steps.length,
        aiMeta: { ...probe, probeReason: quality.reason }
      };
      return {
        session,
        phase: 'question',
        step: session.pendingQuestion,
        progress: getProgress(session),
        qualityWarning: quality.reason
      };
    }
  }

  // Move to terminal phase
  if (session.attemptNumber >= 2) {
    session.phase = 'final_fixed';
    session.pendingQuestion = {
      questionKey: ATTEMPT2_FIXED_AFTER_AI.questionKey,
      question: ATTEMPT2_FIXED_AFTER_AI.label,
      source: 'fixed',
      stepIndex: session.steps.length
    };
    return {
      session,
      phase: 'final_fixed',
      step: session.pendingQuestion,
      progress: getProgress(session)
    };
  }

  session.phase = 'likert';
  return {
    session,
    phase: 'likert',
    progress: getProgress(session)
  };
}

function buildReflectionRecord(session, likertData = {}) {
  const steps = session.steps;
  const isSecond = session.attemptNumber >= 2;

  const reflection = {
    submissionId: session.submissionId,
    assignmentId: session.assignmentId,
    userId: session.userId,
    reflectionAttempt: isSecond ? 2 : 1,
    learnedText: isSecond ? '' : getAnswerByKey(steps, 'learnedText'),
    difficultiesText: isSecond ? '' : getAnswerByKey(steps, 'difficultiesText'),
    wroteCodeMyself: isSecond ? null : (likertData.wroteCodeMyself != null ? parseInt(likertData.wroteCodeMyself, 10) : null),
    aiToolUsage: isSecond ? null : (likertData.aiToolUsage || null),
    understoodGeneratedCode: isSecond ? null : (likertData.understoodGeneratedCode != null ? parseInt(likertData.understoodGeneratedCode, 10) : null),
    ownVsExternalPercent: isSecond ? null : (likertData.ownVsExternalPercent != null ? parseInt(likertData.ownVsExternalPercent, 10) : null),
    reflectedOnApproach: isSecond ? null : (likertData.reflectedOnApproach != null ? parseInt(likertData.reflectedOnApproach, 10) : null),
    revisionChangeText: isSecond ? getAnswerByKey(steps, 'revisionChangeText') : '',
    revisionUnderstandText: isSecond ? getAnswerByKey(steps, 'revisionUnderstandText') : '',
    revisionNextIterationText: isSecond ? getAnswerByKey(steps, 'revisionNextIterationText') : '',
    steps: steps.map((s) => ({
      questionKey: s.questionKey,
      question: s.question,
      answer: s.answer,
      source: s.source,
      aiMeta: s.aiMeta || undefined
    })),
    qualityFlags: session.qualityFlags || [],
    createdAt: new Date().toISOString()
  };

  return reflection;
}

module.exports = {
  createSession,
  processAnswer,
  buildReflectionRecord,
  getFixedQuestions,
  getProgress,
  ATTEMPT2_FIXED_AFTER_AI
};
