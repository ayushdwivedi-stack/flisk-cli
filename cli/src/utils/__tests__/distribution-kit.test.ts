// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createTempDir, createTempProject, makeResource } from "../../test-support/index.js";
import type { DistributionFile } from "../distribution/channels.js";
import { buildKit, slugify, URL_PLACEHOLDER, writeKit } from "../distribution/kit.js";
import { FliskError } from "../errors.js";
import { discoverResourcesFromRoot } from "../services.js";

describe("slugify", () => {
  it("lowercases and collapses non-alphanumeric runs into single dashes", () => {
    expect(slugify("My_Helper.App")).toBe("my-helper-app");
    expect(slugify("a__b--c")).toBe("a-b-c");
    expect(slugify("UPPER lower 123")).toBe("upper-lower-123");
  });

  it("trims leading and trailing dashes", () => {
    expect(slugify("  padded  ")).toBe("padded");
    expect(slugify("-already-dashed-")).toBe("already-dashed");
    expect(slugify("!!!")).toBe("");
    expect(slugify("")).toBe("");
  });

  it("drops characters outside a-z0-9", () => {
    expect(slugify("Café au lait")).toBe("caf-au-lait");
    expect(slugify("App.v2_beta")).toBe("app-v2-beta");
  });
});

describe("buildKit warnings", () => {
  it("warns about dangling sources and still lists tools", ({ skip }) => {
    const root = createTempDir();
    fs.writeFileSync(path.join(root, "tools.ts"), 'server.tool("lookup")');
    try {
      fs.symlinkSync("missing.ts", path.join(root, "dangling.ts"), "file");
    } catch (error) {
      if (process.platform === "win32" && (error as NodeJS.ErrnoException).code === "EPERM") {
        skip("Windows symlink privileges are unavailable");
      }
      throw error;
    }

    const kit = buildKit({ ...makeResource("helper", "mcp"), path: root }, null);
    expect(kit.warnings).toContain("Skipped unreadable source: dangling.ts");
    expect(kit.files.some((file) => file.content.includes("lookup"))).toBe(true);
  });

  it("warns when tagline or description is missing", () => {
    const kit = buildKit(makeResource("helper", "mcp"), { schemaVersion: 1, apps: {} });
    expect(kit.warnings).toContain('No tagline: add "tagline" for helper in distribution.json.');
    expect(kit.warnings).toContain(
      'No description: add "description" for helper in distribution.json.',
    );
  });

  it("warns when the tagline exceeds the OpenAI and marketplace limits", () => {
    const medium = {
      schemaVersion: 1 as const,
      apps: { helper: { tagline: "t".repeat(40), description: "d" } },
    };
    const mediumKit = buildKit(makeResource("helper", "mcp"), medium);
    expect(
      mediumKit.warnings.some((w) => w.includes("OpenAI allows 30 for shortDescription")),
    ).toBe(true);
    expect(mediumKit.warnings.some((w) => w.includes("Product Hunt and Toolradar"))).toBe(false);

    const long = {
      schemaVersion: 1 as const,
      apps: { helper: { tagline: "t".repeat(61), description: "d" } },
    };
    const longKit = buildKit(makeResource("helper", "mcp"), long);
    expect(longKit.warnings).toContain(
      "Tagline is 61 characters; Product Hunt and Toolradar allow 60.",
    );
    expect(longKit.warnings).toContain(
      "Tagline is 61 characters; OpenAI allows 30 for shortDescription.",
    );
  });

  it("warns about a non-https URL for an MCP resource only", () => {
    const insecure: DistributionFile = {
      schemaVersion: 1,
      apps: { helper: { url: "http://helper.example.com/mcp" } },
    };
    const mcpKit = buildKit(makeResource("helper", "mcp"), insecure);
    expect(mcpKit.warnings.some((w) => w.includes("is not https"))).toBe(true);

    const webKit = buildKit(makeResource("api", "backend"), {
      schemaVersion: 1,
      apps: { api: { url: "http://api.example.com" } },
    });
    expect(webKit.warnings.some((w) => w.includes("is not https"))).toBe(false);
    expect(webKit.warnings.some((w) => w.includes("No public URL"))).toBe(false);
  });

  it("warns about missing public URL only for MCP resources", () => {
    const mcpKit = buildKit(makeResource("helper", "mcp"), { schemaVersion: 1, apps: {} });
    expect(mcpKit.warnings.some((w) => w.includes("No public URL"))).toBe(true);
    const webKit = buildKit(makeResource("api", "backend"), { schemaVersion: 1, apps: {} });
    expect(webKit.warnings.some((w) => w.includes("No public URL"))).toBe(false);
    expect(webKit.warnings.some((w) => w.includes(URL_PLACEHOLDER))).toBe(false);
  });

  it("warns about missing githubOwner and owner for MCP listings", () => {
    const dist: DistributionFile = {
      schemaVersion: 1,
      apps: {
        helper: {
          tagline: "t",
          description: "d",
          url: "https://helper.example.com/mcp",
        },
      },
    };
    const mcpKit = buildKit(makeResource("helper", "mcp"), dist);
    expect(mcpKit.warnings).toEqual([
      'No GitHub owner: add "githubOwner" to distribution.json; the MCP Registry name is io.github.<githubOwner>/helper.',
      'No owner: add "owner" to distribution.json for the plugin author.',
    ]);

    const agentKit = buildKit(makeResource("helper", "agent"), dist);
    expect(agentKit.warnings).toEqual([
      'No owner: add "owner" to distribution.json for the plugin author.',
    ]);

    const backendKit = buildKit(makeResource("helper", "backend"), dist);
    expect(backendKit.warnings).toEqual([
      "Skipped .claude-plugin/plugin.json: helper exposes no MCP server, skill or tool.",
    ]);
  });

  it("warns on description, registry description and name length limits for MCP", () => {
    const dist: DistributionFile = {
      schemaVersion: 1,
      apps: {
        helper: {
          name: "N".repeat(31),
          tagline: "t".repeat(20),
          description: "d".repeat(150),
          url: "https://helper.example.com/mcp",
        },
      },
    };
    const warnings = buildKit(makeResource("helper", "mcp"), dist).warnings.join("\n");
    expect(warnings).toContain("server.json description is 150 characters");
    expect(warnings).toContain("MCP Registry allows 100");
    expect(warnings).toContain("Name is 31 characters; OpenAI allows 30 for displayName.");
  });
});

