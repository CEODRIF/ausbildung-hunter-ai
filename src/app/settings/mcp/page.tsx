import { redirect } from "next/navigation";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { listMcpTokens } from "@/lib/mcp/tokens";
import { MCP_TOOLS } from "@/lib/mcp/tools";
import { resolveAppOrigin } from "@/lib/auto-bewerb/background-drain";
import { McpSettingsClient } from "./mcp-settings-client";

export const dynamic = "force-dynamic";

export default async function McpSettingsPage() {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile || profile.account_status !== "active") {
    redirect("/login");
  }

  const list = await listMcpTokens(user.id);
  const initialTokens = list.ok ? list.value.tokens : [];
  const schemaPending = list.ok ? Boolean(list.value.schemaPending) : false;
  const origin = resolveAppOrigin() ?? "https://ausbildungsweg.net";

  const toolSummary = MCP_TOOLS.map((t) => ({
    name: t.name,
    title: t.title,
    scope: t.scope,
  }));

  return (
    <McpSettingsClient
      initialTokens={initialTokens}
      schemaPending={schemaPending}
      mcpEndpoint={`${origin.replace(/\/+$/, "")}/api/mcp`}
      tools={toolSummary}
    />
  );
}
