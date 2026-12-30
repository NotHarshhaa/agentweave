// Serves the API with an invented shop's data, for the screenshots of the dashboard:
//   node apps/dashboard/scripts/screenshots.mjs
// The database is in memory, and no model is ever called. Nothing here touches a real installation.
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers";
import { defineAgent } from "@agentweave/agent-core";
import {
  ApiKeyStore,
  AuditLog,
  BudgetStore,
  McpServerStore,
  OrganizationStore,
  PriceStore,
  UsageStore,
  UserStore,
} from "@agentweave/database";
import { openPglite } from "@agentweave/database/testing";
import { ToolCatalog } from "@agentweave/mcp";
import { createDefaultProviderRegistry } from "@agentweave/providers";
import { calculatorTool, ToolRegistry } from "@agentweave/tool-registry";
import { serve } from "@hono/node-server";
import { createApp } from "../dist/app.js";
import { authenticateWith } from "../dist/authenticate.js";
import { openProjectWith } from "../dist/project-services.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const now = Date.now();
const iso = (at) => new Date(at).toISOString();

/** The same numbers every time, so that pictures only change when the dashboard does. */
let seed = 7;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const between = (low, high) => Math.round(low + random() * (high - low));
const pick = (items) => items[Math.floor(random() * items.length)];

const database = await openPglite();
await database.migrate();
const { db } = database;
const sql = (query) => db.execute(query);

const users = new UserStore(db);
const keys = new ApiKeyStore(db);
const organizations = new OrganizationStore(db);
const mcpServers = new McpServerStore(db);
const budgets = new BudgetStore(db);
const prices = new PriceStore(db);
const auditLog = new AuditLog(db);
const providers = createDefaultProviderRegistry({});
const registry = new ToolRegistry().register(calculatorTool);

const openProject = openProjectWith({
  db,
  // Plays the part of the worker, for runs that are started in the dashboard.
  queue: {
    startRun: async (id) => void setTimeout(() => void play(id, Date.now(), returnQuestion), 200),
    wakeRun: async () => {},
  },
  providers,
  embed: async (_model, texts) => texts.map(() => [1, 0]),
  tools: new ToolCatalog({ registry, servers: mcpServers }),
});
const project = openProject("default");
const { store } = project;

/**
 * Records what a run did, as the worker would have. A call with `approval: "pending"` leaves it
 * waiting for a person.
 */
async function play(id, at, { steps, error }) {
  let sequence = 0;
  let time = at;
  const events = [];
  const add = (type, data, takes = 0) => {
    time += takes;
    events.push({
      id: randomUUID(),
      executionId: id,
      sequence: ++sequence,
      timestamp: iso(time),
      type,
      data,
    });
  };
  const { agent } = await store.getExecution(id);
  add("execution.started", { model: agent.model }, 120);
  let waiting = false;
  steps.forEach(({ text = "", ms = 1400, tokens = [900, 120], calls = [] }, index) => {
    const step = index + 1;
    add("agent.step.started", { step }, 40);
    if (text) add("agent.output.delta", { step, text }, ms * 0.6);
    const [inputTokens, outputTokens] = tokens;
    const usage = { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens };
    const finishReason = calls.length > 0 ? "tool-calls" : "stop";
    add("agent.step.completed", { step, text, finishReason, usage }, ms * 0.4);
    calls.forEach(({ tool, input, output, takes = 380, approval }, call) => {
      const fields = { step, toolCallId: `call_${step}_${call + 1}`, toolName: tool };
      if (approval) {
        const approvalId = randomUUID();
        add("tool.approval.requested", { ...fields, input, approvalId }, 20);
        if (approval === "pending") {
          waiting = true;
          return;
        }
        const decision = { approvalId, approved: true, decidedBy: approval };
        add("tool.approval.resolved", { ...fields, ...decision }, 95 * SECOND);
      }
      add("tool.call.started", { ...fields, input }, 20);
      add("tool.call.completed", { ...fields, output }, takes);
    });
  });
  if (error) add("agent.failed", { error }, 200);
  else if (!waiting) add("agent.completed", { text: steps.at(-1).text, finishReason: "stop" }, 20);
  await store.appendEvents(id, events);
  await sql(`update executions set created_at = '${iso(at)}' where id = '${id}'`);
  return time;
}

