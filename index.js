require("dotenv").config();
const express = require("express");
const multer = require("multer");
const cors = require("cors");
const { createClient } = require("@deepgram/sdk");
const { query, initDb } = require("./db");

const app = express();
const PORT = process.env.PORT || 5000;
const deepgram = createClient(process.env.DEEPGRAM_API_KEY);

// Enable CORS and JSON parsing
app.use(cors());
app.use(express.json());

// Multer config (in-memory storage)
const storage = multer.memoryStorage();
const upload = multer({ storage });

// Root route
app.get("/", (req, res) => {
  res.send("Backend is running ✅ (PostgreSQL)");
});

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok", db: "postgresql" });
});

// Get transcription history from DB
app.get("/transcriptions", async (req, res) => {
  try {
    const { rows } = await query(
      "SELECT id, file_url, transcription, created_at FROM transcriptions ORDER BY created_at DESC LIMIT 50"
    );
    res.json({ transcriptions: rows });
  } catch (error) {
    console.error("❌ Fetch history error:", error.message);
    res.status(500).json({ error: "Could not fetch history." });
  }
});

// Delete a transcription by id
app.delete("/transcriptions/:id", async (req, res) => {
  try {
    const { id } = req.params;
    await query("DELETE FROM transcriptions WHERE id = $1", [id]);
    res.json({ success: true });
  } catch (error) {
    console.error("❌ Delete error:", error.message);
    res.status(500).json({ error: "Could not delete transcription." });
  }
});

// Transcribe audio route
app.post("/transcribe", upload.single("audio"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No audio file uploaded." });
    }

    console.log("📥 File received:", {
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      size: req.file.size,
    });

    const audioBuffer = req.file.buffer;

    if (!audioBuffer || audioBuffer.length === 0) {
      return res.status(400).json({ error: "Audio buffer is empty." });
    }

    // Force a compatible MIME type for Deepgram
    let mimetype = req.file.mimetype;
    if (!["audio/wav", "audio/mpeg", "audio/webm", "audio/ogg"].includes(mimetype)) {
      mimetype = "audio/webm;codecs=opus";
    }

    // Call Deepgram API
    const { result } = await deepgram.listen.prerecorded.transcribeFile(audioBuffer, {
      model: "general",
      smart_format: true,
      mimetype,
    });

    // Safely extract transcript
    const transcript =
      result?.results?.channels?.[0]?.alternatives?.[0]?.transcript ||
      result?.channels?.[0]?.alternatives?.[0]?.transcript ||
      "";

    if (!transcript || transcript.trim() === "") {
      return res.status(400).json({ error: "Transcript is empty." });
    }

    // Save to PostgreSQL
    let saved = null;
    try {
      const { rows } = await query(
        "INSERT INTO transcriptions (file_url, transcription) VALUES ($1, $2) RETURNING *",
        [req.file.originalname || "NotStored", transcript]
      );
      saved = rows[0];
      console.log("📦 Saved to PostgreSQL:", saved.id);
    } catch (dbError) {
      console.error("❌ PostgreSQL insert error:", dbError.message);
    }

    res.json({ transcript, record: saved });
  } catch (error) {
    console.error("❌ Transcription error:", error.message);
    res.status(500).json({ error: "⚠️ Could not process audio, please try again." });
  }
});

// Start server after initializing DB
initDb().then(() => {
  app.listen(PORT, () => {
    console.log(`🟢 Server running on http://localhost:${PORT}`);
  });
});