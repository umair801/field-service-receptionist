# Fieldline | HVAC and plumbing receptionist

[Browser demo](https://umair801.github.io/field-service-receptionist/)

Choose a business and press **Start voice call** in a supported browser over HTTPS or localhost. Allow the microphone. Try “My shower is dripping”, “42 Oak Lane”, “one PM”, then “yes”. The button starts a fresh session. Speak handles individual turns. Browser speech services may process audio remotely. Use fictional data only. Refresh clears browser bookings. The browser never contacts the phone database or dials anyone.

The local classifier compares character trigrams against short labeled service examples. Rules handle explicit trade terms, urgent words, consent and time selection. This is a narrow English intake model with no generative model or OpenBuilder dependency. It can miss paraphrases and hazards. It cannot dispatch emergency services.

## Run on Node 24

Run npm ci and npm start. Open http://127.0.0.1:3000. Run npm test for regression and signed webhook tests. Set TEST_EDGE=1 with Microsoft Edge installed to include the hands-free browser test using mocked speech. adapter.js remains an offline Vapi/Retell harness.

## Twilio pilot

Host server.js behind HTTPS with a persistent working directory. Static hosting only supports the browser demo. Configure these environment variables outside Git.

| Variable | Purpose |
|---|---|
| PUBLIC_URL | Exact external HTTPS origin without trailing slash |
| TWILIO_AUTH_TOKEN | Account token used for webhook signature validation |
| AIR_TRANSFER, BAY_TRANSFER | Separate E.164 team numbers. Missing destinations fall back to callback consent |
| TIME_ZONE | Business IANA timezone, defaults to UTC |
| HOST, PORT | Defaults to 127.0.0.1 and 3000 |

Point each Twilio number's incoming voice POST to /voice/air/0 or /voice/bay/0 on that origin. Preserve the original path and form fields at the proxy. Gather captures speech and Dial attempts a bridge. Test answered, busy and rejected calls with controlled numbers before rollout.

The jobs table in desk.sqlite is the local schedule and callback queue. Inspect it on the server with a SQLite client using SELECT * FROM jobs ORDER BY rowid DESC. The calls table retains webhook responses and unfinished sessions. Protect the volume, restrict access and implement retention before collecting personal data. No recordings are created by this code.

This pilot assumes fixed next-day slots every day and one transfer destination per trade. Replace sample business details and staffing in desk.js before use. Confirm timezone, service area, address and caller ID handling, emergency routing and staffing with the operator. No external calendar sync, callback notifications or automatic outbound calls. The team must monitor the queue. Do not expose the repository or database as a public web root.


## Staff dispatch desk

Run the Node server and open http://127.0.0.1:3000/dispatch locally. For a hosted installation, require HTTPS and restrict staff access at the reverse proxy. GitHub Pages serves only the public demo.

Set BAY_STAFF_TOKEN and AIR_STAFF_TOKEN in the server environment to distinct random secrets, each at least 32 characters. Generate each separately with node -p "require('node:crypto').randomBytes(32).toString('hex')". Keep tokens outside the repository. A missing or short token disables access for that business. Identical tokens disable both. Restart the service after rotation.

Select the business, enter its token and choose Open queue. Refresh manually for new calls. Mark a callback complete only after staff have handled it. This records a UTC completion time and moves the request to history without placing a call. Bookings remain read-only. Sign out on shared devices. Tokens are held in page memory. This pilot uses shared business access and has no individual staff audit trail.

## Optional phone intake model

The phone server can ask a language model to classify a description when local matching fails. The static browser demo remains local. Set these server environment variables and restart the Node process to enable model requests.

- INTAKE_URL is the complete chat completions endpoint, for example http://127.0.0.1:11434/v1/chat/completions for a compatible local server. Remote endpoints require HTTPS.
- INTAKE_MODEL is the identifier of a model already available on that endpoint.
- INTAKE_KEY is an optional bearer token. Keep it in the server secret store. Never put it in the browser or repository.

Omit INTAKE_URL to disable inference. The endpoint must accept model, messages, max_tokens and temperature and return choices[0].message.content. Only air, bay, temperature, water and unknown are recognized. A matching trade advances to address capture. Ambiguous descriptions can trigger a fixed clarification. The server controls all spoken prompts, consent, dialing and bookings.

Each call allows two model requests with a 2.2 second timeout each. Failures return to local prompts. Only the unmatched intake utterance (up to 200 characters) is sent with the classification instruction. The server excludes caller ID, prior turns and later booking stages. The basic filter skips digits and some contact phrases, but callers can volunteer personal information in free speech. Use an approved provider with appropriate privacy controls before enabling this for real calls.

The automated integration tests use a local mock endpoint and signed synthetic webhooks. Validate real recognition accuracy and latency with controlled calls before deployment.
