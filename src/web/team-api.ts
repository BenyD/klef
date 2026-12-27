import type {
  PendingWraps,
  TeamInfo,
  TeamMembersResponse,
  UserKeyResponse,
  WorkspaceKeysResponse,
} from "../shared/api-types.ts";
import type { EnvKeyGeneration, PersonWrap, RotationPlan } from "../shared/team-keys.ts";
import type { CustomGrant, MemberPreset } from "../shared/team-roles.ts";
import type { UserKeyRecord } from "../shared/user-key.ts";
import type { EncryptedBlob, WrappedKey } from "../shared/types.ts";
import { apiFetch } from "./api-fetch.ts";

/** An API refusal, with the server's machine-readable code when it sent one. */
export class TeamApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | undefined,
  ) {
    super(message);
  }
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(url, init);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
    throw new TeamApiError(body?.error ?? `Request failed (${res.status})`, res.status, body?.code);
  }
  return res.json();
}

const jsonBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export const getMyKey = () => req<UserKeyResponse>("/api/keys/me");
export const putMyKey = (record: UserKeyRecord) => req<{ ok: true }>("/api/keys/me", jsonBody("PUT", record));
export const putPins = (pins: WrappedKey) => req<{ ok: true }>("/api/keys/me/pins", jsonBody("PUT", { pins }));

export const shareWorkspaceRequest = (
  workspaceId: string,
  body: {
    wrappedKey: PersonWrap;
    envKeys: { projectId: string; environment: string; adminWrapped: WrappedKey }[];
    versions: { id: string; environment: string; blob: EncryptedBlob }[];
  },
) => req<{ id: string; team: TeamInfo }>(`/api/workspaces/${workspaceId}/team`, jsonBody("POST", body));

export const getWorkspaceKeys = (workspaceId: string) => req<WorkspaceKeysResponse>(`/api/workspaces/${workspaceId}/keys`);

export const createEnvKey = (
  projectId: string,
  body: { environment: string; gen: 1; workspaceGen: number; adminWrapped: WrappedKey },
) => req<{ id: string }>(`/api/projects/${projectId}/env-keys`, jsonBody("POST", body));

export const getMembers = (workspaceId: string) => req<TeamMembersResponse>(`/api/workspaces/${workspaceId}/members`);

export const createInvites = (
  workspaceId: string,
  body: { emails: string[]; role: "admin" | "member"; preset: MemberPreset; grants?: CustomGrant[] },
) =>
  req<{ invites: { id: string; email: string; token: string }[]; skipped: string[]; expiresAt: string }>(
    `/api/workspaces/${workspaceId}/invites`,
    jsonBody("POST", body),
  );
export const cancelInvite = (workspaceId: string, inviteId: string) =>
  req(`/api/workspaces/${workspaceId}/invites/${inviteId}`, { method: "DELETE" });

export interface RotationNeeded {
  workspace: boolean;
  envKeys: { projectId: string; environment: string }[];
}

export const updateMember = (
  workspaceId: string,
  userId: string,
  body: { role?: "admin" | "member"; preset?: MemberPreset; grants?: CustomGrant[] },
) => req<{ ok: true; rotate: RotationNeeded }>(`/api/workspaces/${workspaceId}/members/${userId}`, jsonBody("PATCH", body));
export const removeMember = (workspaceId: string, userId: string) =>
  req<{ ok: true; rotate: RotationNeeded }>(`/api/workspaces/${workspaceId}/members/${userId}`, { method: "DELETE" });

export const getPending = (workspaceId: string) => req<PendingWraps>(`/api/workspaces/${workspaceId}/pending`);
export const putWraps = (
  workspaceId: string,
  body: {
    workspace: { userId: string; wrap: PersonWrap }[];
    grants: { userId: string; projectId: string; environment: string; wrap: PersonWrap }[];
  },
) => req<{ ok: true; stored: number }>(`/api/workspaces/${workspaceId}/wraps`, jsonBody("PUT", body));

export const rotateKeys = (workspaceId: string, plan: RotationPlan) =>
  req<{ ok: true; workspaceGen: number }>(`/api/workspaces/${workspaceId}/rotate`, jsonBody("POST", plan));

export const moveProjectRequest = (
  projectId: string,
  body: {
    targetWorkspaceId: string;
    envKeys: { environment: string; adminWrapped: WrappedKey; workspaceGen: number }[];
    versions: { id: string; blob: EncryptedBlob; keyGen?: number }[];
  },
) => req<{ ok: true; workspaceId: string }>(`/api/projects/${projectId}/move`, jsonBody("POST", body));

export interface InvitePreview {
  workspaceName: string;
  inviterName: string;
  role: "admin" | "member";
  preset: MemberPreset;
  emailMatches: boolean;
}
export const getInvite = (token: string) => req<InvitePreview>(`/api/invites/${encodeURIComponent(token)}`);
export const acceptInvite = (token: string) =>
  req<{ ok: true; workspaceId: string }>(`/api/invites/${encodeURIComponent(token)}/accept`, { method: "POST" });

export type { EnvKeyGeneration };
