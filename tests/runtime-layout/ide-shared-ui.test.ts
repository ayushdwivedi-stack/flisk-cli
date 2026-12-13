// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { repoRoot } from "./helpers.js";

const IDE_SHARED_DIR = join(repoRoot, "runtime", "ext", "ide-components", "shared");
const STYLES_CSS_PATH = join(IDE_SHARED_DIR, "static", "styles.css");
const BASE_HTML_PATH = join(IDE_SHARED_DIR, "templates", "base.html");

const UNREPLACED_PLACEHOLDERS = [
  "{title}",
  "{icon}",
  "{favicon}",
  "{controls}",
  "{sidebar}",
  "{content}",
  "{scripts}",
  "{active_browser}",
  "{active_viewer}",
  "{active_inspector}",
  "{active_terminal}",
  "{files_available}",
  "{viewer_available}",
  "{terminal_available}",
];

function renderBaseTemplate(title: string, content: string): string {
  const script = `
import importlib.util, pathlib, sys
sys.stdout.reconfigure(encoding="utf-8")
shared = pathlib.Path(sys.argv[1])
spec = importlib.util.spec_from_file_location("http_utils", shared / "http_utils.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
h = object.__new__(mod.BaseIDEHandler)
sys.stdout.write(h.render_page(sys.argv[2], sys.argv[3]))
`;
  return execFileSync("python3", ["-c", script, IDE_SHARED_DIR, title, content], {
    encoding: "utf8",
  });
}

describe("ide-components shared styles.css and base.html", () => {
  it("keeps a single [data-theme='light'] block with matching rgb variables", () => {
    const css = readFileSync(STYLES_CSS_PATH, "utf8");
    const lightBlocks = [...css.matchAll(/\[data-theme="light"\]\s*\{([^}]*)\}/g)];
    expect(lightBlocks).toHaveLength(1);

    const lightRule = lightBlocks[0]?.[1] ?? "";
    expect(lightRule).toContain("--bg-primary: #ffffff;");
    expect(lightRule).toContain("--bg-primary-rgb: 255, 255, 255;");
    expect(lightRule).toContain("--bg-secondary: #f5f5f5;");
    expect(lightRule).toContain("--bg-secondary-rgb: 245, 245, 245;");
  });

  it("renders base.html without unescaped double braces, unreplaced placeholders, or JS syntax errors", () => {
    const template = readFileSync(BASE_HTML_PATH, "utf8");
    expect(template).not.toContain("{{");
    expect(template).not.toContain("}}");

    const html = renderBaseTemplate("Config <Test>", "<p>Body</p>");
    expect(html).toContain("<title>Config &lt;Test&gt; - Flisk Tilt IDE</title>");
    expect(html).not.toContain("{{");
    expect(html).not.toContain("}}");

    for (const placeholder of UNREPLACED_PLACEHOLDERS) {
      expect(html).not.toContain(placeholder);
    }

    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    expect(scripts.length).toBeGreaterThanOrEqual(2);
    for (const match of scripts) {
      expect(() => new vm.Script(match[1] ?? "")).not.toThrow();
    }
  });
});
