# Fieldline | Plumbing and HVAC receptionist

Open index.html or serve the folder as static files. No dependencies or API keys required.

1. Choose Summit Air, AC tune-up, 42 Oak Lane, 2 PM and Yes. The next call will have one fewer opening.
2. Select Bayline Plumbing and After hours. Report a burst pipe to see the on-call route.
3. Choose After hours with no answer. Ask for a person and accept or decline a callback. Compare with Calendar offline, which prevents a booking confirmation.

Use fictional data only. Browser speech input may send audio to the browser vendor. Refresh clears all records. Text and suggested responses work without microphone access.

## Verification

Run node --test test.js with Node 24. The browser uses desk.js directly. adapter.js is an offline harness for Vapi and Retell style reception_turn calls with a string utterance. See test.js for example payloads and replay handling.

This guided demo uses deterministic rules, a fixed tomorrow schedule and simulated caller ID. No live AI model, carrier, OpenBuilder account, calendar or provider connects to this static site. Transfers are requests only and callbacks stay in memory. Tests measure synthetic scenarios only.

Production requires authenticated webhooks, tenant authorization, persistent atomic reservations, verified addresses, approved escalation policies, bridge outcomes and monitored test calls. Never use this demo for real appointments or emergencies.
