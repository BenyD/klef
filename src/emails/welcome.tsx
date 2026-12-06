import { Action, Divider, EmailLayout, type EmailBase, Para, Step, Title } from "./layout.tsx";

export interface WelcomeProps extends EmailBase {
  name: string;
}

export const welcomeSubject = () => "Welcome to Klef";

/** Sent once, after an account's first sign-in. */
export default function Welcome({ name, origin = "https://klef.sh" }: WelcomeProps) {
  return (
    <EmailLayout
      origin={origin}
      preview="Your vault is ready. Three steps to your first synced .env."
      footer="You get this once, because you created a Klef account."
    >
      <Title>Welcome to Klef, {name}</Title>
      <Para>
        Your .env files are encrypted in your browser before they leave it. Klef never sees a value, and neither does
        your coding agent.
      </Para>
      <Step n={1}>Create a project and paste in an env file.</Step>
      <Step n={2} command="npx @klefsh/cli setup">
        In your repo, link the project and set up your coding agent.
      </Step>
      <Step n={3} command="klef run -- npm run dev">
        Run your app with the values. Your agent can too, without ever reading them.
      </Step>
      <Action href={`${origin}/app`}>Open your vault</Action>
      <Divider />
      <Para muted>
        Lost your passphrase? Nobody can reset it, us included. Keep your recovery key somewhere safe. Questions go to
        hello@klef.sh, and a person answers.
      </Para>
    </EmailLayout>
  );
}

Welcome.PreviewProps = { name: "Beny", origin: "https://klef.sh" } satisfies WelcomeProps;