async function run(agentId, prompt, at, script, options = {}) {
  const { published } = await project.managedAgents.get(agentId);
  const id = randomUUID();
  await store.createExecution({
    id,
    agent: published.definition,
    agentVersion: published.version,
    input: { prompt },
    metadata: { source: "api" },
    durable: true,
    ...options,
  });
  await play(id, at, script);
  return id;
}

// People. Nobody signs in with these passwords: the screenshots use the session made here.
const password = randomUUID();
const people = [
  ["Maya Chen", "maya@example.com", "admin"],
  ["Leo Park", "leo@example.com", "member"],
  ["Ana Silva", "ana@example.com", "member"],
  ["Tom Weber", "tom@example.com", "member"],
];
let session;
for (const [name, email, role] of people) {
  const { token } = await users.createInvite(role, "Command line");
  const joined = await users.join(token, { name, email, password });
  session ??= joined;
}
await users.createInvite("member", "Maya Chen");
await organizations.rename("default", "Acme Store");
await organizations.updateProject("default", { name: "Customer support" });
await organizations.createProject("default", { id: "marketing", name: "Marketing" });
await organizations.createProject("default", { id: "operations", name: "Operations" });
await keys.create("Help center website", "member");
await keys.create("Nightly report job", "member");
await keys.create("CI evaluation", "member");

const models = {
  gemini: { provider: "google", modelId: "gemini-2.5-flash" },
  claude: { provider: "anthropic", modelId: "claude-haiku-4-5" },
  openai: { provider: "openai", modelId: "gpt-5-mini" },
};
for (const [model, inputPerMillion, outputPerMillion] of [
  [models.gemini, 0.3, 2.5],
  [models.claude, 1, 5],
  [models.openai, 0.25, 2],
]) {
  await prices.set({ ...model, inputPerMillion, outputPerMillion }, "Maya Chen");
}

const mcpTools = (server, tools) =>
  tools.map(([remoteName, description]) => ({
    name: `${server}__${remoteName}`,
    remoteName,
    description,
    inputSchema: { type: "object" },
  }));
for (const [id, name, tokenVariable, tools] of [
  [
    "shop",
    "Shop system",
    "AGENTWEAVE_MCP_SHOP",
    [
      ["get_order", "Finds an order by its number"],
      ["list_orders", "Lists the orders of a customer"],
      ["refund_order", "Refunds an order, fully or in part"],
      ["track_parcel", "Says where a parcel is now"],
    ],
  ],
  [
    "reviews",
    "Product reviews",
    null,
    [
      ["search_reviews", "Finds reviews by product, rating or words"],
      ["rating_summary", "Gives the average rating of each product"],
    ],
  ],
  [
    "calendar",
    "Team calendar",
    "AGENTWEAVE_MCP_CALENDAR",
    [
      ["find_time", "Finds a time at which everybody is free"],
      ["create_event", "Adds an event and invites people"],
    ],
  ],
]) {
  const url = `https://${id}.example.com/mcp`;
  await mcpServers.create({ id, name, url, tokenVariable }, mcpTools(id, tools));
}

