import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Users } from "lucide-react";
import { accessDetail, accessLabel } from "../lib/team-labels.ts";
import * as teamApi from "../team-api.ts";
import { AuthShell } from "./AuthShell.tsx";
import { signOut } from "../auth.ts";
import { clearDek } from "../dek-store.ts";
import { Button } from "./ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card.tsx";

/**
 * Accepting a team invite (klef.sh/invite/<token>). Signed-in only, and bound
 * to the invited email. Accepting makes you a member; your keys arrive when an
 * admin's browser next gives them out, after you have unlocked once (which
 * creates your sharing key). The link itself carries no key material.
 */
type State =
  | { state: "loading" }
  | { state: "found"; invite: teamApi.InvitePreview }
  | { state: "error"; message: string }
  | { state: "accepting"; invite: teamApi.InvitePreview };

export function InvitePage({ email, api = teamApi }: { email: string; api?: Pick<typeof teamApi, "getInvite" | "acceptInvite"> }) {
  const { token = "" } = useParams();
  const navigate = useNavigate();
  const [page, setPage] = useState<State>({ state: "loading" });

  useEffect(() => {
    let cancelled = false;
    api
      .getInvite(token)
      .then((invite) => !cancelled && setPage({ state: "found", invite }))
      .catch((e: unknown) => !cancelled && setPage({ state: "error", message: e instanceof Error ? e.message : String(e) }));
    return () => {
      cancelled = true;
    };
  }, [api, token]);

  // Back to this page after signing in with the invited address.
  async function signOutAndReturn() {
    await clearDek();
    await signOut();
    navigate("/auth", { replace: true, state: { from: `/invite/${token}` } });
  }

  async function accept(invite: teamApi.InvitePreview) {
    setPage({ state: "accepting", invite });
    try {
      const { workspaceId } = await api.acceptInvite(token);
      // By id: the team's name may share a slug with a workspace this
      // person already has. The workspace page settles the address.
      navigate(`/${workspaceId}`, { replace: true });
    } catch (e) {
      setPage({ state: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  const invite = page.state === "found" || page.state === "accepting" ? page.invite : null;
  const role = invite ? accessLabel(invite.role, invite.preset) : null;
  const detail = invite ? accessDetail(invite.role, invite.preset) : null;

  return (
    <AuthShell>
      <div className="flex w-full max-w-sm flex-col items-center gap-4">
        <Card className="w-full">
          <CardHeader className="gap-1.5">
            <span className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
              <Users className="size-3.5" aria-hidden="true" />
              Team invite
            </span>
            <CardTitle className="text-lg">{invite ? `Join ${invite.workspaceName}` : "Team invite"}</CardTitle>
            <CardDescription className="text-pretty">
              {page.state === "loading" && "Checking your invite…"}
              {page.state === "error" && page.message}
              {invite && (
                <>
                  <span className="text-foreground font-medium">{invite.inviterName}</span> invited you as{" "}
                  <span className="text-foreground font-medium">{role}</span>.
                </>
              )}
            </CardDescription>
          </CardHeader>
          {page.state === "error" && (
            <CardContent>
              <Button variant="outline" className="w-full" onClick={() => navigate("/app")}>
                Go to Klef
              </Button>
            </CardContent>
          )}
          {invite && (
            <CardContent className="flex flex-col gap-4">
              {/* What the role means, in the same words as the role menus. */}
              <div className="bg-muted/50 flex flex-col gap-0.5 rounded-lg border px-3 py-2.5">
                <span className="text-sm font-medium">{role}</span>
                <span className="text-muted-foreground text-xs">{detail}</span>
              </div>
              {invite.emailMatches ? (
                <>
                  <p className="text-muted-foreground text-sm text-pretty">
                    Once you join and unlock Klef, an admin gives you access. No secret travels in this link.
                  </p>
                  <Button className="w-full" disabled={page.state === "accepting"} onClick={() => void accept(invite)}>
                    {page.state === "accepting" ? "Joining…" : `Join ${invite.workspaceName}`}
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-sm text-pretty">This invite is for another email address. Sign in with that one to join.</p>
                  <Button variant="outline" className="w-full" onClick={() => void signOutAndReturn()}>
                    Sign out and switch
                  </Button>
                </>
              )}
            </CardContent>
          )}
        </Card>
        {page.state !== "loading" && (
          <p className="text-muted-foreground text-center text-xs">
            Signed in as <span className="text-foreground">{email}</span>
          </p>
        )}
      </div>
    </AuthShell>
  );
}
