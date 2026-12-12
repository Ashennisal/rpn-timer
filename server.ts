import express from "express";
import fs from "fs";
import { createServer } from "http";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(process.cwd(), "timer-state.json");

type TimerStatus = "IDLE" | "RUNNING" | "PAUSED";
type TimerState = {
  timeLeft: number;
  status: TimerStatus;
  initialDuration: number;
  endTime: number | null;
  updatedAt: number;
};

function loadState(): TimerState | null {
  try {
    const state = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    if (
      !state ||
      !["IDLE", "RUNNING", "PAUSED"].includes(state.status) ||
      !Number.isFinite(state.timeLeft) ||
      !Number.isFinite(state.initialDuration) ||
      !Number.isFinite(state.updatedAt) ||
      !(state.endTime === null || Number.isFinite(state.endTime))
    ) {
      throw new Error("Invalid timer state");
    }
    return state as TimerState;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error("Failed to load timer state", error);
    }
    return null;
  }
}

function saveState(state: TimerState): boolean {
  try {
    fs.writeFileSync(`${STATE_FILE}.tmp`, JSON.stringify(state));
    fs.renameSync(`${STATE_FILE}.tmp`, STATE_FILE);
    return true;
  } catch (error) {
    console.error("Failed to save timer state", error);
    return false;
  }
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  app.use(express.json());

  let timerState: TimerState = loadState() ?? {
    timeLeft: 0,
    status: "IDLE",
    initialDuration: 0,
    endTime: null,
    updatedAt: Date.now(),
  };

  const syncFromDisk = () => {
    const diskState = loadState();
    if (diskState && diskState.updatedAt > timerState.updatedAt) {
      timerState = diskState;
    }
  };

  const snapshot = (): TimerState => ({
    ...timerState,
    timeLeft:
      timerState.status === "RUNNING" && timerState.endTime !== null
        ? Math.ceil((timerState.endTime - Date.now()) / 1000)
        : timerState.timeLeft,
  });

  const subscribers = new Set<express.Response>();
  const broadcast = () => {
    const event = `data: ${JSON.stringify(snapshot())}\n\n`;
    for (const response of subscribers) response.write(event);
  };

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/api/timer", (_req, res) => {
    syncFromDisk();
    res.json(snapshot());
  });

  app.post("/api/timer", (req, res) => {
    syncFromDisk();
    const { status, timeLeft, initialDuration, updatedAt } = req.body ?? {};
    if (
      !["IDLE", "RUNNING", "PAUSED"].includes(status) ||
      !Number.isFinite(timeLeft) ||
      !Number.isFinite(initialDuration)
    ) {
      res.status(400).json({ error: "Invalid timer state" });
      return;
    }

    const now = Date.now();
    const nextState: TimerState = {
      status,
      initialDuration,
      timeLeft: status === "PAUSED" && timerState.status === "RUNNING"
        ? snapshot().timeLeft
        : timeLeft,
      endTime: status === "RUNNING" ? now + timeLeft * 1000 : null,
      updatedAt: Math.max(now, timerState.updatedAt + 1, Number.isFinite(updatedAt) ? updatedAt : 0),
    };
    if (!saveState(nextState)) {
      res.status(500).json({ error: "Failed to save timer state" });
      return;
    }
    timerState = nextState;
    broadcast();
    res.json(snapshot());
  });

  app.get("/api/timer/events", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();
    syncFromDisk();
    subscribers.add(res);
    res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
    req.on("close", () => subscribers.delete(res));
  });

  setInterval(() => {
    syncFromDisk();
    broadcast();
  }, 1000);

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