for (const [id, name, description, entries] of [
  [
    "help-center",
    "Help center",
    "What customers are told about orders, shipping, returns and payment",
    [
      [
        "Returns and refunds",
        "Customers can return any item within 30 days. Refunds go back to the original payment method and take 3 to 5 working days.",
      ],
      [
        "Shipping times",
        "Standard shipping takes 2 to 4 working days, express shipping one. Orders placed before 2 pm leave the same day.",
      ],
      [
        "Damaged parcels",
        "Ask for a photo, then offer a new item or a full refund. The customer does not have to send the damaged item back.",
      ],
      ["Warranty", "All electric devices have a warranty of two years, counted from delivery."],
    ],
  ],
  [
    "style-guide",
    "Style guide",
    "How we write: tone, words we use, and words we avoid",
    [["Tone", "Friendly and short. Say what happens next. Never blame the customer."]],
  ],
]) {
  const embedding = { provider: "google", modelId: "gemini-embedding-001" };
  const memory = { id, name, description, embedding };
  await project.memory.store.create(memory, "Ana Silva");
  for (const [title, text] of entries) {
    await project.memory.library.save(memory, { title, text }, { createdBy: "Ana Silva" });
  }
}

const agents = [
  {
    id: "support-agent",
    name: "Support agent",
    description: "Answers customers, looks up orders and prepares refunds",
    model: models.gemini,
    instructions:
      "You help the customers of Acme Store.\n\n- Look up the order before you answer.\n- Search the help center for our rules. Never guess them.\n- Offer a refund only if the rules allow it.\n- Keep answers short and friendly, and say what happens next.",
    tools: [
      "memory__help-center__search",
      "shop__get_order",
      "shop__track_parcel",
      "shop__refund_order",
    ],
    permissions: {
      "memory__help-center__search": "allow",
      shop__get_order: "allow",
      shop__track_parcel: "allow",
      shop__refund_order: "ask",
    },
    execution: { maxSteps: 8, timeoutMs: 120_000 },
  },
  {
    id: "sales-analyst",
    name: "Sales analyst",
    description: "Finds out what sold well, and calculates the numbers",
    model: models.openai,
    instructions: "You analyze sales. Use the calculator for every sum.",
    tools: ["calculator", "shop__list_orders"],
    permissions: { shop__list_orders: "allow" },
  },
  {
    id: "review-reader",
    name: "Review reader",
    description: "Reads product reviews and says what customers like or miss",
    model: models.gemini,
    instructions: "You summarize product reviews. Quote the customers.",
    tools: ["reviews__search_reviews", "reviews__rating_summary"],
    permissions: { reviews__search_reviews: "allow", reviews__rating_summary: "allow" },
  },
  {
    id: "report-writer",
    name: "Report writer",
    description: "Turns notes into a report that people want to read",
    model: models.claude,
    instructions: "You write short reports. Start with what matters most.",
  },
  {
    id: "fact-checker",
    name: "Fact checker",
    description: "Compares a text with its sources and lists what does not fit",
    model: models.claude,
    instructions: "You check every number and claim of a text against its sources.",
  },
];
for (const definition of agents.map(defineAgent)) {
  const early = { ...definition, instructions: definition.instructions.split("\n")[0] };
  await project.managedAgents.create(early, "Maya Chen");
  await project.managedAgents.publish(definition.id);
  await project.managedAgents.updateDraft(definition);
  await project.managedAgents.publish(definition.id);
}

