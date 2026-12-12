import { chat, list } from '@forge/llm';

// Pick the cheapest active model at runtime instead of hard-coding an ID that may be retired.
let cachedModel;
async function pickModel() {
  if (cachedModel) return cachedModel;
  const { models } = await list();
  const active = models.filter((m) => m.status === 'active');
  const rank = { haiku: 0, sonnet: 1, opus: 2 };
  active.sort((a, b) => (rank[a.class] ?? 9) - (rank[b.class] ?? 9));
  if (!active.length) throw new Error('No active Forge LLM model');
  cachedModel = active[0].model;
  return cachedModel;
}

export async function ask(system, user, { maxTokens = 300 } = {}) {
  const res = await chat({
    model: await pickModel(),
    temperature: 0,
    max_completion_tokens: maxTokens,
    messages: [
      { role: 'system', content: [{ type: 'text', text: system }] },
      { role: 'user', content: [{ type: 'text', text: user }] },
    ],
  });
  const content = res.choices?.[0]?.message?.content;
  return typeof content === 'string' ? content : (content || []).map((p) => p.text).join('');
}
