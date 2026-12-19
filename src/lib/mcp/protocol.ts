import "server-only";

import {
  MCP_PROMPTS,
  MCP_RESOURCES,
  MCP_TOOLS,
  executeMcpTool,
  getMcpPrompt,
  readMcpResource,
} from "./tools";
import { hasMcpScope, type AuthenticatedMcpUser } from "./tokens";

/**
 * Standards-compliant Model Context Protocol (MCP) JSON-RPC 2.0 handler
 * for Streamable HTTP transport (`2025-03-26`, `2025-06-18`, `2024-11-05`).
 */

export const MCP_SERVER_INFO = {
  name: "ausbildungsweg",
  title: "AusbildungsWeg",
  version: "1.0.0",
} as const;

export const MCP_SUPPORTED_VERSIONS = [
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
] as const;

export const MCP_DEFAULT_PROTOCOL_VERSION = "2025-03-26";

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

function rpcOk(id: string | number | null, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function rpcErr(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcResponse {
  return {
    jsonrpc: "2.0",
    id,
    error: data !== undefined ? { code, message, data } : { code, message },
  };
}

function negotiateProtocolVersion(requested: unknown): string {
  if (
    typeof requested === "string" &&
    (MCP_SUPPORTED_VERSIONS as readonly string[]).includes(requested)
  ) {
    return requested;
  }
  return MCP_DEFAULT_PROTOCOL_VERSION;
}

/**
 * Process a single JSON-RPC 2.0 MCP message for an authenticated user.
 * Returns `null` for notifications (messages without an `id`) per JSON-RPC 2.0.
 */
export async function handleMcpRpcMessage(
  raw: unknown,
  auth: AuthenticatedMcpUser,
): Promise<JsonRpcResponse | null> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return rpcErr(null, -32600, "Invalid Request: expected JSON-RPC 2.0 object.");
  }

  const msg = raw as Partial<JsonRpcRequest>;
  const hasId = Object.prototype.hasOwnProperty.call(msg, "id") && msg.id !== undefined;
  const id: string | number | null =
    typeof msg.id === "string" || typeof msg.id === "number" ? msg.id : null;

  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string" || !msg.method.trim()) {
    return hasId ? rpcErr(id, -32600, "Invalid Request: jsonrpc='2.0' and method are required.") : null;
  }

  const method = msg.method.trim();
  const params =
    msg.params && typeof msg.params === "object" && !Array.isArray(msg.params)
      ? (msg.params as Record<string, unknown>)
      : {};

  // Notifications (no id) — acknowledge silently with 202 Accepted upstream.
  if (!hasId) {
    return null;
  }

  switch (method) {
    case "initialize": {
      const protocolVersion = negotiateProtocolVersion(params.protocolVersion);
      return rpcOk(id, {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
          prompts: { listChanged: false },
        },
        serverInfo: MCP_SERVER_INFO,
        instructions: [
          "Connected to the user's personal AusbildungsWeg account (https://ausbildungsweg.net).",
          `Active permission scopes on this key: ${auth.scopes.join(", ")}.`,
          "Always call `get_account_overview` or `get_candidate_profile` before tailoring CVs or cover letters.",
          "Never fabricate personal facts, degrees, or work dates in CVs or Anschreiben.",
          "Before calling `send_or_schedule_applications` (which sends real emails through the user's connected Gmail/Outlook account), ALWAYS summarize recipients & attachments and obtain explicit user confirmation.",
        ].join(" "),
      });
    }

    case "ping": {
      return rpcOk(id, {});
    }

    case "tools/list": {
      // Only expose tools permitted by this token's scopes so AI clients see
      // an accurate capability list right from discovery.
      const allowedTools = MCP_TOOLS.filter((tool) => hasMcpScope(auth.scopes, tool.scope)).map(
        ({ name, title, description, inputSchema, annotations }) => ({
          name,
          title,
          description,
          inputSchema,
          annotations,
        }),
      );
      return rpcOk(id, { tools: allowedTools });
    }

    case "tools/call": {
      const name = typeof params.name === "string" ? params.name.trim() : "";
      if (!name) {
        return rpcErr(id, -32602, "Invalid params: `name` is required.");
      }
      const result = await executeMcpTool(name, params.arguments, auth);
      return rpcOk(id, result);
    }

    case "resources/list": {
      const resources = hasMcpScope(auth.scopes, "read") ? [...MCP_RESOURCES] : [];
      return rpcOk(id, { resources });
    }

    case "resources/read": {
      const uri = typeof params.uri === "string" ? params.uri.trim() : "";
      if (!uri) {
        return rpcErr(id, -32602, "Invalid params: `uri` is required.");
      }
      const res = await readMcpResource(uri, auth);
      if (!res.ok) {
        return rpcErr(id, -32002, res.message, { code: res.code, uri });
      }
      return rpcOk(id, {
        contents: [
          {
            uri,
            mimeType: res.mimeType,
            text: res.text,
          },
        ],
      });
    }

    case "prompts/list": {
      return rpcOk(id, { prompts: [...MCP_PROMPTS] });
    }

    case "prompts/get": {
      const name = typeof params.name === "string" ? params.name.trim() : "";
      if (!name) {
        return rpcErr(id, -32602, "Invalid params: `name` is required.");
      }
      const rawArgs =
        params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
          ? (params.arguments as Record<string, string | undefined>)
          : {};
      const prompt = getMcpPrompt(name, rawArgs);
      if (!prompt.ok) {
        return rpcErr(id, -32602, prompt.message);
      }
      return rpcOk(id, {
        description: prompt.description,
        messages: prompt.messages,
      });
    }

    default:
      return rpcErr(id, -32601, `Method not found: ${method}`);
  }
}
