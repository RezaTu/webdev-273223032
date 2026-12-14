import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { initializeDatabase } from '../src/data/database.js';
import {
  AI_SUGGESTION_UNAVAILABLE,
  fallbackSuggestion,
  suggestStudyPlan,
} from '../src/services/studyPlanSuggest.js';

test('AC-7 model returns normal output through the injected fake client', async () => {
  const database = initializeDatabase(':memory:');
  try {
    const fakeClient = {
      async generateContent() {
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              candidates: [{
                content: {
                  parts: [{
                    text: JSON.stringify({
                      title: 'Dynamic Programming Practice',
                      topics: ['Recurrence setup', 'Memoization', 'Practice problems'],
                    }),
                  }],
                },
              }],
            };
          },
        };
      },
    };

    const result = await suggestStudyPlan(
      database,
      1,
      1,
      {
        courseName: 'CS301',
        topic: 'Practice dynamic programming',
        durationMinutes: 60,
      },
      { apiKey: 'test-only-key', client: fakeClient },
    );

    assert.deepEqual(result, {
      suggestion: {
        title: 'Dynamic Programming Practice',
        topics: ['Recurrence setup', 'Memoization', 'Practice problems'],
      },
      message: null,
    });
  } finally {
    database.close();
  }
});

test('AC-7 model timeout has a deterministic fallback', async () => {
  const database = initializeDatabase(':memory:');
  try {
    const fakeClient = {
      generateContent(_prompt, { signal }) {
        return new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('Aborted')), {
            once: true,
          });
        });
      },
    };

    const result = await suggestStudyPlan(
      database,
      1,
      1,
      {
        courseName: 'CS301',
        topic: 'Graph algorithms',
        durationMinutes: 45,
      },
      { apiKey: 'test-only-key', client: fakeClient, timeoutMs: 10 },
    );

    assert.deepEqual(result, fallbackSuggestion());
  } finally {
    database.close();
  }
});

test('AC-7 missing API key is a clean fallback without calling a client', async () => {
  const database = initializeDatabase(':memory:');
  const previousKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    let called = false;
    const fakeClient = {
      async generateContent() {
        called = true;
      },
    };

    const result = await suggestStudyPlan(
      database,
      1,
      1,
      {
        courseName: 'CS301',
        topic: 'Algorithms',
        durationMinutes: 60,
      },
      { apiKey: '', client: fakeClient },
    );

    assert.equal(called, false);
    assert.equal(result.message, AI_SUGGESTION_UNAVAILABLE);
  } finally {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    database.close();
  }
});

test('AC-7 provider errors and HTTP 429 return the non-blocking fallback', async () => {
  const database = initializeDatabase(':memory:');
  try {
    for (const response of [
      { ok: false, status: 429, async json() { return {}; } },
      { ok: false, status: 503, async json() { return {}; } },
    ]) {
      const result = await suggestStudyPlan(
        database,
        1,
        1,
        {
          courseName: 'CS301',
          topic: 'Exam review',
          durationMinutes: 60,
        },
        {
          apiKey: 'test-only-key',
          client: { async generateContent() { return response; } },
        },
      );
      assert.deepEqual(result, fallbackSuggestion());
    }

    const failedResult = await suggestStudyPlan(
      database,
      1,
      1,
      {
        courseName: 'CS301',
        topic: 'Exam review',
        durationMinutes: 60,
      },
      {
        apiKey: 'test-only-key',
        client: {
          async generateContent() {
            throw new Error('Provider unavailable');
          },
        },
      },
    );
    assert.deepEqual(failedResult, fallbackSuggestion());
  } finally {
    database.close();
  }
});

test('AC-7 group UI includes the AI trigger and fallback notice', () => {
  const html = readFileSync(new URL('../src/views/group.html', import.meta.url), 'utf8');
  assert.match(html, /study-plan-form/);
  assert.match(html, /study-plan-suggestion/);
  assert.match(html, /AI suggestion unavailable—enter session details manually/);
  assert.match(html, /session-agenda-form/);
});
