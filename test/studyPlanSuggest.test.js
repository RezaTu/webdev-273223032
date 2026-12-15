import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import {
  AI_SUGGESTION_UNAVAILABLE,
  createGeminiClient,
  fallbackSuggestion,
  suggestStudyPlan,
} from '../src/services/studyPlanSuggest.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../src/services/errors.js';
import { STUDENT, STUDENT2, closeTemplate, withApp, withDb } from './helpers.js';

after(closeTemplate);

const input = { courseName: 'CS301', topic: 'Practice dynamic programming', durationMinutes: 60 };
const geminiAnswer = (text) => ({
  ok: true,
  status: 200,
  json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
});
// A fake client: the tests never call the real model.
const fakeClient = (respond) => ({ generateContent: async (prompt, options) => respond(prompt, options) });
const good = JSON.stringify({
  title: 'Dynamic Programming Practice',
  topics: ['Recurrence setup', 'Memoization', 'Practice problems'],
});

test('AC-7 a good model answer is used, trimmed, as a suggestion', async () => {
  await withDb(async (db) => {
    let sentPrompt = '';
    const result = await suggestStudyPlan(db, STUDENT, 1, input, {
      apiKey: 'test-only-key',
      client: fakeClient((prompt) => { sentPrompt = prompt; return geminiAnswer(`Here you go:\n${good}\n`); }),
    });
    assert.deepEqual(result, {
      suggestion: {
        title: 'Dynamic Programming Practice',
        topics: ['Recurrence setup', 'Memoization', 'Practice problems'],
      },
      message: null,
    });
    assert.match(sentPrompt, /CS301/);
    assert.doesNotMatch(sentPrompt, /@/, 'no email address goes to the model');
  });
});

test('AC-7 without an API key the fallback comes back and no client is called', async () => {
  await withDb(async (db) => {
    let called = false;
    const saved = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const result = await suggestStudyPlan(db, STUDENT, 1, input, {
        client: fakeClient(() => { called = true; }),
      });
      assert.deepEqual(result, fallbackSuggestion());
      assert.equal(result.message, AI_SUGGESTION_UNAVAILABLE);
      assert.equal(called, false);
    } finally {
      if (saved !== undefined) process.env.GEMINI_API_KEY = saved;
    }
  });
});

test('AC-7 a model that never answers falls back after the timeout', async () => {
  await withDb(async (db) => {
    const started = Date.now();
    const result = await suggestStudyPlan(db, STUDENT, 1, input, {
      apiKey: 'k', timeoutMs: 30, client: fakeClient(() => new Promise(() => {})),
    });
    assert.deepEqual(result, fallbackSuggestion());
    assert.ok(Date.now() - started < 1000);
  });
});

test('AC-7 HTTP 429, a 5xx, a thrown error and nonsense answers all fall back', async () => {
  await withDb(async (db) => {
    const answers = [
      () => ({ ok: false, status: 429 }),
      () => ({ ok: false, status: 503 }),
      () => { throw new Error('network down'); },
      () => geminiAnswer('I cannot help with that.'),
      () => geminiAnswer(JSON.stringify({ title: 'Only two', topics: ['a', 'b'] })),
      () => geminiAnswer(JSON.stringify({ title: '', topics: ['a', 'b', 'c'] })),
      () => geminiAnswer(JSON.stringify({ title: 'x', topics: ['a', 'b', 'c'.repeat(201)] })),
      () => geminiAnswer(JSON.stringify({ title: 'x', topics: 'abc' })),
      () => geminiAnswer('null'),
      () => ({ ok: true, json: async () => ({ candidates: [] }) }),
    ];
    for (const answer of answers) {
      assert.deepEqual(
        await suggestStudyPlan(db, STUDENT, 1, input, { apiKey: 'k', client: fakeClient(answer) }),
        fallbackSuggestion(),
      );
    }
  });
});

test('AC-7 only the owner may ask, with valid input', async () => {
  await withDb(async (db) => {
    const options = { apiKey: 'k', client: fakeClient(() => geminiAnswer(good)) };
    await assert.rejects(suggestStudyPlan(db, STUDENT2, 1, input, options), ForbiddenError);
    await assert.rejects(suggestStudyPlan(db, STUDENT, 999, input, options), NotFoundError);
    for (const bad of [
      { ...input, courseName: '' }, { ...input, courseName: 'x'.repeat(101) }, { ...input, topic: 5 },
      { ...input, topic: 'x'.repeat(501) }, { ...input, durationMinutes: 2 }, { ...input, durationMinutes: 999 },
      { ...input, durationMinutes: 'an hour' }, null,
    ]) {
      await assert.rejects(suggestStudyPlan(db, STUDENT, 1, bad, options), ValidationError);
    }
  });
});

test('AC-7 the Gemini client sends the key in a header, never in the URL', async () => {
  let seen;
  const client = createGeminiClient('secret-key', async (url, init) => { seen = { url, init }; return { ok: true }; });
  await client.generateContent('prompt', { signal: undefined });
  assert.doesNotMatch(seen.url, /secret-key/);
  assert.match(seen.url, /models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(seen.init.headers['x-goog-api-key'], 'secret-key');
  assert.equal(JSON.parse(seen.init.body).contents[0].parts[0].text, 'prompt');
});

test('AC-7 the suggestion endpoint answers 200 with the fallback when no key is set, and 403 for a member', async () => {
  const saved = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    await withApp(async ({ app }) => {
      const res = await app.request('/api/groups/1/study-plan-suggestion', { method: 'POST', as: STUDENT, body: input });
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { suggestion: null, message: AI_SUGGESTION_UNAVAILABLE });
      const member = await app.request('/api/groups/1/study-plan-suggestion', { method: 'POST', as: STUDENT2, body: input });
      assert.equal(member.status, 403);
      const signedOut = await app.request('/api/groups/1/study-plan-suggestion', { method: 'POST', body: input });
      assert.equal(signedOut.status, 401);
    });
  } finally {
    if (saved !== undefined) process.env.GEMINI_API_KEY = saved;
  }
});

test('AC-7 without an injected client the real Gemini client is built, with MODEL_NAME when set', async () => {
  await withDb(async (db) => {
    const urls = [];
    const fetchImpl = async (url) => { urls.push(url); return geminiAnswer(good); };
    const saved = process.env.MODEL_NAME;
    try {
      delete process.env.MODEL_NAME;
      assert.ok((await suggestStudyPlan(db, STUDENT, 1, input, { apiKey: 'k', fetchImpl })).suggestion);
      process.env.MODEL_NAME = 'gemini-3.8-flash';
      assert.ok((await suggestStudyPlan(db, STUDENT, 1, input, { apiKey: 'k', fetchImpl })).suggestion);
    } finally {
      if (saved === undefined) delete process.env.MODEL_NAME; else process.env.MODEL_NAME = saved;
    }
    assert.match(urls[0], /models\/gemini-3\.5-flash-lite:generateContent/);
    assert.match(urls[1], /models\/gemini-3\.8-flash:generateContent/);
    assert.equal(typeof createGeminiClient('k').generateContent, 'function');
  });
});