describe("buildKit files", () => {
  it("writes plugin.json, .mcp.json, server.json and listing.md for an MCP resource", () => {
    const root = createTempProject({
      resources: { helper: { appType: "mcp", port: 4100, healthCheckPath: "/healthz" } },
    });
    fs.mkdirSync(path.join(root, "services", "helper", "src"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "services", "helper", "src", "server.ts"),
      'server.registerTool("plan_app", {});\nserver.registerPrompt("build_my_app", {});\n',
    );
    const helper = discoverResourcesFromRoot(root).find((r) => r.name === "helper");
    if (!helper) throw new Error("no helper");
    const dist: DistributionFile = {
      schemaVersion: 1,
      owner: "Flisk",
      githubOwner: "flisk-sh",
      apps: {
        helper: {
          name: "Helper",
          tagline: "Plan an app",
          description: "Plans an app.",
          url: "https://helper.example.com/mcp",
          version: "1.0.0",
        },
      },
    };
    const kit = buildKit(helper, dist);
    expect(kit.resource).toBe("helper");
    expect(kit.files.map((f) => f.path)).toEqual([
      ".claude-plugin/plugin.json",
      ".mcp.json",
      "server.json",
      "listing.md",
    ]);
    expect(kit.warnings).toEqual([]);

    const plugin = JSON.parse(kit.files[0]?.content ?? "{}");
    expect(plugin).toMatchObject({
      name: "helper",
      displayName: "Helper",
      version: "1.0.0",
      description: "Plans an app.",
      author: { name: "Flisk" },
      license: "MIT",
    });
    expect(plugin.keywords).toEqual(["helper", "mcp"]);

    const mcpJson = JSON.parse(kit.files[1]?.content ?? "{}");
    expect(mcpJson.mcpServers.helper).toEqual({
      type: "http",
      url: "https://helper.example.com/mcp",
    });

    const server = JSON.parse(kit.files[2]?.content ?? "{}");
    expect(server.name).toBe("io.github.flisk-sh/helper");
    expect(server.description).toBe("Plans an app.");
    expect(server.remotes).toEqual([
      { type: "streamable-http", url: "https://helper.example.com/mcp" },
    ]);

    const listing = kit.files[3]?.content ?? "";
    expect(listing).toContain("# Helper");
    expect(listing).toContain("`plan_app`");
    expect(listing).toContain("`build_my_app`");
    expect(listing).toContain("- URL: https://helper.example.com/mcp");
    expect(listing).toContain("- Health check: /healthz");
    expect(listing).toContain("### ⬜ Official MCP Registry");
  });

  it.each([
    {
      name: "api",
      type: "backend" as const,
      expected: [
        "### — Claude directory (connector)",
        "- Not for this resource: it lists MCP servers only.",
        "### — Claude plugin directory",
        "- Not for this resource type (backend).",
        "### ⬜ npm",
        "How to submit: npm publish from the package folder.",
        "- Not an MCP resource.",
      ],
    },
    {
      name: "web",
      type: "frontend" as const,
      expected: [
        "### ⬜ Product Hunt",
        "### ⬜ Toolradar",
        "### ⬜ Awesome lists",
        "### — npm",
        "### — Docker Hub",
        "### — Official MCP Registry",
      ],
    },
  ])(
    "omits plugin.json for a $type resource without tools/skills and marks non-applicable channels n/a (#161)",
    ({ name, type, expected }) => {
      const kit = buildKit(makeResource(name, type), null);
      expect(kit.files.map((f) => f.path)).toEqual(["listing.md"]);
      expect(kit.warnings).toContain(
        `Skipped .claude-plugin/plugin.json: ${name} exposes no MCP server, skill or tool.`,
      );
      const listing = kit.files[0]?.content ?? "";
      for (const fragment of expected) expect(listing).toContain(fragment);
      expect(listing).not.toContain("## Server");
    },
  );

  it("writes plugin.json and listing.md (without MCP files) for an agent resource (#161)", () => {
    const kit = buildKit(makeResource("coach", "agent"), null);
    expect(kit.files.map((f) => f.path)).toEqual([".claude-plugin/plugin.json", "listing.md"]);
    const plugin = JSON.parse(kit.files[0]?.content ?? "{}");
    expect(plugin.keywords).toEqual(["coach"]);
    const listing = kit.files[1]?.content ?? "";
    expect(listing).toContain("### ⬜ Claude plugin directory");
    expect(listing).toContain("### ⬜ skills.sh");
    expect(listing).toContain("### — Official MCP Registry");
  });

  it("writes plugin.json, activates claude-plugin/skills-sh, and lists detected tools for a backend with skills or tools (#161)", () => {
    const root = createTempProject({
      resources: { api: { appType: "backend", port: 3100 } },
    });
    fs.mkdirSync(path.join(root, "services", "api", "skills", "deploy"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "services", "api", "skills", "deploy", "SKILL.md"),
      "---\nname: deploy\n---\n",
    );
    fs.mkdirSync(path.join(root, "services", "api", "src"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "services", "api", "src", "tools.ts"),
      'server.registerTool("check_health", {});\nserver.registerPrompt("summarize_logs", {});\n',
    );
    const api = discoverResourcesFromRoot(root).find((r) => r.name === "api");
    if (!api) throw new Error("no api");
    const kit = buildKit(api, null);
    expect(kit.files.map((f) => f.path)).toEqual([".claude-plugin/plugin.json", "listing.md"]);
    const listing = kit.files[1]?.content ?? "";
    expect(listing).toContain("### ⬜ Claude plugin directory");
    expect(listing).toContain("### ⬜ skills.sh");
    expect(listing).toContain("`check_health`");
    expect(listing).toContain("`summarize_logs`");
    expect(listing).not.toContain("- Not an MCP resource.");
  });

  it("respects an explicit n/a channel override in distribution.json (#161)", () => {
    const dist: DistributionFile = {
      schemaVersion: 1,
      apps: { api: { channels: { npm: { status: "n/a" } } } },
    };
    const kit = buildKit(makeResource("api", "backend"), dist);
    const listing = kit.files[0]?.content ?? "";
    expect(listing).toContain("### — npm\n\n- Marked n/a in distribution.json.");
    expect(listing).not.toContain("How to submit: npm publish from the package folder.");
  });
});

