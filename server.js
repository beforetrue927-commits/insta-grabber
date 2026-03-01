const express = require("express");
const cors = require("cors");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = 3000;

app.use(cors({ origin: "http://localhost:5173" }));
app.use(express.json());

const DOWNLOADS_DIR = "C:\\Users\\user\\Dropbox\\reels";

// Store progress per session
const sessions = {};

app.post("/api/download", (req, res) => {
  const { items } = req.body; // [{url, caption}]
  if (!items || !Array.isArray(items)) {
    return res.status(400).json({ error: "Invalid request" });
  }

  const sessionId = Date.now().toString();
  sessions[sessionId] = {
    total: items.length,
    completed: 0,
    results: [],
    events: [],
    listeners: [],
  };

  res.json({ sessionId });

  // Start downloading in background
  items.forEach((item, index) => {
    downloadVideo(item.url, item.caption, index, sessionId);
  });
});

function downloadVideo(url, caption, index, sessionId) {
  const session = sessions[sessionId];
  const filename = `video_${index + 1}_${Date.now()}`;
  const outputPath = path.join(DOWNLOADS_DIR, `${filename}.mp4`);

  sendEvent(sessionId, {
    index,
    status: "downloading",
    message: `Downloading video ${index + 1}...`,
  });

  const ytdlp = spawn("C:\\yt-dlp.exe", [
    "-f", "best[ext=mp4]/best",
    "--merge-output-format", "mp4",
    "-o", outputPath,
    url,
  ]);

  ytdlp.stderr.on("data", (data) => {
    console.log(`[yt-dlp] ${data}`);
  });

  ytdlp.on("close", (code) => {
    if (code === 0) {
      // Save caption
      if (caption && caption.trim()) {
        const captionPath = path.join(DOWNLOADS_DIR, `${filename}.txt`);
        fs.writeFileSync(captionPath, caption, "utf8");
      }

      session.completed++;
      sendEvent(sessionId, {
        index,
        status: "done",
        message: `Video ${index + 1} downloaded!`,
        completed: session.completed,
        total: session.total,
      });
    } else {
      session.completed++;
      sendEvent(sessionId, {
        index,
        status: "failed",
        message: `Video ${index + 1} failed!`,
        completed: session.completed,
        total: session.total,
      });
    }
  });
}

function sendEvent(sessionId, data) {
  const session = sessions[sessionId];
  if (!session) return;
  session.events.push(data);
  session.listeners.forEach((res) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  });
}

app.get("/api/progress/:id", (req, res) => {
  const sessionId = req.params.id;
  const session = sessions[sessionId];

  if (!session) {
    return res.status(404).json({ error: "Session not found" });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  // Send past events
  session.events.forEach((event) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  });

  session.listeners.push(res);

  req.on("close", () => {
    session.listeners = session.listeners.filter((l) => l !== res);
  });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`Videos will be saved in: ${DOWNLOADS_DIR}`);
});
