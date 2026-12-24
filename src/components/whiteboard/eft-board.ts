// The EFT test flow as a board: Finn's feedback diagram (the EftTestFlow story
// in src/components/diagram-ui-examples.stories.tsx), redesigned for the
// whiteboard. A left-to-right flow in one row of phases, each phase a frame
// in its own colour, with the diagnosis below the test and the two feedback
// loops dashed around the outside, so no connector crosses another. The top
// left stays clear for the board's own menu button.
import type { Board, Connector, Item } from "@finnformica/whiteboard"

const step = (
  id: string,
  parent: string,
  text: string,
  x: number,
  y: number,
  colour: Item["colour"],
  extra: Partial<Item> = {},
): Item => ({
  id,
  kind: "rect",
  parent,
  x,
  y,
  width: 240,
  height: 80,
  text,
  colour,
  size: "M",
  ...extra,
})

const frame = (
  id: string,
  text: string,
  x: number,
  y: number,
  width: number,
  height: number,
  colour: Item["colour"],
): Item => ({ id, kind: "frame", x, y, width, height, text, colour, size: "M" })

const note = (
  id: string,
  parent: string,
  text: string,
  x: number,
  y: number,
  author: string,
): Item => ({
  id,
  kind: "sticky",
  parent,
  x,
  y,
  width: 120,
  height: 120,
  text,
  colour: "yellow",
  size: "S",
  author,
})

const flow = (id: string, from: string, to: string, extra: Partial<Connector> = {}): Connector => ({
  id,
  from,
  to,
  colour: "black",
  line: "solid",
  weight: "thin",
  start: "none",
  end: "arrow",
  route: "elbow",
  hop: "none",
  ...extra,
})

/** A feedback loop: dashed, orange, curved, an open arrow head. */
const loop = (id: string, from: string, to: string, extra: Partial<Connector> = {}): Connector =>
  flow(id, from, to, { colour: "orange", line: "dashed", end: "open", ...extra })

export const EFT_BOARD: Board = {
  items: [
    // Title
    {
      id: "title",
      kind: "text",
      x: 80,
      y: 16,
      width: 480,
      height: 48,
      text: "EFT test flow",
      colour: "black",
      size: "L",
      fit: "height",
    },
    {
      id: "subtitle",
      kind: "text",
      x: 80,
      y: 56,
      width: 560,
      height: 32,
      text: "From a requirement change to the release note. Hand-offs travel as Jira tickets.",
      colour: "black",
      size: "M",
      fit: "height",
    },
    // Phase frames, one row, left to right
    frame("propose", "Propose", 0, 160, 352, 288, "violet"),
    frame("build", "Build", 416, 160, 352, 288, "blue"),
    frame("test", "Test", 832, 160, 352, 448, "green"),
    frame("report", "Report", 1248, 160, 352, 512, "pink"),
    frame("diagnose", "Diagnose", 832, 672, 656, 304, "orange"),
    // Propose
    {
      id: "start",
      kind: "pill",
      parent: "propose",
      x: 56,
      y: 48,
      width: 240,
      height: 56,
      text: "Requirement change",
      colour: "violet",
      size: "M",
      weight: "medium",
    },
    step("propose-step", "propose", "Propose update to requirement", 56, 160, "violet"),
    // Build
    note("jira-build", "build", "Jira ticket: the change, its owner and due date", 176, 24, "Finn"),
    step("implement", "build", "Implement update to firmware or hardware", 56, 160, "blue"),
    // Test
    note("jira-test", "test", "Flow Test holds the file, result and observations", 176, 24, "Finn"),
    step("run", "test", "Run test", 56, 160, "green"),
    {
      id: "passfail",
      kind: "diamond",
      parent: "test",
      x: 96,
      y: 296,
      width: 160,
      height: 128,
      text: "Pass or fail?",
      colour: "green",
      size: "M",
    },
    // Report
    {
      id: "done",
      kind: "pill",
      parent: "report",
      x: 56,
      y: 48,
      width: 240,
      height: 56,
      text: "Release note",
      colour: "pink",
      size: "M",
      weight: "medium",
    },
    step("alert", "report", "Alert relevant parties", 56, 320, "pink"),
    // Diagnose: the analysis on the left, its two inputs grouped on the right
    step("root", "diagnose", "Root cause analysis", 56, 112, "orange"),
    step("other", "inputs", "Run other tests to gather more data", 360, 40, "orange", {
      height: 72,
      align: "left",
      line: "dashed",
    }),
    step("logs", "inputs", "Logs, telemetry, teardown", 360, 176, "orange", {
      height: 72,
      align: "left",
      line: "dashed",
    }),
  ],
  groups: [{ id: "inputs", parent: "diagnose" }],
  connectors: [
    flow("c-start", "start", "propose-step"),
    flow("c-propose", "propose-step", "implement", { label: "Jira", route: "straight" }),
    flow("c-implement", "implement", "run", { label: "Jira", route: "straight" }),
    flow("c-run", "run", "passfail", { label: "Result and observations" }),
    flow("c-pass", "passfail", "alert", {
      label: "Pass",
      colour: "green",
      weight: "medium",
      route: "straight",
    }),
    flow("c-alert", "alert", "done", { colour: "pink" }),
    flow("c-fail", "passfail", "root", {
      label: "Fail",
      colour: "orange",
      weight: "medium",
      labelAt: 0.28,
    }),
    flow("c-other", "other", "root", {
      label: "Jira",
      colour: "orange",
      fromAnchor: { x: 0, y: 0.5 },
      toAnchor: { x: 1, y: 0.5 },
    }),
    flow("c-logs", "logs", "root", {
      colour: "orange",
      fromAnchor: { x: 0, y: 0.5 },
      toAnchor: { x: 1, y: 0.5 },
    }),
    loop("c-fix", "root", "implement", {
      label: "Fix: Jira",
      route: "curved",
      fromAnchor: { x: 0, y: 0.5 },
      toAnchor: { x: 0.5, y: 1 },
    }),
    loop("c-rethink", "root", "propose-step", {
      label: "Requirement was wrong: Jira",
      fromAnchor: { x: 0.5, y: 1 },
      toAnchor: { x: 0, y: 0.5 },
      labelAt: 0.3,
    }),
  ],
}
