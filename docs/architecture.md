# SpatialMind architecture

## Repository layout

```text
SpatialMind/
├── app/
│   ├── api/
│   │   ├── boards/route.ts
│   │   ├── documents/route.ts
│   │   └── synthesis/route.ts
│   ├── auth/callback/route.ts
│   ├── login/page.tsx
│   ├── playground/page.tsx
│   ├── globals.css
│   ├── icon.png
│   ├── layout.tsx
│   └── page.tsx
├── components/
│   ├── brand.tsx
│   ├── login-form.tsx
│   ├── preferences.tsx
│   ├── playground/playroom.tsx
│   └── workspace/
│       ├── inspector.tsx
│       ├── node-card.tsx
│       ├── session.ts
│       └── workspace.tsx
├── lib/
│   ├── server/
│   │   ├── http.ts
│   │   └── research.ts
│   ├── supabase/
│   │   ├── browser.ts
│   │   ├── config.ts
│   │   └── server.ts
│   ├── board.ts
│   ├── sample.ts
│   ├── sound.ts
│   └── store.ts
├── supabase/migrations/001_spatialmind.sql
├── docs/
│   ├── architecture.md
│   ├── canvas.jpg
│   └── playground.jpg
├── .env.example
├── .gitignore
├── next.config.ts
├── package-lock.json
├── package.json
├── postcss.config.mjs
├── proxy.ts
├── README.md
└── tsconfig.json
```

## Canvas and history

React Flow handles pan, zoom, node measurements, hit testing, connector drawing and a minimap. SpatialMind handles the research-specific nodes, editable inspector, snap guides and synthesis state. Zustand stores the serialisable graph, and zundo records graph snapshots. Selection and transient drag positions live outside the undo history. A drag commits a single snapped move when it ends. Viewport positions are remembered per board and screen size on the current device.

The local session writes board graphs to browser storage. Cloud saves send the graph, title and expected revision to PostgreSQL. Each accepted write increments the board revision. An idle collaborator receives a Realtime update and reloads the latest graph. If two editors save against the same revision, the later writer can load the latest graph or keep their changes as a separate copy. A copied cloud board needs its PDFs reimported because document versions are scoped to their original board.

## Documents and synthesis

1. A PDF upload validates the file and extracts selectable text with `unpdf`, which bundles a serverless build of PDF.js. Page text becomes bounded overlapping excerpts. A document ID identifies an immutable version and keeps older versions available when undo restores a previous card.
2. When an OpenAI key is configured, the backend embeds the excerpts and stores vectors in PostgreSQL. A failed model or upload leaves the existing card unchanged.
3. A synthesis request sends the saved board ID, synthesis card ID and question. PostgreSQL uses the incoming edges whose destination is that synthesis card as the boundary for retrieval. Only their direct research-card sources are included.
4. For connected PDF cards, pgvector ranks excerpts within each source. The Vercel AI SDK streams text from the model into a draft card. A completed nonempty response becomes an editable result card with a connection back to the synthesis card. A stopped or failed stream leaves the last saved board intact.
5. Without cloud/model configuration the preview shows selected source excerpts. The local route checks the submitted board connections before choosing its source excerpts. It makes no model API calls.

The query uses exact cosine distance after narrowing to board, node and document version. That is appropriate for the bounded per-PDF corpus. Approximate vector indexes would be worth measuring for a larger corpus.

## Identity and collaboration

Supabase Auth supplies cookie-backed sessions. RLS scopes board metadata to its owner and explicitly authorised members. Server routes use the caller’s session and the same RLS rules. Database functions verify the caller before saving, sharing, indexing or retrieving. Raw chunk tables have no browser-level grants. The model key lives on the server. Hourly, per-account cloud limits apply to import and synthesis requests.

An owner can edit and manage membership. An editor can edit and run synthesis. A reader can view and pan a shared board. Cloud collaboration uses whole-board optimistic concurrency. When simultaneous edits conflict, the later editor can load the latest graph or save a copy. Realtime notifications and a reload-on-focus check bring idle collaborators up to date.

## Audio and playground

A Web Audio master gain controls effects and the ambience bed. Low-pass filtered noise and gently enveloped tones give pebbles, connections and completed responses distinct sounds. Preferences persist in browser storage. Audio begins after a user gesture and fades out while the tab is hidden.

The playground uses Canvas 2D and steps a particle simulation at 60 Hz. Gravity, damped wall bounces and pairwise pebble collisions drive the tray. The pour is a stream of lightweight droplets with its own layered sound. The tray keeps its particles in memory for the current visit.

## Full integration check

With a Supabase project and model key configured, sign in as an owner and import a text-based PDF. Create an independent note and a synthesis card. Connect both sources into the synthesis card, leave a third note outside, and verify that the response cites the two connected cards. Invite another confirmed account as an editor and use a second browser session to verify that changes arrive and stale saves are detected. Change that account to a reader, then revoke it and check the library again.
