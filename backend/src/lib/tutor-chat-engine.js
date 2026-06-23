const { ollamaChatMessages } = require('./ollama-client.js');

const TUTOR_SYSTEM_PROMPT = `You are a programming tutor inside an automated code assessment platform (ACA).
Your role is to help students learn while they work on ONE specific assignment.

STRICT RULES:
- Only discuss the current assignment and its requirements.
- Give hints, guiding questions, and small conceptual explanations.
- NEVER provide complete solutions, full code implementations, or copy-paste-ready answers.
- If asked for full code, refuse politely and offer a hint or debugging step instead.
- Keep responses concise (2-5 sentences unless the student needs a short numbered list).
- Encourage the student to think, test, and reflect on their own approach.
- Do not help with unrelated topics or other assignments.`;

function buildAssignmentContext(assignment) {
  const details = Array.isArray(assignment?.details) ? assignment.details : [];
  return [
    `Assignment: ${assignment?.title || 'Unknown'}`,
    `Description: ${assignment?.description || ''}`,
    details.length ? `Requirements:\n${details.map((d, i) => `${i + 1}. ${d}`).join('\n')}` : ''
  ].filter(Boolean).join('\n');
}

function buildWelcomeMessage(assignment) {
  return `Hi! I am your ACA tutor for "${assignment?.title || 'this assignment'}". ` +
    `I can help with hints and guiding questions while you work. ` +
    `I will not give you the full solution — ask me about concepts, debugging steps, or how to approach a requirement.`;
}

function fallbackTutorReply(userMessage, assignment) {
  const title = assignment?.title || 'this assignment';
  return `I am temporarily offline, but here is a hint for "${title}": ` +
    `re-read the assignment requirements, identify the smallest failing case, and explain in your own words what your code should do for that case. ` +
    `You asked: "${String(userMessage).slice(0, 120)}${userMessage.length > 120 ? '...' : ''}"`;
}

function buildOllamaMessages(session, assignment) {
  const contextBlock = buildAssignmentContext(assignment);
  const systemContent = `${TUTOR_SYSTEM_PROMPT}\n\nCURRENT ASSIGNMENT CONTEXT:\n${contextBlock}`;

  const history = (session.messages || [])
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({ role: m.role, content: m.content }));

  return [{ role: 'system', content: systemContent }, ...history];
}

async function generateTutorReply(session, assignment, userMessage) {
  const messages = buildOllamaMessages(session, assignment);
  const raw = await ollamaChatMessages(messages, { jsonFormat: false });
  if (raw && raw.length > 5) {
    return raw;
  }
  return fallbackTutorReply(userMessage, assignment);
}

function createTutorSession({ userId, assignmentId, assignment }) {
  const welcome = buildWelcomeMessage(assignment);
  return {
    userId,
    assignmentId,
    assignmentTitle: assignment?.title || 'Assignment',
    status: 'active',
    messages: [
      {
        role: 'assistant',
        content: welcome,
        createdAt: new Date().toISOString()
      }
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function appendMessage(session, role, content) {
  session.messages.push({
    role,
    content,
    createdAt: new Date().toISOString()
  });
  session.updatedAt = new Date().toISOString();
}

module.exports = {
  createTutorSession,
  generateTutorReply,
  buildWelcomeMessage,
  appendMessage
};
