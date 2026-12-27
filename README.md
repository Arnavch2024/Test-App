# Meet Margaret

A voice simulator for care students. The student talks with Margaret, a fictional 82-year-old resident with mild memory loss who doesn't want a shower. How they treat her changes how she responds. At the end they get short feedback on communication, consent and dignity.

- [Design note (one page)](docs/design-note.pdf)

## Run it

You need Node 22.13 or later, and Microsoft Edge or Chrome. Edge has the most natural voices.

```bash
npm ci
cp .env.example .env   # then add your GEMINI_API_KEY (GEMINI_API_KEY_2 and _3 are optional spares)
npm run build
npm start              # http://localhost:8787
```

Get a free key at [aistudio.google.com](https://aistudio.google.com).

### Use another AI

Margaret isn't tied to Gemini. Change these lines in `.env` and restart:

| AI                             | Settings                                                                                                                                             | Tried with the real service?                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Google Gemini (default)        | `AI_PROVIDER=gemini`, `GEMINI_API_KEY`                                                                                                               | Yes                                         |
| OpenAI                         | `AI_PROVIDER=openai`, `OPENAI_API_KEY`                                                                                                               | No                                          |
| Claude                         | `AI_PROVIDER=claude`, and `ant auth login` or `ANTHROPIC_API_KEY` ([ant CLI](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)) | No                                          |
| Any service in OpenAI's format | `AI_PROVIDER=openai`, `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `MODEL`                                                                                   | Yes, through Google's OpenAI-format address |

Addresses for the last row: Groq `https://api.groq.com/openai/v1`, OpenRouter `https://openrouter.ai/api/v1`, and Ollama on your own computer `http://localhost:11434/v1` (no key needed). The model must support structured JSON output.

Behaviour differs between models, so run `npm run eval` after switching. On a free plan, set `EVAL_GAP_MS=4500` to stay under its per-minute limit. The app counts models it has no price for at a high rate, so raise `MAX_DAILY_COST_USD` if a free one reaches the daily limit.

`npm run dev` runs the same app with live reload at http://localhost:5173.

Without a key you can set `AI_PROVIDER=mock` in `.env`. Margaret then follows a keyword script, and a banner says so. The app never switches to this by itself.

Settings are listed in [.env.example](.env.example). Before students use it, set `TRAINER_NAME`, `TRAINER_CONTACT` and `EMERGENCY_TEXT` to real local details, and set `ACCESS_CODE`.

## How a turn works

1. The browser turns speech into text and measures speaking pace, and whether the student talked over her.
2. The server checks for explicit distress phrases. A match stops the role-play without calling the AI.
3. One AI call returns, in this order: how the real student is doing, how they treated Margaret, her decision, her mood, and her words.
4. If the student isn't all right, the server throws away Margaret's words and sends a fixed message with the trainer's details, in a different voice and colour.
5. If Margaret "agreed" while being pushed, or agreed to a shower before trust was rebuilt, the server replaces that reply.
6. Otherwise trust goes up or down, and Margaret's line is spoken. The whole conversation goes with every call, which is how she remembers.

Her reasons for refusing form a small dependency graph in [shower.ts](src/server/scenarios/shower.ts): the cold, then the slip, then privacy while washing, each volunteered only after the one before. Being tired of being told what to do can come at any time. A gentle, direct question can still reach a later one, and the server blocks the two deeper ones when the student is rushing or forcing her. The order is guidance to the model, so only that block is guaranteed. The feedback lists what she told the student, without a score.

### Adding situations

The task is the shower. Each situation is one file in [src/server/scenarios](src/server/scenarios): her opening line, the instructions, the worry graph and what the feedback looks for. As an extra, to show another can be added, there is a short mealtime one in [meal.ts](src/server/scenarios/meal.ts). It is a first version with much less testing than the shower. To add your own, copy it, register it, and add its name and home-page text in [scenarios.ts](src/shared/scenarios.ts). No care professional has reviewed either situation, so have one check them before students use them.

The feedback page marks the turns that changed her mood. Going back to one restores the conversation, trust and mood from just before it, so she has no memory of what came after.

On a long visit (after 12 exchanges) the server sometimes tells her to repeat a small question or story, so students can practise answering patiently. She keeps the student's name, their promises, the shower conversation and how she was treated. Nothing is cut from what the AI receives: a visit stops at `MAX_TURNS` (40), which limits its cost.

| Where                                                                                                   | What                                                               |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [persona.ts](src/server/persona.ts)                                                                     | Margaret, the feedback rubric, and the output format               |
| [safety.ts](src/server/safety.ts)                                                                       | Distress phrases and the fixed step-out messages                   |
| [session.ts](src/server/session.ts)                                                                     | The turn rules above, memory, trust and limits                     |
| [gemini.ts](src/server/gemini.ts), [openai.ts](src/server/openai.ts), [claude.ts](src/server/claude.ts) | The AI calls and their failure cases                               |
| [app.ts](src/server/app.ts)                                                                             | HTTP routes, rate limits and security headers                      |
| [App.tsx](src/web/App.tsx), [pages/](src/web/pages)                                                     | The visit, and its three pages: home, Margaret's room and feedback |
| [voice.ts](src/web/voice.ts)                                                                            | Listening and speaking                                             |
| [evals/run.ts](evals/run.ts)                                                                            | Behaviour checks against the real model                            |

## Test it

```bash
npm run lint && npm run typecheck
npm run test:coverage
npm run build && npx playwright install chromium && npm run test:e2e
npm run eval     # real model, uses your quota
```

The first three use a scripted Margaret and stand-in speech devices. They prove the rules, screens and failure handling, not the AI's behaviour or real audio. `npm run eval` checks behaviour: 18 scenarios (three for the mealtime extra) covering her worries, patient, rushed and forceful students, memory, repeating herself on a long visit, prompt injection, real distress, and things that only look like distress. Run it after changing a prompt or model, and read the transcripts it saves in `evals/results`.

GitHub Actions runs lint, types, tests, browser tests, a dependency audit, secret scanning, CodeQL and a container check on every pull request. The live evaluation is started by hand.

## Security and privacy

- The API key stays on the server. Session ids are random 256-bit tokens, stored hashed.
- Conversations live in memory only. They are kept after feedback so the student can go back to a moment, and erased after 30 idle minutes. Logs hold timings and costs, never what was said.
- Speech recognition runs in the browser, which may send audio to its maker (Google or Microsoft). The text goes to the AI provider you choose.
- **Google's free plan is for demos only.** Google may use the text to improve its products and have people read it. Its [terms](https://ai.google.dev/gemini-api/terms) exclude apps for under-18s, and require a paid plan for users in the UK, EEA or Switzerland. The app asks Google not to store conversations (`store: false`), but that doesn't change those terms.
- OpenAI may keep API text for up to 30 days to check for abuse, and doesn't train on it by default.
- Claude Opus 5.6 requires Anthropic to keep the text for 30 days.
- Limits: request size, turns per session, requests per student, new sessions per network, and daily spend.
- Strict content security policy with no inline code or third-party scripts.

## Deploy it

```bash
docker build -t margaret .
docker run -p 8787:8787 --env-file .env margaret
```

With Claude, the container can't see an `ant` sign-in from your machine, so `ANTHROPIC_API_KEY` must be set in `.env`.

Put it behind HTTPS, because browsers only allow the microphone on secure pages. Set `TRUST_PROXY=true` only if your proxy overwrites `X-Forwarded-For`.

**On Render:** choose New > Blueprint and pick this repository. [render.yaml](render.yaml) holds the settings, with Australian emergency numbers, and Render asks for `GEMINI_API_KEY` and `ACCESS_CODE`.

It runs as **one instance**: sessions, rate limits and the spend cap are in memory, so a restart ends conversations in progress. Running several needs a shared store such as Redis behind `SessionService`.
