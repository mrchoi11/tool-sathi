import { categories, searchTools } from '../data/toolRegistry';

interface WebMcpModelContext {
  registerTool?: (tool: {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
    execute: (input: Record<string, unknown>) => Promise<unknown> | unknown;
  }) => void;
}

/**
 * Registers read-only site discovery tools for WebMCP-enabled agentic browsers
 * without exposing any private data or impacting browsers that do not implement WebMCP.
 */
export function registerProToolBoxWebMcp(): void {
  if (typeof navigator === 'undefined') return;
  const ctx = (navigator as unknown as { modelContext?: WebMcpModelContext }).modelContext;
  if (!ctx || typeof ctx.registerTool !== 'function') return;

  try {
    ctx.registerTool({
      name: 'search_protoolbox_tools',
      description: 'Search ProToolBox free browser-based utilities by keyword and return matching tool names and URLs.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search keyword such as pdf, video, terabox, pinterest, image, or json' },
        },
        required: ['query'],
      },
      execute: async (input) => {
        const q = String(input?.query || '').trim();
        const matches = searchTools(q).slice(0, 10).map((t) => ({
          id: t.id,
          name: t.name,
          category: t.category,
          description: t.description,
          url: `https://protoolbox.in/tools/${t.slug}`,
        }));
        return {
          content: [{ type: 'text', text: JSON.stringify({ count: matches.length, tools: matches }) }],
        };
      },
    });

    ctx.registerTool({
      name: 'list_protoolbox_categories',
      description: 'List all available ProToolBox utility categories and their URLs.',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => {
        const list = categories.map((c) => ({
          id: c.id,
          name: c.name,
          description: c.description,
          url: `https://protoolbox.in/category/${c.id}`,
        }));
        return {
          content: [{ type: 'text', text: JSON.stringify({ categories: list }) }],
        };
      },
    });
  } catch {
    // Ignore if modelContext is read-only or already registered
  }
}