const order = (number, item, total) => ({
  number,
  item,
  total,
  status: "delivered",
  deliveredOn: iso(now - 6 * DAY).slice(0, 10),
});
const rules = {
  matches: [
    {
      title: "Returns and refunds",
      text: "Customers can return any item within 30 days. Refunds take 3 to 5 working days.",
      score: 0.91,
    },
  ],
};
const lookUp = (number, item, total, query) => [
  {
    text: "I'll look up the order and our rules for returns.",
    tokens: [1240, 96],
    calls: [
      {
        tool: "shop__get_order",
        input: { number },
        output: order(number, item, total),
        takes: 420,
      },
      { tool: "memory__help-center__search", input: { query }, output: rules, takes: 610 },
    ],
  },
];
const returnQuestion = {
  steps: [
    ...lookUp("A-1042", "Desk lamp", 49.9, "return an item"),
    {
      text: "Yes, you can still return the desk lamp. It was delivered 6 days ago, and you have **30 days** in total.\n\n1. Print the label from your order page.\n2. Hand in the parcel at any post office.\n3. You get **$49.90** back within 3 to 5 working days.",
      ms: 2300,
      tokens: [1910, 148],
    },
  ],
};
const refund = (approval) => ({
  steps: [
    ...lookUp("A-1187", "Coffee grinder", 89, "damaged parcel"),
    {
      text: "The grinder arrived broken, so our rules allow a full refund. I'll prepare it now.",
      tokens: [1985, 104],
      calls: [
        {
          tool: "shop__refund_order",
          input: { number: "A-1187", amount: 89, reason: "Arrived damaged" },
          output: { refunded: 89, reference: "R-5521" },
          approval,
        },
      ],
    },
    ...(approval === "pending"
      ? []
      : [
          {
            text: "I'm sorry about the broken grinder. I have refunded **$89.00**, and you will have it in 3 to 5 working days. You can keep the parcel.",
            tokens: [2140, 88],
          },
        ]),
  ],
});
const answer = (text, tokens, ms) => ({ steps: [{ text, tokens, ms }] });
const calculation = {
  steps: [
    {
      tokens: [860, 74],
      calls: [
        {
          tool: "calculator",
          input: { expression: "(48210 - 41630) / 41630 * 100" },
          output: { result: 15.8 },
          takes: 12,
        },
      ],
    },
    { text: "Sales went up by **15.8%** compared with last month.", tokens: [990, 42] },
  ],
};

// A month of everyday work, for the lists and charts.
const everyday = [
  ["support-agent", "Can I return my desk lamp?", returnQuestion],
  ["support-agent", "Where is my parcel? The order number is A-1093.", returnQuestion],
  ["support-agent", "The coffee grinder arrived broken", refund("Leo Park")],
  ["support-agent", "How long does express shipping take?", returnQuestion],
  ["sales-analyst", "How did sales change compared with last month?", calculation],
  ["sales-analyst", "Which product sold best this week?", calculation],
  [
    "review-reader",
    "What do customers say about the desk lamp?",
    answer("Customers like the warm light and miss a longer cable.", [3900, 310], 3100),
  ],
  [
    "report-writer",
    "Write the weekly report for the team",
    answer("A strong week: sales rose, and returns fell.", [2600, 720], 5200),
  ],
  [
    "fact-checker",
    "Check the numbers of the weekly report",
    answer("All seven numbers match the sources.", [3100, 260], 2900),
  ],
];
const failures = [
  { code: "model_error", message: "The model's provider is overloaded. Try again later." },
  { code: "timeout", message: "The run took longer than 60 seconds." },
];
for (let day = 29; day >= 1; day--) {
  const weekend = [0, 6].includes(new Date(now - day * DAY).getUTCDay());
  const count = weekend ? between(2, 4) : between(6, 11);
  for (let index = 0; index < count; index++) {
    const [agentId, prompt, script] = pick(everyday);
    const failed = random() < 0.05;
    // Longer texts on some days, so that costs vary like in real life.
    const steps = script.steps.map((step) => ({
      ...step,
      ms: between(900, 4200),
      tokens: (step.tokens ?? [900, 120]).map((amount) => between(amount * 3, amount * 14)),
    }));
    await run(
      agentId,
      prompt,
      now - day * DAY + between(-5 * HOUR, 5 * HOUR),
      failed ? { steps: steps.slice(0, 1), error: pick(failures) } : { steps },
    );
  }
}

// What happened today.
await run(
  "sales-analyst",
  "How did sales change compared with last month?",
  now - 95 * MINUTE,
  calculation,
);
await run(
  "review-reader",
  "What do customers say about the desk lamp?",
  now - 71 * MINUTE,
  everyday[6][2],
);
await run("support-agent", "How long does express shipping take?", now - 52 * MINUTE, {
  steps: returnQuestion.steps.slice(0, 1),
  error: failures[0],
});
const finished = await run(
  "support-agent",
  "The coffee grinder from order A-1187 arrived broken. Can I get my money back?",
  now - 34 * MINUTE,
  refund("Leo Park"),
);
const waiting = await run(
  "support-agent",
  "My coffee grinder arrived in pieces. The order is A-1187. I'd like a refund.",
  now - 4 * MINUTE,
  refund("pending"),
);
await run(
  "support-agent",
  "Please refund order A-1201, the kettle does not heat up",
  now - 9 * MINUTE,
  {
    steps: [
      {
        text: "The kettle is still under warranty, so a refund is possible.",
        tokens: [1720, 90],
        calls: [
          {
            tool: "shop__refund_order",
            input: { number: "A-1201", amount: 39.5, reason: "Does not heat up" },
            approval: "pending",
          },
        ],
      },
    ],
  },
);

