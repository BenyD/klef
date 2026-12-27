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
      preview="Your vault is ready. Set it up in three steps."
      footer="Sent once, when you create your account."
    >
      <Title>Welcome to Klef, {name}</Title>
      <Para>
        Your env files are encrypted in your browser. This is all Klef and your coding agent ever see.
      </Para>
      <MaskedFile name=".env.local" keys={["DATABASE_URL", "STRIPE_SECRET_KEY", "OPENAI_API_KEY"]} />
      <Steps
        steps={[
          { text: "Create a project and paste in an env file." },
          { text: "Link your repo and set up your coding agent.", command: "npx @klefsh/cli setup" },
          { text: "Run your app with its variables.", command: "npx @klefsh/cli run -- npm run dev" },
        ]}
      />
      <Action href={`${origin}/app`}>Open your vault</Action>
      <Note>
        Save your recovery key somewhere safe. We can't reset your vault for you. Any questions, just reply.
      </Note>
    </EmailLayout>
  );
}

Welcome.PreviewProps = { name: "Beny", origin: "https://klef.sh" } satisfies WelcomeProps;
