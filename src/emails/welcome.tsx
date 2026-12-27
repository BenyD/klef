import { Action, EmailLayout, type EmailBase, MaskedFile, Note, Para, Steps, Title } from "./layout.tsx";

export interface WelcomeProps extends EmailBase {
  name: string;
}

export const welcomeSubject = () => "Welcome to Klef";

/** Sent once, after an account's first sign-in. */
export default function Welcome({ name, origin = "https://klef.sh" }: WelcomeProps) {
  return (
    <EmailLayout
      origin={origin}
      context="Your account"
      preview="Your vault is ready. Three steps to your first synced .env."
      footer="You get this once, because you created a Klef account."
    >
      <Title>Welcome to Klef, {name}</Title>
      <Para>
        Your env files are encrypted in your browser before they leave it. This is all Klef ever sees, and all your
        coding agent sees.
      </Para>
      <MaskedFile name=".env.local" keys={["DATABASE_URL", "STRIPE_SECRET_KEY", "OPENAI_API_KEY"]} />
      <Steps
        steps={[
          { text: "Create a project and paste in an env file." },
          { text: "In your repo, link the project and set up your coding agent.", command: "npx @klefsh/cli setup" },
          { text: "Run your app with the values in place.", command: "npx @klefsh/cli run -- npm run dev" },
        ]}
      />
      <Action href={`${origin}/app`}>Open your vault</Action>
      <Note>
        Keep your recovery key somewhere safe. Nobody can reset a vault, us included. Stuck? Reply to this email and a
        person answers.
      </Note>
    </EmailLayout>
  );
}

Welcome.PreviewProps = { name: "Beny", origin: "https://klef.sh" } satisfies WelcomeProps;
