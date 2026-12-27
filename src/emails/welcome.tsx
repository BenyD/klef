import { Action, EmailLayout, type EmailBase, Note, Para, Part, Steps, Title } from "./layout.tsx";

export interface WelcomeProps extends EmailBase {
  name: string;
}

export const welcomeSubject = () => "Welcome to Klef";

/** Sent once, after an account's first sign-in. */
export default function Welcome({ name, origin = "https://klef.sh" }: WelcomeProps) {
  return (
    <EmailLayout
      origin={origin}
      preview="Your vault is ready. Set it up in three steps."
      footer="You got this because you created a Klef account."
    >
      <Title>Welcome to Klef, {name}</Title>
      <Para>
        Klef keeps your env files in one place and shares them with your teammates and your other machines. They're
        encrypted in your browser, so we can never read them.
      </Para>
      <Action href={`${origin}/app`}>Open your vault</Action>
      <Part title="Get set up in three steps">
        <Steps
          steps={[
            { text: "Create a project and paste in an env file." },
            { text: "Link your repo and set up your coding agent.", command: "npx @klefsh/cli setup" },
            { text: "Run your app with its variables.", command: "npx @klefsh/cli run -- npm run dev" },
          ]}
        />
      </Part>
      <Part title="Save your recovery key">
        <Note>If you forget your passphrase, your recovery key gets you back in. We can't reset your passphrase for you.</Note>
      </Part>
    </EmailLayout>
  );
}

Welcome.PreviewProps = { name: "Beny", origin: "https://klef.sh" } satisfies WelcomeProps;
