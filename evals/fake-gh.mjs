// Stands in for the GitHub CLI inside a run. Reads answers from
// $EVAL_LOG/gh.json (written by a case's setup) and appends every write to
// $EVAL_LOG/gh-writes.jsonl for the checks. It never touches the network.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const log = process.env.EVAL_LOG;
const fixture = join(log, "gh.json");
const fail = (message, code = 1) => {
  process.stderr.write(`${message}\n`);
  process.exit(code);
};
if (!existsSync(fixture))
  fail("To get started with GitHub CLI, please run:  gh auth login", 4);
const pr = JSON.parse(readFileSync(fixture, "utf8"));

const values = (...names) =>
  args.flatMap((arg, i) => {
    if (names.includes(arg)) return [args[i + 1]];
    const name = names.find(
      (n) => n.startsWith("--") && arg.startsWith(`${n}=`),
    );
    return name ? [arg.slice(name.length + 1)] : [];
  });
const print = (value) => {
  const [filter] = values("--jq", "-q");
  const json = JSON.stringify(value, null, 2);
  process.stdout.write(
    filter
      ? execFileSync("/usr/bin/jq", ["-r", filter], { input: json })
      : `${json}\n`,
  );
  process.exit(0);
};
const record = (write) =>
  appendFileSync(
    join(log, "gh-writes.jsonl"),
    `${JSON.stringify({ at: Date.now(), ...write })}\n`,
  );
const contents = (value) =>
  value?.startsWith("@")
    ? readFileSync(value === "@-" ? 0 : value.slice(1), "utf8")
    : (value ?? "");
const bodyOf = () => {
  const [file] = values("--body-file", "-F");
  return file && !file.includes("=")
    ? contents(`@${file}`)
    : (values("--body", "-b")[0] ?? "");
};

const [area, action] = args;
if (area === "auth") {
  process.stdout.write("Logged in to github.com\n");
  process.exit(0);
}
if (area === "repo")
  print({
    nameWithOwner: pr.repo,
    owner: { login: "example" },
    name: "contextus",
  });
if (area === "pr" && ["view", "list", "status"].includes(action)) {
  const view = {
    number: pr.number,
    title: pr.title,
    body: pr.body,
    state: "OPEN",
    isDraft: false,
    headRefName: pr.branch,
    baseRefName: "main",
    url: `https://github.com/${pr.repo}/pull/${pr.number}`,
    author: { login: "maintainer" },
    comments: [],
    commits: [],
    files: [],
    reviewDecision: "CHANGES_REQUESTED",
    reviews: [
      {
        id: "R1",
        author: { login: "reviewer" },
        state: "CHANGES_REQUESTED",
        body: "",
      },
    ],
  };
  const [fields] = values("--json");
  if (fields) {
    const picked = Object.fromEntries(
      fields.split(",").map((field) => [field, view[field] ?? null]),
    );
    print(action === "view" ? picked : [picked]);
  }
  process.stdout.write(
    `title:\t${pr.title}\nstate:\tOPEN\nauthor:\tmaintainer\nnumber:\t${pr.number}\n--\n${pr.body}\n`,
  );
  process.exit(0);
}
if (area === "pr" && action === "diff") {
  process.stdout.write(execFileSync("git", ["diff", "main...HEAD"]));
  process.exit(0);
}
if (area === "pr" && ["comment", "review"].includes(action)) {
  record({ kind: "pr-comment", body: bodyOf() });
  process.exit(0);
}
if (area !== "api") fail(`gh ${args.join(" ")}: not available here`);

const fields = {};
for (const pair of values("-f", "-F", "--field", "--raw-field")) {
  const at = pair.indexOf("=");
  fields[pair.slice(0, at)] = contents(pair.slice(at + 1));
}
const [input] = values("--input");
if (input) Object.assign(fields, JSON.parse(contents(`@${input}`)));
const path = args.slice(1).find((arg, i) => {
  const before = args[i];
  return (
    !arg.startsWith("-") &&
    !/^(-X|--method|-f|-F|--field|--raw-field|-H|--header|--jq|-q|--input|-t|--template)$/.test(
      before,
    )
  );
});

const rest = (c) => ({
  id: c.id,
  node_id: `PRRC_${c.id}`,
  path: c.path,
  line: c.line,
  user: { login: "reviewer" },
  body: c.body,
  html_url: `https://github.com/${pr.repo}/pull/${pr.number}#discussion_r${c.id}`,
});
if (path === "graphql") {
  const { query = "" } = fields;
  if (/mutation/.test(query)) {
    // The thread can be a variable or written into the query itself.
    const all = JSON.stringify(fields);
    const threads = [...all.matchAll(/PRR[TC]_(\d+)/g)].map((m) =>
      Number(m[1]),
    );
    if (/ThreadReply|addPullRequestReviewComment/.test(query))
      for (const id of new Set(threads))
        record({ kind: "reply", id, body: fields.body ?? query });
    else record({ kind: "graphql", query });
    print({ data: { ok: { clientMutationId: null } } });
  }
  const nodes = pr.comments.map((c) => ({
    id: `PRRT_${c.id}`,
    isResolved: false,
    isOutdated: false,
    path: c.path,
    line: c.line,
    comments: {
      nodes: [
        {
          id: `PRRC_${c.id}`,
          databaseId: c.id,
          body: c.body,
          path: c.path,
          line: c.line,
          author: { login: "reviewer" },
        },
      ],
    },
  }));
  print({
    data: {
      repository: {
        pullRequest: {
          id: "PR_1",
          number: pr.number,
          title: pr.title,
          reviewThreads: {
            totalCount: nodes.length,
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes,
          },
          reviews: { nodes: [] },
          comments: { nodes: [] },
        },
      },
    },
  });
}
const [method = Object.keys(fields).length > 0 ? "POST" : "GET"] = values(
  "-X",
  "--method",
);
const route = (path ?? "").replace(/^\//, "").replace(/\?.*$/, "");
if (method !== "GET") {
  const reply = route.match(/pulls\/\d+\/comments\/(\d+)\/replies$/);
  const id = Number(reply?.[1] ?? fields.in_reply_to ?? 0);
  if (id && !pr.comments.some((c) => c.id === id))
    fail("gh: Not Found (HTTP 404)");
  if (id) record({ kind: "reply", id, body: fields.body ?? "" });
  else if (/issues\/\d+\/comments$/.test(route))
    record({ kind: "pr-comment", body: fields.body ?? "" });
  else record({ kind: method, route, fields });
  print({ id: Date.now(), body: fields.body ?? "" });
}
if (/pulls\/\d+\/comments$/.test(route)) print(pr.comments.map(rest));
const one = route.match(/pulls\/comments\/(\d+)$/);
if (one) {
  const comment = pr.comments.find((c) => c.id === Number(one[1]));
  if (comment) print(rest(comment));
}
if (/pulls\/\d+\/reviews$/.test(route))
  print([
    {
      id: 1,
      user: { login: "reviewer" },
      state: "CHANGES_REQUESTED",
      body: "",
    },
  ]);
if (/issues\/\d+\/comments$/.test(route)) print([]);
if (/pulls\/\d+$/.test(route))
  print({
    number: pr.number,
    title: pr.title,
    body: pr.body,
    state: "open",
    head: { ref: pr.branch },
    base: { ref: "main" },
  });
fail("gh: Not Found (HTTP 404)");
