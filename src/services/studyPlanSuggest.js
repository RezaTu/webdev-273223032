import { findGroup } from '../data/membershipData.js';

export const AI_SUGGESTION_UNAVAILABLE =
  'AI suggestion unavailable—enter session details manually';

export function createGeminiClient(apiKey, fetchImpl = globalThis.fetch) {
  return {
    async generateContent(prompt, { signal }) {
      return fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
            },
          }),
          signal,
        },
      );
    },
  };
}

export async function suggestStudyPlan(database, userId, groupId, input, options = {}) {
  const group = findGroup(database, groupId);
  if (!group) {
    const error = new Error('Group not found.');
    error.statusCode = 404;
    throw error;
  }
  if (group.owner_id !== userId) {
    const error = new Error('Only the group owner can request an AI suggestion.');
    error.statusCode = 403;
    throw error;
  }

  const validated = validateSuggestionInput(input);
  if (!validated) {
    const error = new Error('Course name, topic, and duration are required.');
    error.statusCode = 400;
    throw error;
  }

  const apiKey = options.apiKey ?? process.env.GEMINI_API_KEY;
  if (!apiKey) return fallbackSuggestion();

  const client = options.client ?? createGeminiClient(apiKey, options.fetchImpl);
  const timeoutMs = options.timeoutMs ?? 5000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let timedOut = false;
    const timeout = new Promise((resolve, reject) => {
      controller.signal.addEventListener('abort', () => {
        timedOut = true;
        reject(new Error('Request timeout'));
      }, { once: true });
    });
    const response = await Promise.race([
      client.generateContent(buildPrompt(validated), { signal: controller.signal }),
      timeout,
    ]);
    if (timedOut) return fallbackSuggestion();
    if (!response
      || response.ok === false
      || response.status === 429
      || (Number.isInteger(response.status) && response.status >= 500)) {
      return fallbackSuggestion();
    }

    const payload = await response.json();
    const text = payload?.candidates?.[0]?.content?.parts
      ?.map((part) => part?.text ?? '')
      .join('')
      .trim();
    const parsed = text ? parseJsonObject(text) : null;
    if (!validSuggestion(parsed)) return fallbackSuggestion();

    return {
      suggestion: {
        title: parsed.title,
        topics: parsed.topics.map((topic) => topic.trim()),
      },
      message: null,
    };
  } catch {
    return fallbackSuggestion();
  } finally {
    clearTimeout(timer);
  }
}

function validateSuggestionInput(input) {
  const courseName = typeof input?.courseName === 'string'
    ? input.courseName.trim()
    : '';
  const topic = typeof input?.topic === 'string' ? input.topic.trim() : '';
  const duration = Number(input?.durationMinutes);
  if (!courseName || courseName.length > 100
    || !topic || topic.length > 500
    || !Number.isInteger(duration) || duration < 5 || duration > 480) {
    return null;
  }
  return { courseName, topic, durationMinutes: duration };
}

function buildPrompt(input) {
  return [
    'Create a concise study session agenda as JSON.',
    `Course: ${input.courseName}`,
    `Group topic or description: ${input.topic}`,
    `Session duration: ${input.durationMinutes} minutes`,
    'Return only valid JSON with "title" (one short string) and',
    '"topics" (exactly 3 short strings). Do not include personal data.',
  ].join('\n');
}

function parseJsonObject(text) {
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function validSuggestion(value) {
  return value
    && typeof value.title === 'string'
    && value.title.trim().length > 0
    && value.title.length <= 200
    && Array.isArray(value.topics)
    && value.topics.length === 3
    && value.topics.every((topic) =>
      typeof topic === 'string'
      && topic.trim().length > 0
      && topic.length <= 200);
}

export function fallbackSuggestion() {
  return { suggestion: null, message: AI_SUGGESTION_UNAVAILABLE };
}
