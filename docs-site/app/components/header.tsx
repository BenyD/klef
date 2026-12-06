import { useNotebookLayout } from "fumadocs-ui/layouts/notebook";
import { ArrowUpRight, Menu } from "lucide-react";
import { GITHUB } from "@/lib/source";

function GitHubIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.3-3.1-.2-.4-.6-1.6 0-3.2 0 0 1-.3 3.4 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.6.2 2.8.1 3.2.8.8 1.3 1.9 1.3 3.2 0 4.6-2.8 5.6-5.5 5.9.5.4.9 1.1.9 2.3v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3" />
    </svg>
  );
}

/** The way into the product: last in the header, and in the mobile drawer. */
export function OpenKlef({ className = "" }: { className?: string }) {
  return (
    <a href="/app" className={`klef-open ${className}`} target="_blank" rel="noreferrer">
      Open Klef
      <ArrowUpRight aria-hidden="true" />
    </a>
  );
}

/**
 * One row across the whole page, as on klef.sh: the mark, search in the
 * middle, then Changelog, GitHub, the theme and Open Klef, always in that
 * order. Below md it keeps the mark, search and the menu.
 */
export function DocsHeader() {
  const { slots } = useNotebookLayout();
  const NavTitle = slots.navTitle;
  const Search = slots.searchTrigger;
  const Theme = slots.themeSwitch;
  const MenuTrigger = slots.sidebar.trigger;

  return (
    <header
      id="nd-subnav"
      className="klef-header sticky top-(--fd-docs-row-1) z-10 [grid-area:header] layout:[--fd-header-height:--spacing(14)]"
    >
      <div className="flex h-14 items-center gap-3 border-b bg-fd-background px-4 md:px-6">
        <div className="flex flex-1 items-center">{NavTitle && <NavTitle />}</div>
        {Search && <Search.full hideIfDisabled className="klef-search w-full max-w-sm max-md:hidden" />}
        <nav className="flex flex-1 items-center justify-end gap-1" aria-label="Site">
          <a href="/docs/changelog/" className="klef-navlink max-lg:hidden">
            Changelog
          </a>
          <a href={GITHUB} className="klef-iconlink max-md:hidden" aria-label="GitHub" target="_blank" rel="noreferrer">
            <GitHubIcon />
          </a>
          {Theme && <Theme className="mx-1 max-md:hidden" />}
          <OpenKlef className="ms-1 max-md:hidden" />
          {Search && <Search.sm hideIfDisabled className="klef-iconlink md:hidden" />}
          <MenuTrigger className="klef-iconlink -me-1.5 md:hidden" aria-label="Menu">
            <Menu />
          </MenuTrigger>
        </nav>
      </div>
    </header>
  );
}
