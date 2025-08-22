#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
  Tool,
} from "@modelcontextprotocol/sdk/types.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { execSync } from "child_process";

// Define the tools for Shortcuts interaction
const TOOLS: Tool[] = [
  {
    name: "list_shortcut_categories",
    description: "List all available shortcut categories (mcp-* folders)",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "list_shortcuts",
    description: "List shortcuts in a specific category",
    inputSchema: {
      type: "object",
      properties: {
        category: {
          type: "string",
          description: "Category name (without mcp- prefix, e.g., 'notes', 'things')"
        },
      },
      required: ["category"],
    },
  },
  {
    name: "run_shortcut",
    description: "Run a Shortcuts automation by name",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Name of the shortcut to run" },
        input: {
          type: "string",
          description: "Optional input to pass to the shortcut",
        },
      },
      required: ["name"],
    },
  },
];

// Global state to track shortcuts and categories
let availableShortcuts: string[] = [];
let availableCategories: string[] = [];

function getMcpCategories(): string[] {
  try {
    const stdout = execSync("shortcuts list --folders").toString();
    const allFolders = stdout
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    
    // Filter folders that start with 'mcp-' and remove the prefix
    const mcpFolders = allFolders
      .filter((folder) => folder.startsWith("mcp-"))
      .map((folder) => folder.substring(4)); // Remove 'mcp-' prefix
    
    return mcpFolders;
  } catch (error) {
    console.error("Failed to list folders:", error);
    return [];
  }
}

function updateShortcutsList(category: string) {
  try {
    const folderName = `mcp-${category}`;
    const stdout = execSync(`shortcuts list -f "${folderName}"`).toString();
    availableShortcuts = stdout
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  } catch (error) {
    console.error(`Failed to list shortcuts for category '${category}':`, error);
    availableShortcuts = [];
  }
}

function updateCategoriesList() {
  availableCategories = getMcpCategories();
}

async function handleToolCall(
  name: string,
  args: any
): Promise<CallToolResult> {
  switch (name) {
    case "list_shortcut_categories": {
      updateCategoriesList();
      console.error("MCP shortcuts: Listing categories");
      return {
        content: [
          {
            type: "text",
            text: availableCategories.length > 0
              ? `Available shortcut categories:\n${availableCategories.join("\n")}`
              : "No MCP shortcut categories found. Create folders with 'mcp-' prefix in the Shortcuts app.",
          },
        ],
        isError: false,
      };
    }

    case "list_shortcuts": {
      if (!args.category) {
        return {
          content: [
            {
              type: "text",
              text: "Category parameter is required. Use list_shortcut_categories to see available categories.",
            },
          ],
          isError: true,
        };
      }

      updateShortcutsList(args.category);
      console.error(`MCP shortcuts: Listing shortcuts for category '${args.category}'`);
      return {
        content: [
          {
            type: "text",
            text: availableShortcuts.length > 0
              ? `Shortcuts in category '${args.category}':\n${availableShortcuts.join("\n")}`
              : `No shortcuts found in category '${args.category}'. Make sure the 'mcp-${args.category}' folder exists and contains shortcuts.`,
          },
        ],
        isError: false,
      };
    }

    case "run_shortcut": {
      try {
        const command = args.input
          ? `shortcuts run "${args.name}" -i "${args.input}"`
          : `shortcuts run "${args.name}"`;

        console.error("MCP shortcuts: Running command:", command);
        const stdout = execSync(command).toString();

        return {
          content: [
            {
              type: "text",
              text: stdout || "Shortcut executed successfully",
            },
          ],
          isError: false,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Failed to run shortcut: ${(error as Error).message}`,
            },
          ],
          isError: true,
        };
      }
    }

    default:
      return {
        content: [
          {
            type: "text",
            text: `Unknown tool: ${name}`,
          },
        ],
        isError: true,
      };
  }
}

const server = new Server(
  {
    name: "recursechat/shortcuts",
    version: "1.0.1",
  },
  {
    capabilities: {
      resources: {},
      tools: {},
    },
  }
);

// Setup request handlers
server.setRequestHandler(ListResourcesRequestSchema, async () => ({
  resources: [
    {
      uri: "shortcuts://list",
      mimeType: "text/plain",
      name: "Available Shortcut Categories",
    },
  ],
}));

server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  const uri = request.params.uri.toString();

  if (uri === "shortcuts://list") {
    updateCategoriesList();
    return {
      contents: [
        {
          uri,
          mimeType: "text/plain",
          text: availableCategories.length > 0
            ? `Available categories:\n${availableCategories.join("\n")}\n\nUse list_shortcuts with a category to see shortcuts in that category.`
            : "No MCP shortcut categories found. Create folders with 'mcp-' prefix in the Shortcuts app.",
        },
      ],
    };
  }

  throw new Error(`Resource not found: ${uri}`);
});

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOLS,
}));

server.setRequestHandler(CallToolRequestSchema, async (request) =>
  handleToolCall(request.params.name, request.params.arguments ?? {})
);

async function runServer() {
  const transport = new StdioServerTransport();
  await server.connect(transport);

  // Initial categories list update
  updateCategoriesList();
}

runServer().catch(console.error);