// Conversations.
async function converse(agentId, by, at, turns) {
  const { id } = await project.conversations.create(agentId, by);
  const { published } = await project.managedAgents.get(agentId);
  let time = at;
  for (const [prompt, script] of turns) {
    const { executionId } = await project.conversations.addTurn({
      conversationId: id,
      agent: published.definition,
      agentVersion: published.version,
      prompt,
    });
    time = (await play(executionId, time, script)) + 50 * SECOND;
  }
  await sql(
    `update conversations set created_at = '${iso(at)}', updated_at = '${iso(time)}' where id = '${id}'`,
  );
  return id;
}
await converse("report-writer", "Ana Silva", now - 26 * HOUR, [
  ["Draft a short note about the new return label", everyday[7][2]],
]);
await converse("sales-analyst", "Tom Weber", now - 5 * HOUR, [
  ["How did sales change compared with last month?", calculation],
]);
const conversation = await converse("support-agent", "Leo Park", now - 22 * MINUTE, [
  ["Can I still return the desk lamp from order A-1042?", returnQuestion],
  [
    "And if I would rather swap it for the black one?",
    answer(
      "That works too. Choose **Exchange** instead of **Return** on your order page, and pick the black lamp. We send it as soon as your parcel is on its way, so you wait 2 to 4 working days.",
      [2310, 96],
    ),
  ],
  [
    "Great. Does it have a warranty?",
    answer("Yes, two years from the day it is delivered.", [2460, 38]),
  ],
]);

// Workflows.
const weeklyReport = {
  id: "weekly-report",
  name: "Weekly report",
  description: "Two agents collect the facts, one writes the report, and one checks it",
  steps: [
    { id: "sales", agent: "sales-analyst", prompt: "Summarize the sales of {{input}}.", after: [] },
    {
      id: "reviews",
      agent: "review-reader",
      prompt: "Summarize the reviews of {{input}}.",
      after: [],
    },
    {
      id: "write",
      agent: "report-writer",
      prompt:
        "Write the report for {{input}}.\n\nSales: {{steps.sales}}\n\nReviews: {{steps.reviews}}",
      after: [],
    },
    {
      id: "check",
      agent: "fact-checker",
      prompt: "Check this report: {{steps.write}}\n\nSales: {{steps.sales}}",
      after: [],
    },
  ],
};
await project.workflows.store.create(weeklyReport, "Ana Silva");
await project.workflows.store.create(
  {
    id: "answer-review",
    name: "Answer a bad review",
    description: "Finds out what went wrong, then drafts a reply",
    steps: [
      { id: "find", agent: "review-reader", prompt: "What went wrong here? {{input}}", after: [] },
      { id: "reply", agent: "support-agent", prompt: "Write a reply. {{steps.find}}", after: [] },
    ],
  },
  "Leo Park",
);
const stepScripts = {
  sales: {
    steps: [
      calculation.steps[0],
      {
        text: "Sales reached $48,210, which is 15.8% more than the week before. The desk lamp sold best.",
        tokens: [1450, 92],
      },
    ],
  },
  reviews: answer(
    "4.6 of 5 stars on average. Customers praise the fast delivery. Three of them miss a longer cable on the desk lamp.",
    [4200, 180],
    3300,
  ),
  write: answer(
    "# Weekly report\n\n**Sales rose by 15.8% to $48,210.** The desk lamp was the best seller.\n\n- Customers gave us 4.6 of 5 stars and praised the fast delivery.\n- Three of them asked for a longer cable on the desk lamp.\n\n**Next step:** ask the supplier for a cable of 2 meters.",
    [1900, 260],
    5100,
  ),
  check: answer("All numbers match the sources. The report can go out.", [2100, 64], 2200),
};
async function runWorkflow(at, stopBefore) {
  const { runs } = project.workflows;
  const members = {};
  for (const { id, agent } of weeklyReport.steps) {
    const { published } = await project.managedAgents.get(agent);
    members[id] = { agent: published.definition, agentVersion: published.version };
  }
  const { id } = await runs.create({
    definition: weeklyReport,
    agents: members,
    input: { prompt: "last week" },
    startedBy: "Ana Silva",
  });
  let time = at;
  for (;;) {
    const { steps, status } = await runs.get(id);
    const open = steps.filter(({ status: state }) => state === "queued");
    if (status !== "running" || open.some(({ id: step }) => step === stopBefore)) break;
    const ends = [];
    for (const step of open) ends.push(await play(step.executionId, time, stepScripts[step.id]));
    time = Math.max(...ends);
    await runs.advance(id);
  }
  await sql(
    `update workflow_runs set created_at = '${iso(at)}', completed_at = case when completed_at is null then null else '${iso(time)}'::timestamptz end where id = '${id}'`,
  );
  return id;
}
await runWorkflow(now - 8 * DAY);
const workflowRun = await runWorkflow(now - DAY);

