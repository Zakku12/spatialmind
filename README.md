# SpatialMind

A research canvas for connecting notes, papers and links, then turning selected source material into an editable synthesis. The playground is a quieter space to move pebbles, pour water and listen.

![SpatialMind's research canvas with the Urban heat atlas sample open](docs/canvas.jpg)

[See the sound-and-physics playground](docs/playground.jpg).

## Run the sample

Install Node.js 22.3+ or 24 LTS. Run this from the project folder.

```sh
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The sample board is ready to edit. You can add cards, import a text-based PDF, connect research cards and run a local excerpt preview. Boards in this mode are saved in this browser. The preview ranks passages using words in your question. It makes no model calls.

1. Drag the canvas to pan. Scroll or pinch to zoom, or use the minimap to move around the board.
2. Use the bottom toolbar to add a note, PDF, web link or synthesis card. Open a card to edit its title and content. Note and result cards support Markdown formatting.
3. Drag from a source card’s right handle to the synthesis card’s left handle. Connect two to eight sources with text, enter a question and run it.
4. Open the playground from the header. Sound starts after your first interaction. The speaker mutes effects and ambience together. Settings can turn off the ambience separately.

## Enable cloud boards and AI

1. Create a Supabase project and use its SQL editor to apply [the migration](supabase/migrations/001_spatialmind.sql) to a fresh database. It sets up board access, document chunks, pgvector, the revision-checked save and synthesis queries.
2. Copy `.env.example` to `.env.local`. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from that project. The application uses authenticated user sessions and requires no service-role key.
3. Enable Supabase email/password sign-ins. In Auth’s URL configuration, set your site URL and allow `http://localhost:3000/auth/callback` for local testing. When hosting publicly, allow your production URL with the same callback path. [Supabase redirect URL reference](https://supabase.com/docs/guides/auth/redirect-urls)
4. Set the server-only `OPENAI_API_KEY` to enable semantic PDF search and model responses. The default chat model is `gpt-4.1-mini`. Set `OPENAI_CHAT_MODEL` to choose another available model. PDF vectors use 1,536-dimensional `text-embedding-3-small` embeddings. Cloud boards also work with excerpt previews while the model key is unset.
5. Restart the dev server. Create and confirm an account to open your library. An owner can share a board with another confirmed account by email, then grant reader or editor access or remove access.

PDF import reads selectable text, up to 4 MiB and 80 pages. Scans need OCR before import. The original PDF bytes are processed transiently. Cloud mode stores extracted passages and, when configured, their vectors. Web cards take a URL and a pasted excerpt. Adding the model key later requires reimporting a PDF to create vectors for it.

## Host on Vercel

Import the GitHub repository as a Next.js project with Node.js 22 or 24. For a cloud deployment, add the environment variables from `.env.example` in project settings before building and register the production callback in Supabase. Leave those values unset to publish the local demo. GitHub Pages can host static files, and SpatialMind needs a Next.js server for its PDF and synthesis routes. [Deploying a Git repository on Vercel](https://vercel.com/docs/git)

```sh
npm run typecheck
npm run build
npm run start
```

See [the architecture notes](docs/architecture.md) for the repository layout, access model, data flow and collaboration trade-offs.

The sample board includes illustrative field notes and an illustrative PDF excerpt. Its web resource links to the [U.S. EPA’s heat island cooling strategies](https://www.epa.gov/heatislands/heat-island-cooling-strategies).
