"use client";

import { useRef, useState } from "react";
import { Bold, FileUp, Italic, List, Link2, Play, Sparkles, Square, Trash2, X } from "lucide-react";
import { labels, safeLink, type Card } from "@/lib/board";
import { icons, Markdown } from "./node-card";

type Props = {
  card: Card;
  sources: Card[];
  canEdit: boolean;
  model: boolean;
  running: boolean;
  importing: boolean;
  close: () => void;
  change: (data: Partial<Card["data"]>) => void;
  run: (prompt: string) => void;
  stop: () => void;
  upload: (file: File) => void;
  remove: () => void;
  select: (id: string) => void;
};

export function Inspector({ card, sources, canEdit, model, running, importing, close, change, run, stop, upload, remove, select }: Props) {
  const Icon = icons[card.type];
  const bodyInput = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(card.data.title);
  const [body, setBody] = useState(card.data.body);
  const [url, setUrl] = useState(card.data.url ?? "");
  const [prompt, setPrompt] = useState(card.data.prompt ?? "");
  const [preview, setPreview] = useState(card.type === "result");
  const formattedUrl = safeLink(url);
  const shownBody = card.type === "pdf" ? card.data.body : body;

  function format(before: string, after: string) {
    const field = bodyInput.current;
    if (!field) return;
    const { selectionStart, selectionEnd } = field;
    const content = body.slice(selectionStart, selectionEnd) || "text";
    const next = body.slice(0, selectionStart) + before + content + after + body.slice(selectionEnd);
    if (next.length > 20_000) return;
    setBody(next);
    change({ body: next });
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(selectionStart + before.length, selectionStart + before.length + content.length);
    });
  }

  return <aside className="inspector" aria-label="Card inspector">
    <div className="panel-head"><span><Icon size={15} /> {labels[card.type]}</span><button className="icon-button" title="Close inspector" aria-label="Close inspector" onClick={close}><X size={16}/></button></div>
    <div className="inspector-scroll">
      <div className={`inspector-label node-${card.type}`}><span className="node-symbol"><Icon size={18} strokeWidth={1.7}/></span></div>
      <h2>{card.data.title}</h2>
      {card.type === "synthesis" ? <div className="inspector-fields">
        <section className="source-section">
          <h3><Link2 size={14}/> Connected sources <span>{sources.length}</span></h3>
          {sources.length > 0 ? <ul className="source-list">
            {sources.map((source) => {
              const SourceIcon = icons[source.type];
              return <li key={source.id}><button className={`source-row node-${source.type}`} onClick={() => select(source.id)}><SourceIcon size={14}/><span>{source.data.title}</span></button></li>;
            })}
          </ul> : <p className="muted">Drag connections from two research cards into this card.</p>}
        </section>
        <label>Research question
          <textarea rows={5} maxLength={2000} value={prompt} disabled={!canEdit || running} placeholder="What do you want to find out?"
            onChange={(event) => setPrompt(event.target.value)} onBlur={() => { if (prompt !== card.data.prompt) change({ prompt }); }}/>
        </label>
        {canEdit && <button type="button" className={running ? "secondary-button run-button" : "primary-button run-button"}
          disabled={!running && (sources.length < 2 || sources.length > 8 || prompt.trim().length < 4)}
          onClick={() => running ? stop() : run(prompt)}>
          {running ? <><Square size={14}/> Stop streaming</> : <><Sparkles size={15}/> {model ? "Run synthesis" : "Run local preview"}</>}
        </button>}
        <p className="inspector-note">{model ? "Uses only the sources connected to this card." : "Local preview selects excerpts from these sources."}</p>
      </div> : null}

      <div className="inspector-fields editor-fields">
        {canEdit && <label>Card title<input maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} onBlur={() => {
          const next = title.trim() || card.data.title;
          setTitle(next);
          if (next !== card.data.title) change({ title: next });
        }}/></label>}

        {card.type === "link" && <>
          {canEdit && <label>Link URL<input type="url" maxLength={2048} value={url} placeholder="https://example.com"
            aria-invalid={!!url && !formattedUrl} onChange={(event) => setUrl(event.target.value)}
            onBlur={() => { if ((!url || formattedUrl) && url !== card.data.url) change({ url }); }}/></label>}
          {formattedUrl && <a className="secondary-button link-button" href={formattedUrl.href} target="_blank" rel="noopener noreferrer"><Link2 size={14}/> Open source</a>}
        </>}
        {card.type === "pdf" && <>
          {card.data.fileName && <p className="file-label"><span>{card.data.fileName}</span> {card.data.pages ? ` · ${card.data.pages} pages` : ""}</p>}
          {canEdit && <>
            <input ref={fileInput} type="file" accept=".pdf,application/pdf" hidden onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) upload(file);
              event.target.value = "";
            }}/>
            <button className="secondary-button" disabled={importing} onClick={() => fileInput.current?.click()}><FileUp size={15}/> {importing ? "Reading PDF…" : card.data.fileName ? "Replace PDF" : "Import PDF"}</button>
          </>}
          {shownBody && <div className="reading markdown"><Markdown>{shownBody}</Markdown></div>}
        </>}
        {(card.type === "note" || card.type === "link" || card.type === "result") && <>
          <div className="editor-top"><span>{card.type === "link" ? "Source excerpt" : "Card text"}</span>
            {canEdit && <button className="text-button" onClick={() => setPreview(!preview)}>{preview ? "Edit text" : "Preview"}</button>}
          </div>
          {preview || !canEdit ? <div className="reading markdown"><Markdown>{shownBody || "This card is empty."}</Markdown></div>
            : <div className="rich-editor">
              <div className="format-bar">
                <button className="icon-button" title="Bold" aria-label="Bold" onMouseDown={(event) => event.preventDefault()} onClick={() => format("**", "**")}><Bold size={14}/></button>
                <button className="icon-button" title="Italic" aria-label="Italic" onMouseDown={(event) => event.preventDefault()} onClick={() => format("*", "*")}><Italic size={14}/></button>
                <button className="icon-button" title="List item" aria-label="List item" onMouseDown={(event) => event.preventDefault()} onClick={() => format("\n- ", "")}><List size={14}/></button>
              </div>
              <textarea aria-label="Card text" ref={bodyInput} rows={8} maxLength={20_000} value={body}
                placeholder={card.type === "link" ? "Paste the relevant text or add your own notes." : "Write a note…"}
                onChange={(event) => setBody(event.target.value)} onBlur={() => { if (body !== card.data.body) change({ body }); }}/>
            </div>}
        </>}
      </div>
      {canEdit && !running && !importing && <button className="text-button remove-button" onClick={remove}><Trash2 size={14}/> Remove card</button>}
    </div>
  </aside>;
}
