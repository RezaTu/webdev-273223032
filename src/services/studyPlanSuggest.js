import { findGroup } from '../data/groupData.js';
import { ForbiddenError, NotFoundError, ValidationError } from './errors.js';

export const AI_SUGGESTION_UNAVAILABLE =
  'AI suggestion unavailable—enter session details manually';

// The only place in the code base that names the model provider.
// Default model: gemini-3.5-flash-lite. Google retired gemini-2.5-flash on 2026-12-01 and routes
// its calls to this model, so naming it here keeps the code honest about what answers.
export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

export function createGeminiClient(apiKey, fetchImpl = globalThis.fetch, model = DEFAULT_MODEL) {
  return {
    async generateContent(prompt, { signal }) {
      return fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          // The key goes in a header, not the URL, so it never lands in a proxy or access log.
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json' },
          }),
          signal,
        },
      );
    },
  };
}

export function fallbackSuggestion() {
  return { suggestion: null, message: AI_SUGGESTION_UNAVAILABLE };
}

// Suggests a session agenda for a group owner. Whatever goes wrong with the model (no key,
// a timeout, a 429 or 5xx, an answer that is not the JSON we asked for) the owner gets the
// same fallback and types the agenda in. Nothing is saved here: the owner presses Save.
export async function suggestStudyPlan(db, userId, groupId, input, options = {}) {
  const group = await findGroup(db, groupId);
  if (!group) throw new NotFoundError('Group not found.');
  if (group.owner_id !== userId) {
    throw new ForbiddenError('Only the group owner can request an AI suggestion.');
  }
  const validated = validateSuggestionInput(input);
  if (!validated) {
    throw new ValidationError('Course name, topic, and duration are required.');
  }

  const apiKey = options.apiKey ?? process.env.GEMINI_API_KEY;
  if (!apiKey) return fallbackSuggestion();
  const client = options.client
    ?? createGeminiClient(apiKey, options.fetchImpl, process.env.MODEL_NAME || undefined);
  const signal = AbortSignal.timeout(options.timeoutMs ?? 5000);

  try {
    const response = await Promise.race([
      client.generateContent(buildPrompt(validated), { signal }),
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new Error('Model call timed out')), { once: true });
      }),
    ]);
    if (!response.ok) {
      // Status only: the prompt and the key never go to the log.
      console.error(`model call refused: HTTP ${response.status}`);
      return fallbackSuggestion();
    }
    const payload = await response.json();
    const text = payload.candidates[0].content.parts.map((part) => part.text).join('');
    const parsed = parseJsonObject(text);
    if (!validSuggestion(parsed)) return fallbackSuggestion();
    return {
      suggestion: { title: parsed.title.trim(), topics: parsed.topics.map((topic) => topic.trim()) },
      message: null,
    };
  } catch (error) {
    console.error(`model call failed: ${error.message}`);
    return fallbackSuggestion();
  }
}

function validateSuggestionInput(input) {
  const courseName = typeof input?.courseName === 'string' ? input.courseName.trim() : '';
  const topic = typeof input?.topic === 'string' ? input.topic.trim() : '';
  const duration = Number(input?.durationMinutes);
  const valid = courseName && courseName.length <= 100
    && topic && topic.length <= 500
    && Number.isInteger(duration) && duration >= 5 && duration <= 480;
  return valid ? { courseName, topic, durationMinutes: duration } : null;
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

// Models sometimes wrap the JSON in prose or a code fence: take the outermost object.
function parseJsonObject(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

function isShortText(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 200;
}

// The model's answer is checked before anybody sees it.
function validSuggestion(value) {
  return Boolean(value)
    && isShortText(value.title)
    && Array.isArray(value.topics)
    && value.topics.length === 3
    && value.topics.every(isShortText);
}
