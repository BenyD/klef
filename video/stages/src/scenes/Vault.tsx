// The landing page's app illustration (Landing.tsx: HeroStage, Sidebar,
// AppHead, FileTabs, FileToolbar, KeyTable, VaultCard), same markup and
// classes, so marketing.css draws it exactly as the page does. Adds what
// the scenes need: a crumb name, a banner slot and per-row state.

import type { ReactNode } from "react";
import {
  Bot, Box, ChevronsUpDown, Code, Copy, Download, History, KeyRound, LayoutGrid, Lock,
  PanelLeft, Plus, Save, Search, Table2, X,
} from "lucide-react";

export function Ph({ w }: { w: number }) {
  return <span className="m-ph" style={{ width: w }} />;
}

function Sidebar() {
  return (
    <aside className="m-app-side">
      <div className="m-app-ws">
        <span className="m-app-tile" />
        <Ph w={64} />
        <ChevronsUpDown />
      </div>
      <div className="m-app-search">
        <Search />
      </div>
      <ul className="m-app-nav">
        <li>
          <LayoutGrid />
          <Ph w={64} />
        </li>
        <li>
          <KeyRound />
          <Ph w={52} />
        </li>
      </ul>
      <p className="m-app-group">
        <Ph w={44} />
        <Plus />
      </p>
      <ul className="m-app-tree">
        <li className="m-app-open">
          <Box />
          <Ph w={56} />
        </li>
        <li className="m-app-file m-app-active">
          <Ph w={80} />
        </li>
        <li>
          <Box />
          <Ph w={36} />
        </li>
      </ul>
      <div className="m-app-foot">
        <div className="m-app-user">
          <span className="m-app-avatar" />
          <Ph w={60} />
        </div>
        <span className="m-app-lock">
          <Lock />
        </span>
      </div>
    </aside>
  );
}

export type Row = { key: string | number; dots: number; state?: "new" | "asked"; value?: ReactNode; grow?: boolean; open?: boolean };

export function VaultCard({ file, rows, banner, saved }: { file: string; rows: Row[]; banner?: ReactNode; saved?: boolean }) {
  return (
    <>
      <Sidebar />
      <div className="m-app-panel">
        <div className="m-app-head">
          <PanelLeft className="m-app-trigger" />
          <b className="m-app-crumb m-mono m-app-crumb-file">
            <span>{file}</span>
            <ChevronsUpDown />
          </b>
        </div>
        <div className="m-app-tabs">
          <span className="m-app-tab m-app-tab-active">
            <Ph w={80} />
            <X />
          </span>
        </div>
        <div className="m-app-bar">
          <span className="m-seg">
            <span>
              <Code />
            </span>
            <span className="is-on">
              <Table2 />
            </span>
          </span>
          <span className="m-app-bar-end">
            <span className="m-btn-group">
              <Copy />
              <Download />
              <Bot />
              <History />
            </span>
            <span className="m-app-save" data-target="save" data-cursor="pointer" data-saved={saved || undefined}>
              <Save />
            </span>
          </span>
        </div>
        {banner}
        <ul className="m-env">
          {rows.map((r, i) => (
            <li key={i} data-state={r.state} data-grow={r.grow || undefined} data-open={r.open || undefined}>
              {typeof r.key === "string" ? <span className="m-env-key">{r.key}</span> : <Ph w={r.key} />}
              <span className="m-env-eq">=</span>
              {r.value ?? <span className="m-env-val">{"•".repeat(r.dots)}</span>}
            </li>
          ))}
          <li className="m-env-add">
            <Plus />
            <Ph w={32} />
          </li>
        </ul>
      </div>
    </>
  );
}

/** A small window with the page's dots bar, for terminals. */
export function TermShot({ title, children, className, ...rest }: { title?: string; children: ReactNode; className?: string } & Record<`data-${string}`, unknown>) {
  return (
    <div {...rest} className={`m-shot m-shot-term ${className ?? ""}`}>
      <div className="m-shot-bar">
        <span className="m-shot-dot" />
        <span className="m-shot-dot" />
        <span className="m-shot-dot" />
        {title ? <span className="m-shot-title">{title}</span> : null}
      </div>
      <pre className="m-term">{children}</pre>
    </div>
  );
}

export const Cmd = ({ children, caret }: { children: ReactNode; caret?: boolean }) => (
  <span className="t-line">
    <span className="t-prompt">$ </span>
    <span className="t-fg">{children}</span>
    {caret ? <span className="v-caret" /> : null}
  </span>
);
export const Out = ({ children, fg }: { children?: ReactNode; fg?: boolean }) => (
  <span className={`t-line${fg ? " t-fg" : ""}`}>{children ?? " "}</span>
);
export const Done = ({ children, indent = "" }: { children: ReactNode; indent?: string }) => (
  <span className="t-line t-fg">
    {indent}
    <span className="t-ok">✓</span> {children}
  </span>
);
export const Dim = ({ children }: { children: ReactNode }) => <span className="t-dim">{children}</span>;
