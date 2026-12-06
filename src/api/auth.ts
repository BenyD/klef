import { betterAuth, type BetterAuthOptions } from "better-auth";
import { passkey } from "@better-auth/passkey";
import { defaultPasskeyName } from "./passkey-name.ts";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { assertCanCreateAccount } from "./self-host-accounts.ts";
import { lastUnlockMethodRefusal } from "./unlock-methods.ts";
import { prepareAccountDeletion } from "./team-access.ts";
import { sendWelcome } from "./account-mail.ts";
import { trackMilestone } from "./telemetry.ts";

/**
 * Inputs that differ between the runtime (Cloudflare D1) and offline schema
 * generation (better-sqlite3). Everything else lives in `buildAuthOptions` so
 * the two can never drift apart.
 */
export interface AuthDeps {
  database: BetterAuthOptions["database"];
  secret: string;
  /** Full origin, e.g. http://localhost:5173 — used for baseURL + passkey RP. */
  baseURL: string;
  google: { clientId: string; clientSecret: string };
  github: { clientId: string; clientSecret: string };
  /**
   * Runs before an account is deleted; throwing stops the deletion. Teams
   * refuse here when an owner would take a team with other people in it
   * (team-access.ts).
   */
  beforeDeleteUser?: (userId: string) => Promise<void>;
  /**
   * Runs before a new account is created, with the address it is for;
   * throwing refuses it. The runtime keeps a self-hosted server invite-only
   * here (self-host-accounts.ts).
   */
  beforeCreateUser?: (user: { email?: string }) => Promise<void>;
  /** Runs once a new account exists; the runtime sends the welcome email here. */
  afterCreateUser?: (user: { id: string; name: string; email: string }) => Promise<void>;
  /**
   * Runs before a passkey is deleted, with its owner and id; a returned
   * message refuses the deletion. The runtime refuses deleting the vault's
   * last way to unlock here (unlock-methods.ts).
   */
  beforeDeletePasskey?: (userId: string, passkeyId: string) => Promise<string | null>;
}

/**
 * How long a sign-in lasts. Sliding: a session used at least once a day keeps
 * extending, so a returning user on the same device is not sent back to
 * sign-in. Better Auth's default is 7 days, which signed out anyone who
 * skipped a week. This is the auth gate only; the vault still needs unlocking.
 */
export const SESSION_EXPIRES_IN_SECONDS = 60 * 60 * 24 * 30;
/** Refresh the expiry at most once a day, not on every request. */
export const SESSION_UPDATE_AGE_SECONDS = 60 * 60 * 24;
/**
 * How long a signed copy of the session in a cookie stands in for the D1
 * lookup. Every API call checks the session; without the cache each one is a
 * database round trip. The cost: a session revoked elsewhere (signed out on
 * another device, deleted) still works on this one for up to this long.
 */
export const SESSION_COOKIE_CACHE_SECONDS = 5 * 60;

export function buildAuthOptions(deps: AuthDeps): BetterAuthOptions {
  const url = new URL(deps.baseURL);
  return {
    appName: "Klef",
    database: deps.database,
    secret: deps.secret,
    baseURL: deps.baseURL,
    // Login methods (the auth gate, separate from the crypto unlock gate):
    // Google/GitHub OAuth to sign up or sign in, passkeys to sign in. The
    // master passphrase still decrypts data and never touches the server.
    // Account deletion needs a fresh session. Every app table (vault,
    // workspaces, and Better Auth's own) cascades from user(id), so the one
    // DELETE wipes all of the account's data.
    user: {
      deleteUser: {
        enabled: true,
        beforeDelete: deps.beforeDeleteUser ? (user) => deps.beforeDeleteUser!(user.id) : undefined,
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            await deps.beforeCreateUser?.({ email: user?.email });
          },
          after: async (user) => {
            await deps.afterCreateUser?.(user);
          },
        },
      },
    },
    // Deleting a passkey also deletes its vault unlock wrap (FK cascade), so
    // the passkey plugin's delete is checked before it runs. The plugin's own
    // middleware (session, ownership) runs after this, so the session is read
    // here too; with none, the plugin refuses on its own.
    hooks: deps.beforeDeletePasskey
      ? {
          before: createAuthMiddleware(async (ctx) => {
            if (ctx.path !== "/passkey/delete-passkey") return;
            const id = (ctx.body as { id?: unknown } | undefined)?.id;
            if (typeof id !== "string") return;
            const session = await getSessionFromCtx(ctx);
            if (!session) return;
            const refusal = await deps.beforeDeletePasskey!(session.user.id, id);
            if (refusal) throw new APIError("CONFLICT", { message: refusal, code: "LAST_UNLOCK_METHOD" });
          }),
        }
      : undefined,
    session: {
      expiresIn: SESSION_EXPIRES_IN_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS,
      cookieCache: { enabled: true, maxAge: SESSION_COOKIE_CACHE_SECONDS },
    },
    socialProviders: {
      google: {
        clientId: deps.google.clientId,
        clientSecret: deps.google.clientSecret,
      },
      github: {
        clientId: deps.github.clientId,
        clientSecret: deps.github.clientSecret,
      },
    },
    plugins: [
      passkey({
        rpID: url.hostname,
        rpName: "Klef",
        origin: url.origin,
        // Registration is session-only: passkeys are added from settings by a
        // signed-in user. Sign-up happens with Google or GitHub OAuth first.
        registration: {
          // Ask authenticators to enable PRF on new credentials so they can
          // later be enrolled for vault unlock (see lib/passkey-prf.ts). The
          // secret itself is only ever derived client-side. hmacCreateSecret
          // is the CTAP2 flag PRF rides on for security keys; the `prf` spread
          // is cast because simplewebauthn's extension types lag WebAuthn L3.
          extensions: {
            hmacCreateSecret: true,
            ...({ prf: {} } as object),
          },
          afterVerification: async ({ verification }) => {
            // Stored label for the new credential ("iCloud Keychain · Jul
            // 2026"). A client-supplied name would take precedence, but Klef
            // never sends one; unknown AAGUIDs stay unnamed and the UI falls
            // back to its own display mapping.
            const name = defaultPasskeyName(
              verification.registrationInfo?.aaguid,
            );
            return name ? { name } : undefined;
          },
        },
      }),
    ],
  };
}

/** Runtime auth instance — instantiated per request because bindings come from `env`. */
export function createAuth(env: Env) {
  return betterAuth(
    buildAuthOptions({
      database: env.DB,
      secret: env.BETTER_AUTH_SECRET,
      baseURL: env.BETTER_AUTH_URL,
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
      },
      github: {
        clientId: env.GITHUB_CLIENT_ID,
        clientSecret: env.GITHUB_CLIENT_SECRET,
      },
      beforeCreateUser: (user) => assertCanCreateAccount(env, user.email),
      afterCreateUser: async (user) => {
        await Promise.all([sendWelcome(env, user), trackMilestone(env, { event: "account_created" })]);
      },
      beforeDeletePasskey: (userId, passkeyId) => lastUnlockMethodRefusal(env.DB, userId, passkeyId),
      beforeDeleteUser: async (userId) => {
        const refusal = await prepareAccountDeletion(env.DB, userId);
        if (refusal) throw new APIError("BAD_REQUEST", { message: refusal });
      },
    }),
  );
}

export type Auth = ReturnType<typeof createAuth>;
