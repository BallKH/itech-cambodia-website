// iTech Cambodia — AI website assistant — orchestrator (V2)
// Pipeline: visitor query -> automatic TF-IDF search over the website
// index -> if nothing relevant, decline locally (no API call) -> else send
// ONLY the top few matching sections + recent conversation history to
// /api/assistant (a same-origin serverless proxy — the OpenAI key never
// reaches the browser, see api/assistant.js) -> stream the reply as it
// arrives, run whatever function call the model decided on, and remember
// the turn for the rest of this visitor session.

import { ASSISTANT_CONFIG } from "./assistant-config.js";
import { getIndex } from "./website-index.js";
import { search } from "./search.js";
import { buildContext, buildCandidates, isOutOfScope, isGreeting, GREETING_REPLIES } from "./knowledge.js";
import { runAction, actionFromSearchResult } from "./actions.js";
import { getHistory, pushTurn } from "./memory.js";
import { logger } from "./logger.js";

const OUT_OF_SCOPE_REPLY =
  "I can only help with questions about iTech Cambodia — our services, solutions, partners, or how to reach us. Try asking about cloud & data center, cybersecurity, networking, or SAP, for example.";

// Direct page commands ("go to partners", "open contact page", "take me
// home", or just "services") are handled locally and instantly — no
// search ranking or API call that could land on a same-named *section* of
// another page (e.g. the Home page's partners teaser) instead.
const PAGE_ALIASES = [
  { page: "index.html", name: "Home", words: ["home", "homepage", "home page", "main page", "start"] },
  { page: "about.html", name: "About Us", words: ["about", "about us", "who are you", "company"] },
  { page: "services.html", name: "Services", words: ["services", "service", "solutions"] },
  { page: "partners.html", name: "Partners", words: ["partners", "partner", "partner page", "brands", "vendors"] },
  { page: "customers.html", name: "Customers", words: ["customers", "customer", "clients", "client"] },
  { page: "contact.html", name: "Contact", words: ["contact", "contact us", "get a quote", "quote"] },
];
const NAV_VERB = /^(?:please\s+)?(?:go(?:\s+back)?\s+to|goto|open|show(?:\s+me)?|take\s+me(?:\s+(?:back\s+)?to)?|navigate\s+to|visit|bring\s+me\s+to|i\s+want\s+to\s+see|let'?s\s+see)\s+/;

export function matchPageCommand(query) {
  let q = query.toLowerCase().replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim();
  const hadVerb = NAV_VERB.test(q);
  q = q.replace(NAV_VERB, "").replace(/^(?:the|your|our)\s+/, "").replace(/\s+(?:page|section|tab)$/, "").trim();
  for (const entry of PAGE_ALIASES) {
    // A bare page word ("partners") counts; a longer sentence only counts
    // when it starts with a navigation verb ("go to partners").
    if (entry.words.includes(q) && (hadVerb || q.split(" ").length <= 2)) return entry;
  }
  return null;
}

function pickGreetingReply() {
  return GREETING_REPLIES[Math.floor(Math.random() * GREETING_REPLIES.length)];
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callAssistant(payload, { onDelta } = {}) {
  const { endpoint, streaming, fetchTimeoutMs, retryCount, retryDelayMs } = ASSISTANT_CONFIG.api;
  let lastErr;
  for (let attempt = 0; attempt <= retryCount; attempt += 1) {
    try {
      const res = await fetchWithTimeout(
        endpoint,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...payload, stream: streaming }),
        },
        fetchTimeoutMs
      );
      if (res.status === 429) {
        return { reply: "I'm getting a lot of questions right now — please try again in a moment.", action: null };
      }
      if (!res.ok) throw new Error(`assistant ${res.status}`);

      if (streaming && res.body) {
        return await consumeStream(res.body, onDelta);
      }
      const data = await res.json();
      onDelta?.(data.reply || "");
      return { reply: data.reply || "", action: data.action || null };
    } catch (err) {
      lastErr = err;
      logger.warn("assistant call failed", attempt, err?.message);
      if (attempt < retryCount) await sleep(retryDelayMs);
    }
  }
  throw lastErr;
}

async function consumeStream(body, onDelta) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let reply = "";
  let action = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop();

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload) continue;
      let evt;
      try {
        evt = JSON.parse(payload);
      } catch {
        continue;
      }
      if (evt.type === "delta" && evt.text) {
        reply += evt.text;
        onDelta?.(reply);
      } else if (evt.type === "tool" && evt.action) {
        action = evt.action;
      } else if (evt.type === "error") {
        throw new Error(evt.message || "stream error");
      }
    }
  }
  return { reply, action };
}

/**
 * @param {string} query
 * @param {{onDelta?: (partialReply: string) => void}} [opts] onDelta fires
 *   repeatedly with the growing reply text as it streams in.
 */
export async function ask(query, opts = {}) {
  const trimmed = (query || "").trim().slice(0, ASSISTANT_CONFIG.query.maxLength);
  if (!trimmed) return { reply: "", action: null };

  const pageCmd = matchPageCommand(trimmed);
  if (pageCmd) {
    const reply = `Sure — taking you to ${pageCmd.name}.`;
    const action = { type: "navigateTo", page: pageCmd.page };
    pushTurn("user", trimmed);
    pushTurn("assistant", reply);
    opts.onDelta?.(reply);
    // Let the reply render (and start speaking) before the page changes.
    setTimeout(() => runAction(action), 900);
    return { reply, action };
  }

  let index;
  try {
    index = await getIndex();
  } catch (err) {
    logger.error("index load failed", err);
    return { reply: "I couldn't load the site index just now — please try again in a moment.", action: null };
  }

  const results = search(trimmed, index);

  if (isOutOfScope(results)) {
    const reply = isGreeting(trimmed) ? pickGreetingReply() : OUT_OF_SCOPE_REPLY;
    pushTurn("user", trimmed);
    pushTurn("assistant", reply);
    opts.onDelta?.(reply);
    return { reply, action: null };
  }

  let result;
  try {
    result = await callAssistant(
      {
        query: trimmed,
        context: buildContext(results),
        candidates: buildCandidates(results),
        history: getHistory(),
      },
      opts
    );
  } catch (err) {
    logger.error("assistant unavailable, degrading to search-only navigation", err);
    const action = actionFromSearchResult(results[0]);
    runAction(action);
    const reply = `Here's what I found for "${trimmed}" — taking you there now.`;
    pushTurn("user", trimmed);
    pushTurn("assistant", reply);
    return { reply, action };
  }

  runAction(result.action);
  pushTurn("user", trimmed);
  pushTurn("assistant", result.reply || OUT_OF_SCOPE_REPLY);
  return { reply: result.reply || OUT_OF_SCOPE_REPLY, action: result.action };
}
