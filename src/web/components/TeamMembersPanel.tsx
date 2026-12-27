import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Link2, LogOut, RotateCw, TriangleAlert, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import type { PendingWraps, TeamMembersResponse, WorkspaceNode } from "../../shared/api-types.ts";
import { canManage, isAdmin, type MemberPreset } from "../../shared/team-roles.ts";
import { formatFingerprint } from "../../shared/user-key.ts";
import {
  ACCESS_CHOICES,
  accessDetail,
  accessLabel,
  choiceToAccess,
  inviteExpiry,
  inviteUrl,
  parseEmails,
  waitingFor,
  type AccessChoice,
} from "../lib/team-labels.ts";
import * as teamApi from "../team-api.ts";
import { exposedKeyNames, giveAccess, rotateDueKeys, shareWorkspace } from "../team-files.ts";
import { useVault } from "../vault-context.ts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog.tsx";
import { Button } from "./ui/button.tsx";
import { Input } from "./ui/input.tsx";
import { Label } from "./ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select.tsx";
import { Skeleton } from "./ui/skeleton.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip.tsx";

// Who is in a workspace and what they can open, as Settings › Members. Every
// change here runs in this browser: the server only stores what this client
// wraps (see team-files.ts), which is why giving access and rotating keys are
// buttons an admin presses rather than something the server does on its own.
//
// A workspace nobody was invited to yet has no members on the server, only its
// owner; the first invite makes it shareable first (shareWorkspace).
export function TeamMembersPanel({
  workspace,
  myName,
  myEmail,
  onChanged,
  onLeft,
}: {
  workspace: WorkspaceNode;
  myName: string;
  myEmail: string;
  onChanged: () => void;
  onLeft: () => void;
}) {
  const { dek } = useVault();
  const workspaceId = workspace.id;
  const [roster, setRoster] = useState<TeamMembersResponse | null>(null);
  const [pending, setPending] = useState<PendingWraps | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Invite links made in this dialog, by email (see newLink below).
  const [links, setLinks] = useState<Map<string, string>>(new Map());
  const remember = (made: { email: string; url: string }[]) =>
    setLinks((prev) => new Map([...prev, ...made.map((l) => [l.email, l.url] as const)]));

  // Set from the tree, and here the moment a first invite shares it, before
  // the tree has reloaded.
  const shared = useRef(!!workspace.team);
  if (workspace.team) shared.current = true;

  const load = useCallback(async () => {
    if (!shared.current) {
      setRoster({
        role: "owner",
        members: [{ userId: "me", name: myName, email: myEmail, role: "owner", preset: "admin", fingerprint: null }],
        invites: [],
      });
      return;
    }
    const next = await teamApi.getMembers(workspaceId);
    setRoster(next);
    setPending(isAdmin(next.role) ? await teamApi.getPending(workspaceId) : null);
  }, [workspaceId, myName, myEmail]);

  useEffect(() => {
    void load().catch((e: unknown) => toast.error(e instanceof Error ? e.message : String(e)));
  }, [load]);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    try {
      await action();
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      // Reload either way, so a failed rotation still shows as due.
      await load().catch(() => {});
      setBusy(null);
    }
  }

  if (!roster) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    );
  }

  const admin = isAdmin(roster.role);
  const due = pending?.rotationDue;
  const rotationDue = !!due && (due.workspace || due.envKeys.length > 0);
  const invites = admin ? (roster.invites ?? []) : [];
  const now = Date.now();

  /** Before the first invite: encrypt the workspace again under keys that can be shared. */
  async function makeShareable() {
    if (shared.current) return;
    if (!dek) throw new Error("Unlock the vault first.");
    // A toast, so it is still in view if Settings is closed meanwhile.
    const progress = toast.loading(`Getting ${workspace.name} ready to share...`);
    try {
      await shareWorkspace(dek, workspaceId, (done, total) =>
        toast.loading(`Encrypting ${done} of ${total} versions for sharing...`, { id: progress }),
      );
    } finally {
      toast.dismiss(progress);
    }
    shared.current = true;
    onChanged();
  }

  // A new invite's link exists only here, right after it is made: the
  // server keeps a hash of the token. Older invites get a fresh one.
  async function newLink(invite: NonNullable<TeamMembersResponse["invites"]>[number]) {
    await run(`link:${invite.id}`, async () => {
      const res = await teamApi.createInvites(workspaceId, {
        emails: [invite.email],
        role: invite.role,
        preset: invite.preset as MemberPreset,
      });
      await teamApi.cancelInvite(workspaceId, invite.id);
      const fresh = res.invites[0];
      if (fresh) remember([{ email: fresh.email, url: inviteUrl(window.location.origin, fresh.token) }]);
    });
  }

  return (
    <div className="flex flex-col gap-5">
      {rotationDue && (
        <Notice
          icon={<TriangleAlert className="size-4" />}
          title="Keys need rotating"
          body="Someone who could open these keys has left. Rotate them so anything saved from now on is unreadable to them."
          action={
            <Button size="sm" disabled={!!busy || !dek} onClick={() => run("rotate", async () => void (await rotateDueKeys(dek!, workspaceId)))}>
              <RotateCw />
              Rotate keys
            </Button>
          }
        />
      )}

      {admin && (
        <InviteForm
          workspaceId={workspaceId}
          myEmail={myEmail}
          ownerView={roster.role === "owner"}
          note={
            !shared.current && workspace.projects.some((p) => p.files.length > 0)
              ? "The first invite encrypts this workspace again so it can be shared. Keep this tab open until it finishes."
              : null
          }
          beforeInvite={makeShareable}
          onInvited={async (made) => (remember(made), load())}
        />
      )}

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">
          People <span className="text-muted-foreground font-normal tabular-nums">{roster.members.length + invites.length}</span>
        </h3>
        <ul className="bg-card shadow-raised divide-y rounded-xl border">
          {roster.members.map((m) => {
            const me = m.email.toLowerCase() === myEmail.toLowerCase();
            const manage = !me && canManage(roster.role, m.role);
            const wait = admin ? waitingFor(m) : null;
            return (
              <li key={m.userId} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">
                    {m.name}
                    {me && <span className="text-muted-foreground font-normal"> (you)</span>}
                  </span>
                  <span className="text-muted-foreground truncate text-xs">{m.email}</span>
                  {wait === "sharing-key" && <span className="text-muted-foreground text-xs">Joined, has not unlocked Klef yet</span>}
                </div>
                {manage ? (
                  <Select
                    value={m.role === "admin" ? "admin" : m.preset === "custom" ? "custom" : m.preset}
                    onValueChange={(v) =>
                      v &&
                      v !== "custom" &&
                      run(`role:${m.userId}`, async () => {
                        const { rotate } = await teamApi.updateMember(workspaceId, m.userId, choiceToAccess(v as AccessChoice));
                        if ((rotate.workspace || rotate.envKeys.length) && dek) await rotateDueKeys(dek, workspaceId);
                      })
                    }
                    disabled={!!busy}
                  >
                    <SelectTrigger size="sm" className="w-28 md:w-32">
                      <SelectValue>{accessLabel(m.role, m.preset)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent className="w-80">
                      {ACCESS_CHOICES.filter((c) => c.value !== "admin" || roster.role === "owner").map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          <RoleOption label={c.label} detail={c.detail} />
                        </SelectItem>
                      ))}
                      {/* Custom is set elsewhere, but says what it is when it is the one in use. */}
                      {m.preset === "custom" && m.role !== "admin" && (
                        <SelectItem value="custom" disabled>
                          <RoleOption label="Custom" detail={accessDetail(m.role, m.preset)} />
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                ) : (
                  <Tooltip>
                    <TooltipTrigger
                      render={<span className="text-muted-foreground cursor-default text-sm md:w-32 md:text-right" />}
                    >
                      {accessLabel(m.role, m.preset)}
                    </TooltipTrigger>
                    <TooltipContent>{accessDetail(m.role, m.preset)}</TooltipContent>
                  </Tooltip>
                )}
                {(manage || (me && m.role !== "owner")) && (
                  <RemoveButton
                    label={me ? "Leave" : "Remove"}
                    title={me ? `Leave ${workspace.name}?` : `Remove ${m.name}?`}
                    description={
                      me
                        ? "You lose access to its files until an admin invites you again."
                        : "Their access ends now, and the keys they could open are rotated."
                    }
                    disabled={!!busy}
                    onConfirm={() =>
                      run(`remove:${m.userId}`, async () => {
                        // What they could read, by name, before access goes:
                        // the values to rotate at their providers.
                        const exposed =
                          !me && dek
                            ? await exposedKeyNames(dek, workspace, isAdmin(m.role) ? "everything" : (m.grants ?? []).filter((g) => g.ready)).catch(() => null)
                            : null;
                        const { rotate } = await teamApi.removeMember(workspaceId, m.userId);
                        if (me) {
                          onLeft();
                          return;
                        }
                        if ((rotate.workspace || rotate.envKeys.length) && dek) await rotateDueKeys(dek, workspaceId);
                        toast.success(`Removed ${m.name}`, {
                          description: `Rotate ${exposed?.names.length ? shortList(exposed.names) : "what they saw"} at their providers.`,
                        });
                      })
                    }
                  />
                )}
                {/* The fingerprint matters at one moment: checking it with
                    them before giving access. On its own line, so every row
                    ends the same way: access, then Remove. */}
                {wait === "access" && m.fingerprint && (
                  <div className="flex basis-full flex-col items-start gap-2">
                    <span className="text-muted-foreground text-xs text-pretty">
                      Waiting for access. Check{" "}
                      <span className="text-foreground font-mono tabular-nums">{formatFingerprint(m.fingerprint)}</span> with them
                      first.
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!!busy || !dek}
                      onClick={() =>
                        run(`give:${m.userId}`, async () => {
                          const stored = await giveAccess(dek!, workspaceId, { userId: m.userId, fingerprint: m.fingerprint! });
                          toast.success(`Gave ${m.name} access`, { description: stored === 1 ? "1 key" : `${stored} keys` });
                        })
                      }
                    >
                      <Check />
                      Give access
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
          {invites.map((i) => {
            const url = links.get(i.email);
            return (
              <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm">{i.email}</span>
                  <span className="text-muted-foreground text-xs">
                    Invited as {accessLabel(i.role, i.preset as MemberPreset)}, {inviteExpiry(i.expiresAt, now)}
                  </span>
                </div>
                {url ? (
                  <CopyLinkButton url={url} />
                ) : (
                  i.preset !== "custom" && (
                    <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void newLink(i)}>
                      <Link2 />
                      New link
                    </Button>
                  )
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className={ICON_ON_PHONES}
                  disabled={!!busy}
                  onClick={() => run(`cancel:${i.id}`, () => teamApi.cancelInvite(workspaceId, i.id).then(() => undefined))}
                >
                  <X className="md:hidden" />
                  <span className="max-md:sr-only">Revoke invite</span>
                </Button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

/** The last button of a row: its words on desktop, a square icon on phones. */
const ICON_ON_PHONES = "max-md:size-7 max-md:px-0";

/** A role in a dropdown: its name, and what it lets someone do under it. */
function RoleOption({ label, detail }: { label: string; detail: string }) {
  return (
    <span className="flex flex-col gap-0.5 py-0.5">
      <span>{label}</span>
      <span className="text-muted-foreground text-xs whitespace-normal">{detail}</span>
    </span>
  );
}

/** Copies an invite link; the row already says when it expires. */
function CopyLinkButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() =>
        void navigator.clipboard.writeText(url).then(() => {
          setCopied(true);
          toast.success("Invite link copied");
          window.setTimeout(() => setCopied(false), 1500);
        })
      }
    >
      {copied ? <Check /> : <Copy />}
      {copied ? "Copied" : "Copy link"}
    </Button>
  );
}

function Notice({ icon, title, body, action }: { icon: React.ReactNode; title: string; body: string; action: React.ReactNode }) {
  return (
    <div role="status" className="bg-muted-subtle flex flex-wrap items-start gap-3 rounded-lg border px-3 py-2.5">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-muted-foreground text-xs text-pretty">{body}</span>
      </div>
      {action}
    </div>
  );
}

// Names past the third fold into a count, so the toast stays one line.
function shortList(names: string[]) {
  return names.length <= 3 ? names.join(", ") : `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

function RemoveButton({
  label,
  title,
  description,
  disabled,
  onConfirm,
}: {
  label: string;
  title: string;
  description: string;
  disabled: boolean;
  onConfirm: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" className={ICON_ON_PHONES} disabled={disabled} onClick={() => setOpen(true)}>
        {label === "Leave" ? <LogOut className="md:hidden" /> : <X className="md:hidden" />}
        <span className="max-md:sr-only">{label}</span>
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription>{description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive-solid"
              onClick={() => {
                setOpen(false);
                onConfirm();
              }}
            >
              {label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function InviteForm({
  workspaceId,
  myEmail,
  ownerView,
  note,
  beforeInvite,
  onInvited,
}: {
  workspaceId: string;
  myEmail: string;
  ownerView: boolean;
  /** What the first invite will do, while it is still to come. */
  note: string | null;
  beforeInvite: () => Promise<void>;
  onInvited: (links: { email: string; url: string }[]) => Promise<void>;
}) {
  const [emails, setEmails] = useState("");
  const [choice, setChoice] = useState<AccessChoice>("developer");
  const [sending, setSending] = useState(false);

  async function invite() {
    if (sending) return;
    const all = parseEmails(emails);
    if (all.length === 0) return;
    const list = all.filter((e) => e.toLowerCase() !== myEmail.toLowerCase());
    if (list.length === 0) {
      toast.info("You are already in this workspace");
      return;
    }
    setSending(true);
    try {
      await beforeInvite();
      const res = await teamApi.createInvites(workspaceId, { emails: list, ...choiceToAccess(choice) });
      const made = res.invites.map((i) => ({ email: i.email, url: inviteUrl(window.location.origin, i.token) }));
      if (res.skipped.length) toast.info(`${res.skipped.join(", ")} ${res.skipped.length === 1 ? "is" : "are"} already in this workspace`);
      setEmails("");
      await onInvited(made);
      // One person: their link goes straight to the clipboard. Several: each
      // row below has its own Copy link.
      if (made.length === 1) {
        const copied = await navigator.clipboard.writeText(made[0]!.url).then(
          () => true,
          () => false,
        );
        toast.success(copied ? "Invite link copied" : "Invite created");
      } else if (made.length > 1) {
        toast.success(`${made.length} invites created`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <Label htmlFor="team-invite-emails" className="text-sm font-medium">
        Invite people
      </Label>
      <div className="flex flex-wrap gap-2">
        <Input
          id="team-invite-emails"
          className="basis-full md:flex-1 md:basis-0"
          placeholder="name@company.com, another@company.com"
          value={emails}
          onChange={(e) => setEmails(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void invite()}
        />
        <Select value={choice} onValueChange={(v) => v && setChoice(v as AccessChoice)}>
          <SelectTrigger className="flex-1 md:w-32 md:flex-none">
            <SelectValue>{ACCESS_CHOICES.find((c) => c.value === choice)?.label}</SelectValue>
          </SelectTrigger>
          <SelectContent className="w-80">
            {ACCESS_CHOICES.filter((c) => c.value !== "admin" || ownerView).map((c) => (
              <SelectItem key={c.value} value={c.value}>
                <RoleOption label={c.label} detail={c.detail} />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button disabled={sending || parseEmails(emails).length === 0} onClick={() => void invite()}>
          <UserPlus />
          Invite
        </Button>
      </div>
      {note && <p className="text-muted-foreground text-xs text-pretty">{note}</p>}
    </section>
  );
}
