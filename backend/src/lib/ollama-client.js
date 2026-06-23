const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.1:8b';
const OLLAMA_TIMEOUT_MS = parseInt(process.env.OLLAMA_TIMEOUT_MS || '60000', 10);

/**
 * Multi-turn chat with Ollama. Returns assistant message text or null on failure.
 */
async function ollamaChatMessages(messages, options = {}) {
  const { jsonFormat = false, timeoutMs = OLLAMA_TIMEOUT_MS } = options;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const body = {
      model: OLLAMA_MODEL,
      stream: false,
      messages
    };
    if (jsonFormat) {
      body.format = 'json';
    }

    const response = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      console.warn(`[OLLAMA] HTTP ${response.status}: ${response.statusText}`);
      return null;
    }

    const data = await response.json();
    return data?.message?.content?.trim() || null;
  } catch (error) {
    console.warn(`[OLLAMA] Request failed: ${error.message}`);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Single system + user turn (used by reflection engine with JSON output).
 */
async function ollamaChat(systemPrompt, userPrompt) {
  return ollamaChatMessages(
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ],
    { jsonFormat: true }
  );
}

async function ollamaHealthCheck() {
  try {
    const response = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(3000) });
    return response.ok;
  } catch {
    return false;
  }
}

module.exports = { ollamaChat, ollamaChatMessages, ollamaHealthCheck, OLLAMA_URL, OLLAMA_MODEL };
