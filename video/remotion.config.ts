import { Config } from "@remotion/cli/config";

// Remotion's own headless shell can't be downloaded here; use the installed Chrome.
Config.setBrowserExecutable("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
