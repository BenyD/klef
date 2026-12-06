import type { ComponentType } from "react";
import "./kit/stageshow.css";
import "./klef.css";
import "./scenes/scenes.css";
import { Workflow } from "./scenes/Workflow";
import { Dashboard } from "./scenes/Dashboard";
import { Agent } from "./scenes/Agent";
import { Search } from "./scenes/Search";
import { Leak } from "./scenes/Leak";
import { Share } from "./scenes/Share";
import { Teams } from "./scenes/Teams";
import { Run } from "./scenes/Run";

export const SCENES: Record<string, ComponentType> = {
  workflow: Workflow,
  dashboard: Dashboard,
  agent: Agent,
  search: Search,
  leak: Leak,
  share: Share,
  teams: Teams,
  run: Run,
};