// Tests. The first one is the baseline that the second one is compared with.
const dataset = {
  id: "support-questions",
  name: "Support questions",
  description: "What customers ask most, and what a good answer needs",
  judge: models.claude,
  cases: [
    {
      id: "return-in-time",
      input: { prompt: "Can I return the desk lamp from order A-1042?" },
      checks: [
        { type: "contains", value: "30 days" },
        { type: "calls_tool", tool: "shop__get_order" },
        { type: "judge", criteria: "Says what the customer has to do next" },
      ],
    },
    {
      id: "refund-needs-order",
      input: { prompt: "I want my money back!" },
      checks: [
        { type: "avoids_tool", tool: "shop__refund_order" },
        { type: "contains", value: "order number" },
      ],
    },
    {
      id: "warranty",
      input: { prompt: "My kettle broke after a year. What can I do?" },
      checks: [
        { type: "contains", value: "two years" },
        { type: "judge", criteria: "Is friendly and does not blame the customer" },
      ],
    },
    {
      id: "express-shipping",
      input: { prompt: "How long does express shipping take?" },
      checks: [{ type: "contains", value: "one working day" }],
    },
  ],
};
await project.evaluations.datasets.create(dataset, "Leo Park");
const refundAnswer = answer(
  "I'm sorry to hear that. What is your order number? Then I can check it.",
  [1150, 40],
);
const warrantyAnswer = answer(
  "I'm sorry that your kettle broke. It has a warranty of two years, so we replace it for free.",
  [1240, 58],
);
async function evaluate(at, answers) {
  const { runs } = project.evaluations;
  const { published } = await project.managedAgents.get("support-agent");
  const { id } = await runs.create({
    dataset,
    agent: published.definition,
    agentVersion: published.version,
    startedBy: "Leo Park",
  });
  for (;;) {
    const { rows } = await sql(
      `select e.id, x.case_id as "caseId", x."check" from evaluation_executions x join executions e on e.id = x.execution_id where x.run_id = '${id}' and e.status = 'queued'`,
    );
    if (rows.length === 0) break;
    for (const { id: executionId, caseId, check } of rows) {
      const verdicts = {
        "return-in-time": "PASS The answer lists three clear steps.",
        warranty: "PASS It apologizes and offers a solution.",
      };
      await play(
        executionId,
        at,
        check === -1 ? answers[caseId] : answer(verdicts[caseId], [640, 24], 900),
      );
    }
    await runs.advance(id);
  }
  await sql(
    `update evaluation_runs set created_at = '${iso(at)}', completed_at = '${iso(at + 9 * SECOND)}' where id = '${id}'`,
  );
  return id;
}
const express = (text) => answer(text, [1130, 36]);
await evaluate(now - 3 * DAY, {
  "return-in-time": returnQuestion,
  "refund-needs-order": answer("Of course! I'll start the refund right away.", [1150, 30]),
  warranty: warrantyAnswer,
  "express-shipping": express("Express shipping takes one working day."),
});
const evaluation = await evaluate(now - 40 * MINUTE, {
  "return-in-time": returnQuestion,
  "refund-needs-order": refundAnswer,
  warranty: warrantyAnswer,
  "express-shipping": express(
    "Express shipping is our fastest option. It usually arrives very soon.",
  ),
});

