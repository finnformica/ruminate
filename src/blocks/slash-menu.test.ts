import { describe, expect, test } from "vitest"
import {
  applySlashItem,
  findSlashTrigger,
  parseDateShortcut,
  slashGroupOf,
  slashMenuItems,
  toInsertedDate,
  type SlashItem,
} from "./slash-menu"

// Tuesday 8 September 2026, midday local time.
const NOW = new Date(2026, 8, 8, 12)

const iso = (date: Date | null) =>
  date
    ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
        date.getDate(),
      ).padStart(2, "0")}`
    : null

describe("findSlashTrigger", () => {
  test("a slash at the start of the text opens with an empty query", () => {
    expect(findSlashTrigger("/", 1)).toEqual({ start: 0, query: "" })
  })

  test("the query is the text between the slash and the caret", () => {
    expect(findSlashTrigger("call mum /tom", 13)).toEqual({ start: 9, query: "tom" })
    expect(findSlashTrigger("/next week on friday", 20)).toEqual({
      start: 0,
      query: "next week on friday",
    })
  })

  test("text after the caret is not part of the query", () => {
    expect(findSlashTrigger("/tom and more", 4)).toEqual({ start: 0, query: "tom" })
  })

  test("a slash inside a word never triggers", () => {
    expect(findSlashTrigger("and/or", 6)).toBeNull()
    expect(findSlashTrigger("https://example.com", 8)).toBeNull()
  })

  test("a space straight after the slash closes it (literal slash)", () => {
    expect(findSlashTrigger("/ ", 2)).toBeNull()
  })

  test("the caret must be after the slash on the same line", () => {
    expect(findSlashTrigger("/tom", 0)).toBeNull()
    expect(findSlashTrigger("/tom\nx", 6)).toBeNull()
  })

  test("a long phrase is prose, not a command", () => {
    expect(findSlashTrigger("/" + "a".repeat(41), 42)).toBeNull()
  })
})

describe("parseDateShortcut", () => {
  test("the everyday shortcuts", () => {
    expect(iso(parseDateShortcut("today", NOW))).toBe("2026-09-08")
    expect(iso(parseDateShortcut("Tomorrow", NOW))).toBe("2026-09-09")
    expect(iso(parseDateShortcut("yesterday", NOW))).toBe("2026-09-07")
    expect(iso(parseDateShortcut("next week", NOW))).toBe("2026-09-15")
    expect(iso(parseDateShortcut("in 2 weeks", NOW))).toBe("2026-09-22")
    expect(iso(parseDateShortcut("3 days ago", NOW))).toBe("2026-09-05")
  })

  test("weekdays", () => {
    expect(iso(parseDateShortcut("friday", NOW))).toBe("2026-09-11")
    expect(iso(parseDateShortcut("next friday", NOW))).toBe("2026-09-18")
  })

  test("'next week on <day>' means that day of the following week", () => {
    expect(iso(parseDateShortcut("next week on friday", NOW))).toBe("2026-09-18")
    expect(iso(parseDateShortcut("next week  on Fri", NOW))).toBe("2026-09-18")
    expect(iso(parseDateShortcut("next week monday", NOW))).toBe("2026-09-14")
    expect(iso(parseDateShortcut("monday next week", NOW))).toBe("2026-09-14")
    expect(iso(parseDateShortcut("sunday of next week", NOW))).toBe("2026-09-20")
  })

  test("explicit dates", () => {
    expect(iso(parseDateShortcut("1 oct", NOW))).toBe("2026-10-01")
    expect(iso(parseDateShortcut("2026-12-25", NOW))).toBe("2026-12-25")
  })

  test("prose and bare months stay text", () => {
    expect(parseDateShortcut("", NOW)).toBeNull()
    expect(parseDateShortcut("meeting", NOW)).toBeNull()
    expect(parseDateShortcut("march notes", NOW)).toBeNull()
    expect(parseDateShortcut("may", NOW)).toBeNull()
    expect(parseDateShortcut("next week on someday", NOW)).toBeNull()
  })
})

describe("slashMenuItems", () => {
  const labels = (items: SlashItem[]) => items.map((item) => item.label)

  test("an empty query lists every date shortcut, then every block type", () => {
    expect(labels(slashMenuItems("", NOW))).toEqual([
      "Today",
      "Tomorrow",
      "Yesterday",
      "Next week",
      "Last week",
      "Text",
      "Bullet list",
      "Numbered list",
      "To-do",
      "Heading",
      "Quote",
      "Code",
      "Query",
      "Diagram",
    ])
  })

  test("date rows carry the resolved date", () => {
    const [today, tomorrow] = slashMenuItems("", NOW)
    expect(today).toMatchObject({ kind: "date", date: "2026-09-08", detail: "Tue, Sep 8" })
    expect(tomorrow).toMatchObject({ kind: "date", date: "2026-09-09" })
  })

  test("filters by word prefix across both groups", () => {
    expect(labels(slashMenuItems("t", NOW))).toEqual(["Today", "Tomorrow", "Text", "To-do"])
    expect(labels(slashMenuItems("tom", NOW))).toEqual(["Tomorrow"])
    expect(labels(slashMenuItems("list", NOW))).toEqual(["Bullet list", "Numbered list"])
    expect(labels(slashMenuItems("week", NOW))).toEqual(["Next week", "Last week"])
  })

  test("keywords and hyphen-free spellings find block types", () => {
    expect(labels(slashMenuItems("task", NOW))).toEqual(["To-do"])
    expect(labels(slashMenuItems("todo", NOW))).toEqual(["To-do"])
    expect(labels(slashMenuItems("h1", NOW))).toEqual(["Heading"])
  })

  test("a phrase that resolves to a date adds a row for it", () => {
    const items = slashMenuItems("friday next week", NOW)
    expect(items).toEqual([
      {
        kind: "date",
        id: "date:parsed",
        label: "Fri, Sep 18",
        detail: "in 10 days",
        date: "2026-09-18",
      },
    ])
  })

  test("a fixed shortcut is not listed twice when the phrase resolves to it", () => {
    const items = slashMenuItems("today", NOW)
    expect(items.map((item) => item.id)).toEqual(["date:Today"])
  })

  test("prose matches nothing, so the menu closes", () => {
    expect(slashMenuItems("meeting notes", NOW)).toEqual([])
  })
})

describe("toInsertedDate", () => {
  test("writes the day first", () => {
    expect(toInsertedDate("2026-09-09")).toBe("09-09-2026")
    expect(toInsertedDate("2026-12-25")).toBe("25-12-2026")
  })
})

describe("applySlashItem", () => {
  const tomorrow: SlashItem = {
    kind: "date",
    id: "date:Tomorrow",
    label: "Tomorrow",
    detail: "Wed, Sep 9",
    date: "2026-09-09",
  }
  const heading: SlashItem = {
    kind: "block",
    id: "block:h1",
    label: "Heading",
    type: "h1",
  }
  const text: SlashItem = { kind: "block", id: "block:text", label: "Text", type: "text" }

  test("a date replaces the /phrase and leaves the caret after it", () => {
    const result = applySlashItem("call mum /tom", { start: 9, query: "tom" }, tomorrow)
    expect(result).toEqual({ text: "call mum 09-09-2026", caret: 19 })
  })

  test("text after the caret is kept", () => {
    const result = applySlashItem("/tom and more", { start: 0, query: "tom" }, tomorrow)
    expect(result).toEqual({ text: "09-09-2026 and more", caret: 10 })
  })

  test("a block type sets the type and drops the /phrase", () => {
    const result = applySlashItem("plan /head", { start: 5, query: "head" }, heading)
    expect(result).toEqual({ text: "plan ", type: "h1", caret: 5 })
  })

  test("Text turns the block back into a paragraph", () => {
    const result = applySlashItem("/text", { start: 0, query: "text" }, text)
    expect(result).toEqual({ text: "", type: "text", caret: 0 })
  })
})

describe("code in the turn-into list", () => {
  test("offers Code for /code and /snippet", () => {
    for (const q of ["code", "snip", "fence"]) {
      const items = slashMenuItems(q, new Date("2026-01-01"))
      expect(items.some((item) => item.kind === "block" && item.type === "code")).toBe(true)
    }
  })
})

describe("image option", () => {
  test("is offered only where images are switched on", () => {
    const labels = (items: SlashItem[]) => items.map((item) => item.label)
    expect(labels(slashMenuItems("ima", NOW))).toEqual([])
    expect(labels(slashMenuItems("ima", NOW, { images: true }))).toEqual(["Image"])
    expect(labels(slashMenuItems("photo", NOW, { images: true }))).toEqual(["Image"])
  })
})

describe("diagram option", () => {
  const labels = (items: SlashItem[]) => items.map((item) => item.label)

  test("answers to diagram and whiteboard, and nothing about boards", () => {
    expect(labels(slashMenuItems("diagram", NOW))).toEqual(["Diagram"])
    expect(labels(slashMenuItems("dia", NOW))).toEqual(["Diagram"])
    expect(labels(slashMenuItems("whiteboard", NOW))).toEqual(["Diagram"])
    expect(labels(slashMenuItems("board", NOW))).toEqual([])
  })

  test("a pick drops the /phrase and makes the row a diagram", () => {
    const [item] = slashMenuItems("diagram", NOW)
    expect(item).toEqual({ kind: "block", id: "block:diagram", label: "Diagram", type: "diagram" })
    expect(applySlashItem("/diagram", { start: 0, query: "diagram" }, item)).toEqual({
      text: "",
      type: "diagram",
      caret: 0,
    })
  })
})

describe("the board and tracker actions", () => {
  const labels = (items: SlashItem[]) => items.map((item) => item.label)

  test("Board and Tracker are offered where the host can make them", () => {
    expect(labels(slashMenuItems("board", NOW))).toEqual([])
    expect(labels(slashMenuItems("board", NOW, { make: true }))).toEqual(["Board"])
    expect(labels(slashMenuItems("tracker", NOW, { make: true }))).toEqual(["Tracker"])
  })

  test("Link board is offered where the editor has a note of the reader's own", () => {
    expect(labels(slashMenuItems("link", NOW, { make: true }))).toEqual([])
    expect(labels(slashMenuItems("board", NOW, { boards: true }))).toEqual(["Link board"])
    expect(labels(slashMenuItems("board", NOW, { boards: true, make: true }))).toEqual([
      "Board",
      "Link board",
    ])
  })

  test("sit under Insert, after the block types", () => {
    const items = slashMenuItems("", NOW, { boards: true, make: true })
    expect(items.slice(-3).map(slashGroupOf)).toEqual(["Insert", "Insert", "Insert"])
    expect(items.slice(-3)).toEqual([
      { kind: "action", id: "action:board", label: "Board", action: "board" },
      { kind: "action", id: "action:tracker", label: "Tracker", action: "tracker" },
      { kind: "action", id: "action:linkBoard", label: "Link board", action: "linkBoard" },
    ])
  })

  test("neither a board nor a tracker is a type to turn a block into", () => {
    const items = slashMenuItems("", NOW, { images: true, boards: true, make: true })
    const types = items.flatMap((item) => (item.kind === "block" ? [item.type] : []))
    expect(types).not.toContain("board")
    expect(types).not.toContain("tracker")
  })

  test("answer to their own words", () => {
    const on = { boards: true, make: true }
    expect(labels(slashMenuItems("new b", NOW, on))).toEqual(["Board"])
    expect(labels(slashMenuItems("habit", NOW, on))).toEqual(["Tracker"])
    for (const q of ["link b", "existing"]) {
      expect(labels(slashMenuItems(q, NOW, on))).toEqual(["Link board"])
    }
  })

  test("a pick drops the /phrase and names the action", () => {
    const tracker: SlashItem = {
      kind: "action",
      id: "action:tracker",
      label: "Tracker",
      action: "tracker",
    }
    expect(applySlashItem("plan /tra", { start: 5, query: "tra" }, tracker)).toEqual({
      text: "plan ",
      action: "tracker",
      caret: 5,
    })
  })
})
