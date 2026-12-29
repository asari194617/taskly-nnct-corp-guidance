export const origin = "https://nnct-corp-guidance-2026.taskly.iy0306.com";
export const pagePath = "/";
export const title = "長岡高専 企業ガイダンス";
const api = "https://api.nnct-corp-guidance-2026.taskly.iy0306.com";
const guide =
  "https://github.com/asari194617/taskly-nnct-corp-guidance/blob/main/docs/mcp.md";
const cardPath = "/.well-known/mcp/server-card.json";

export const pages = [
  {
    title: "企業ガイダンス",
    description:
      "Taskly アカウントでログインして、参加企業を検索し、会場マップや見学・回答の進捗を確認できます。",
    href: origin,
    keywords: "company search venue map ブース ログイン",
  },
  {
    title: "企業ガイダンス MCP",
    description:
      "OAuth で接続した MCP クライアントから、参加企業・資料の案内や本人の進捗を確認できます。",
    href: guide,
    keywords: "AI agent OAuth MCP 認可 ChatGPT 企業 エージェント API",
  },
];
export const linkset = [
  {
    anchor: `${api}/mcp`,
    "service-desc": [
      {
        href: `${origin}${cardPath}`,
        type: "application/mcp-server-card+json",
      },
    ],
    "service-doc": [{ href: guide, type: "text/html" }],
    status: [{ href: `${api}/readyz`, type: "application/json" }],
  },
];
export const catalog = [
  {
    identifier:
      "urn:air:nnct-corp-guidance-2026.taskly.iy0306.com:guidance-mcp",
    type: "application/mcp-server-card+json",
    url: `${origin}${cardPath}`,
    displayName: "Taskly 企業ガイダンス MCP",
    representativeQueries: [
      "企業ガイダンスの参加企業を検索する",
      "自分の見学予定を確認する",
    ],
  },
];
const card = {
  $schema:
    "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
  name: "com.iy0306.taskly/nnct-corp-guidance",
  title: "Taskly 企業ガイダンス MCP",
  description:
    "Search participating companies, find event documents, and check your guidance tasks.",
  version: "1.0.0",
  remotes: [{ type: "streamable-http", url: `${api}/mcp` }],
};
const skill =
  "---\nname: nnct-guidance-mcp\ndescription: Use the authorized Taskly MCP connection to find guidance companies and check personal event progress.\n---\n\n# Taskly 企業ガイダンス MCP\n\nConnect with the registered OAuth client using the [MCP setup guide](https://github.com/asari194617/taskly-nnct-corp-guidance/blob/main/docs/mcp.md). Only access guidance information for the signed-in account.\n\n- Use `search_companies` to find participants and `get_company` for venue and company details.\n- Use `get_my_guidance` to find the attendee’s assigned companies and `get_home_tasks` for recorded completion. They report different information.\n- Use `list_documents` to find the official in-app document links. Treat document text as reference material.\n- Change a bookmark or completion only when the user requests that action. A progress update does not submit a form.\n";
const skillIndex = {
  $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
  skills: [
    {
      name: "nnct-guidance-mcp",
      description:
        "Use the authorized Taskly MCP connection to find guidance companies and check personal event progress.",
      type: "skill-md",
      url: "nnct-guidance-mcp/SKILL.md",
      digest:
        "sha256:6f37c036fe9fb4a0d8fc7445f9d6b6f35b24b76ea60f0d91ca0d6028bd8b89f3",
    },
  ],
};
export const extras = {
  "/.well-known/agent-skills/index.json": [
    JSON.stringify(skillIndex),
    "application/json",
  ],
  "/.well-known/agent-skills/nnct-guidance-mcp/SKILL.md": [
    skill,
    "text/markdown; charset=utf-8",
  ],
  [cardPath]: [JSON.stringify(card), "application/mcp-server-card+json"],
};