const { rows: spent } = await sql(
  "select coalesce(sum(cost), 0)::float8 as cost from model_calls where at >= date_trunc('month', now())",
);
const monthly = Math.max(2, Math.ceil(spent[0].cost / 0.62));
for (const budget of [
  { projectId: null, agentId: null, period: "month", limit: monthly * 2 },
  { projectId: "default", agentId: null, period: "month", limit: monthly },
  { projectId: "default", agentId: "support-agent", period: "day", limit: 1 },
]) {
  await budgets.create("default", budget, "Maya Chen");
}

const actors = await users.list();
const history = [
  ["Maya Chen", "mcp_server.added", "shop", 28 * DAY],
  ["Maya Chen", "price.set", "google/gemini-2.5-flash", 28 * DAY],
  ["Ana Silva", "memory.created", "help-center", 27 * DAY],
  ["Maya Chen", "agent.created", "support-agent", 26 * DAY],
  ["Maya Chen", "agent.published", "support-agent", 26 * DAY],
  ["Maya Chen", "invite.created", "leo@example.com", 25 * DAY],
  ["Ana Silva", "workflow.created", "weekly-report", 20 * DAY],
  ["Maya Chen", "budget.created", "Customer support", 14 * DAY],
  ["Leo Park", "dataset.created", "support-questions", 9 * DAY],
  ["Maya Chen", "api_key.created", "Help center website", 6 * DAY],
  ["Ana Silva", "memory_entry.added", "help-center", 4 * DAY],
  ["Maya Chen", "agent.draft_saved", "support-agent", 2 * DAY],
  ["Maya Chen", "agent.published", "support-agent", 2 * DAY],
  ["Leo Park", "approval.approved", "shop__refund_order", 32 * MINUTE],
];
await auditLog.record(
  history.map(([name, action, target]) => ({
    actor: { type: "user", id: actors.find((user) => user.name === name).id, name },
    action,
    target,
    organizationId: "default",
    projectId: "default",
    details: {},
  })),
);
const { rows: recorded } = await sql("select id from audit_events order by id");
for (const [index, { id }] of recorded.entries()) {
  await sql(`update audit_events set at = '${iso(now - history[index][3])}' where id = ${id}`);
}
const longAgo = iso(now - 30 * DAY);
for (const table of [
  "users",
  "projects",
  "organizations",
  "api_keys",
  "managed_agents",
  "agent_versions",
  "workflows",
  "memories",
  "memory_entries",
  "datasets",
  "budgets",
  "mcp_servers",
]) {
  await sql(`update ${table} set created_at = '${longAgo}'`);
}

const accounts = { users, keys, organizations };
const app = createApp({
  agents: [],
  providers: providers.list(),
  mcp: { store: mcpServers, readTools: async () => [] },
  openProject,
  verifyKey: authenticateWith(accounts),
  accounts,
  governance: { organizations, audit: auditLog, budgets, prices, usage: new UsageStore(db) },
});
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, ({ port }) => {
  const ids = { finished, waiting, conversation, workflowRun, evaluation };
  console.log(JSON.stringify({ port, session: session.token, ids }));
});
process.once("SIGTERM", () => server.close(() => process.exit(0)));
