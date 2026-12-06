import { Search as SearchIcon, TriangleAlert } from "lucide-react";
import { Stage, type Act } from "../kit";
import { VaultCard, type Row } from "./Vault";

// The landing page's "One search, every file": ⌘K finds a key across the
// workspace and the files missing it. Copy from KeySearchDialog.tsx. The
// palette opens on a keystroke, so it opens instantly, with no animation.

const QUERY = "STRIPE_SECRET";
const KEY = "STRIPE_SECRET_KEY";
const ROWS: Row[] = [
  { key: "DATABASE_URL", dots: 9 },
  { key: KEY, dots: 12 },
  { key: "OPENAI_API_KEY", dots: 10 },
  { key: 96, dots: 8 },
  { key: 72, dots: 11 },
];

type S = { open: boolean; query: string; picked: boolean };
const initial: S = { open: false, query: "", picked: false };
const poster: S = { open: true, query: QUERY, picked: true };

async function script(a: Act<S>) {
  await a.wait(700);
  await a.key("cmd+k");
  a.put({ open: true });
  await a.wait(350);
  await a.type("query", QUERY, { interval: 50 });
  await a.wait(500);
  a.put({ picked: true });
  await a.wait(2200);
}

export function Search() {
  return (
    <Stage width={600} height={400} initial={initial} poster={poster} script={script} play="once" className="klef ks" keys="bottom-right">
      {(s) => {
        const hits = s.query.length >= 4;
        return (
          <div className="marketing">
            <div className="m-shot m-app ks-app">
              <div className="m-shot-body ks-dim" data-dim={s.open || undefined}>
                <VaultCard file=".env.local" rows={ROWS} />
              </div>
            </div>
            {s.open ? (
              <div className="ks-palette">
                <div className="ks-query">
                  <SearchIcon />
                  {s.query ? <span>{s.query}<span className="v-caret" style={{ width: 1 }} /></span> : <span className="ks-placeholder">Find a key, e.g. STRIPE_SECRET_KEY</span>}
                </div>
                <div className="ks-chips">
                  <span className="ks-chip" data-on>All</span>
                  <span className="ks-chip">Development</span>
                  <span className="ks-chip">Production</span>
                  <span className="ks-chip ks-gaps"><TriangleAlert className="ks-warn" /> 1</span>
                </div>
                {hits ? (
                  <div className="ks-results">
                    <div className="ks-res" data-on={s.picked || undefined}>
                      <span className="ks-key">{KEY}</span>
                      <span className="ks-where">acme-shop · .env.local</span>
                    </div>
                    <div className="ks-res">
                      <span className="ks-key">{KEY}</span>
                      <span className="ks-where">acme-shop · .env.production</span>
                    </div>
                    <div className="ks-res">
                      <span className="ks-missing"><TriangleAlert className="ks-warn" /> Missing in .env.preview</span>
                      <span className="ks-where">acme-shop</span>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      }}
    </Stage>
  );
}
