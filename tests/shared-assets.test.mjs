import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { renderHeaderNav } from "../scripts/nav-items.mjs";
import { prefixRootPaths } from "../scripts/pages-mirror.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("secondary navigation uses a shared language script on both domains", () => {
  const html = renderHeaderNav("en", "/en/p/kubedesk.html", "/p/kubedesk.html");
  assert.match(html, /<script src="\/assets\/language-choice\.js"><\/script>/);
  assert.match(prefixRootPaths(html), /src="\/indie-maker-directory\/assets\/language-choice\.js"/);
  assert.doesNotMatch(html, /localStorage/);
});

test("shared language script persists explicit choices without changing navigation", () => {
  const writes = [];
  let onClick;
  runInNewContext(read("assets/language-choice.js"), {
    document: { addEventListener: (event, callback) => { assert.equal(event, "click"); onClick = callback; } },
    localStorage: { setItem: (...args) => writes.push(args) }
  });
  onClick({ target: { closest: () => null } });
  for (const language of ["zh-CN", "en"]) {
    onClick({ target: { closest: (selector) => {
      assert.equal(selector, "a.detail-lang");
      return { getAttribute: (attr) => { assert.equal(attr, "hreflang"); return language; } };
    } } });
  }
  assert.deepEqual(writes, [["imd.locale", "zh"], ["imd.locale", "en"]]);
});

test("shared analytics keeps production-only tracking and the preview exclusion after mirroring", () => {
  const script = read("assets/site-analytics.js");
  for (const code of [script, prefixRootPaths(script)]) {
    for (const [hostname, pathname, expected] of [
      ["indiemaker.cn", "/p/test.html", 1],
      ["www.indiemaker.cn", "/ph/rank/", 1],
      ["indiemaker.cn", "/indie-maker-directory-preview/p/test.html", 0],
      ["sample.edgeone.cool", "/", 0],
      ["kolbyzhu5.github.io", "/indie-maker-directory/", 0],
      ["localhost", "/", 0]
    ]) {
      const scripts = [];
      runInNewContext(code, {
        location: { hostname, pathname },
        document: {
          createElement: (tag) => {
            assert.equal(tag, "script");
            return { setAttribute(key, value) { this[key] = value; } };
          },
          head: { appendChild: (asset) => scripts.push(asset) }
        }
      });
      assert.equal(scripts.length, expected, `${hostname}${pathname}`);
      if (expected) {
        assert.equal(scripts[0].src, "https://cloud.umami.is/script.js");
        assert.match(scripts[0]["data-website-id"], /^[a-f0-9-]{36}$/);
        assert.equal(scripts[0].defer, true);
      }
    }
  }
});
