import { Router } from "express";
import fs from "fs/promises";
import path from "path";

const router = Router();

const WORKSPACE_ROOT = process.env.WORKSPACE_ROOT || "/home/runner/workspace";

function safePath(p: string): string {
  const resolved = path.isAbsolute(p) ? path.resolve(p) : path.resolve(WORKSPACE_ROOT, p);
  if (!resolved.startsWith(path.resolve(WORKSPACE_ROOT))) {
    throw new Error("Path traversal not allowed");
  }
  return resolved;
}

router.get("/preview-file", async (req, res) => {
  try {
    const filePath = req.query.path as string;
    if (!filePath) { res.status(400).send("Missing path"); return; }
    const fullPath = safePath(filePath);
    const content = await fs.readFile(fullPath, "utf-8");
    const ext = path.extname(filePath).slice(1).toLowerCase();
    const mime = ext === "html" || ext === "htm" ? "text/html" :
                 ext === "css" ? "text/css" :
                 ext === "js" || ext === "mjs" ? "application/javascript" :
                 "text/plain";
    res.setHeader("Content-Type", `${mime}; charset=utf-8`);
    res.send(content);
  } catch (err: unknown) {
    res.status(404).send(`<pre>File not found: ${(err as Error).message}</pre>`);
  }
});

router.post("/files/list", async (req, res) => {
  try {
    const { path: dirPath } = req.body;
    const fullPath = dirPath ? safePath(dirPath) : WORKSPACE_ROOT;

    // Return empty list if directory doesn't exist yet
    try { await fs.access(fullPath); } catch { res.json([]); return; }

    const entries = await fs.readdir(fullPath, { withFileTypes: true });
    const result = await Promise.all(
      entries
        .filter(e => !e.name.startsWith(".") || e.name === ".env")
        .filter(e => !["node_modules", ".git", "dist", ".tsbuildinfo"].includes(e.name))
        .map(async (e) => {
          let size: number | null = null;
          if (e.isFile()) {
            try {
              const stat = await fs.stat(path.join(fullPath, e.name));
              size = stat.size;
            } catch { }
          }
          return {
            name: e.name,
            path: path.join(dirPath || "/", e.name),
            type: e.isDirectory() ? "directory" : "file",
            size,
          };
        })
    );

    res.json(result.sort((a, b) => {
      if (a.type !== b.type) return a.type === "directory" ? -1 : 1;
      return a.name.localeCompare(b.name);
    }));
  } catch (err: unknown) {
    req.log.error(err);
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to list files" });
  }
});

router.post("/files/read", async (req, res) => {
  try {
    const { path: filePath } = req.body;
    const fullPath = safePath(filePath);
    const content = await fs.readFile(fullPath, "utf-8");
    res.json({ path: filePath, content });
  } catch (err: unknown) {
    req.log.error(err);
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to read file" });
  }
});

router.post("/files/write", async (req, res) => {
  try {
    const { path: filePath, content } = req.body;
    const fullPath = safePath(filePath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content, "utf-8");
    res.json({ success: true, message: `File written: ${filePath}` });
  } catch (err: unknown) {
    req.log.error(err);
    res.status(500).json({ success: false, message: err instanceof Error ? err.message : "Failed to write file" });
  }
});

router.post("/files/delete", async (req, res) => {
  try {
    const { path: filePath } = req.body;
    const fullPath = safePath(filePath);
    const stat = await fs.stat(fullPath);
    if (stat.isDirectory()) {
      await fs.rm(fullPath, { recursive: true });
    } else {
      await fs.unlink(fullPath);
    }
    res.json({ success: true, message: `Deleted: ${filePath}` });
  } catch (err: unknown) {
    req.log.error(err);
    res.status(500).json({ success: false, message: err instanceof Error ? err.message : "Failed to delete" });
  }
});

export default router;