describe("writeKit", () => {
  it("writes files under outDir and returns the written paths", () => {
    const kit = buildKit(makeResource("coach", "agent"), null);
    const outDir = createTempDir();
    const written = writeKit(kit, outDir, false);
    expect(written).toEqual(kit.files.map((f) => path.join(outDir, f.path)));
    for (const file of kit.files) {
      expect(fs.readFileSync(path.join(outDir, file.path), "utf-8")).toBe(file.content);
    }
    expect(fs.existsSync(path.join(outDir, ".claude-plugin", "plugin.json"))).toBe(true);
  });

  it("throws FliskError when kit files exist and isForced is false", () => {
    const kit = buildKit(makeResource("api", "backend"), null);
    const outDir = createTempDir();
    writeKit(kit, outDir, false);
    fs.writeFileSync(path.join(outDir, "listing.md"), "edited by hand");
    expect(() => writeKit(kit, outDir, false)).toThrow(FliskError);
    expect(() => writeKit(kit, outDir, false)).toThrow(/already exists/);
    expect(fs.readFileSync(path.join(outDir, "listing.md"), "utf-8")).toBe("edited by hand");
  });

  it("throws when only some kit files exist", () => {
    const kit = buildKit(makeResource("coach", "agent"), null);
    const outDir = createTempDir();
    fs.mkdirSync(path.join(outDir, ".claude-plugin"), { recursive: true });
    fs.writeFileSync(path.join(outDir, "listing.md"), "hand written");
    expect(() => writeKit(kit, outDir, false)).toThrow(/listing\.md/);
    expect(fs.readFileSync(path.join(outDir, "listing.md"), "utf-8")).toBe("hand written");
  });

  it("overwrites existing files when isForced is true", () => {
    const kit = buildKit(makeResource("api", "backend"), null);
    const outDir = createTempDir();
    writeKit(kit, outDir, false);
    fs.writeFileSync(path.join(outDir, "listing.md"), "edited by hand");
    const written = writeKit(kit, outDir, true);
    expect(written).toHaveLength(kit.files.length);
    const listingFile = kit.files.find((f) => f.path === "listing.md");
    expect(fs.readFileSync(path.join(outDir, "listing.md"), "utf-8")).toBe(listingFile?.content);
  });
});
