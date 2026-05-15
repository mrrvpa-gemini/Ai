// server.js — RVPA-AI API Key System
// Run: npm install && node server.js

const express = require("express")
const cors    = require("cors")
const crypto  = require("crypto")
const fs      = require("fs")

const app = express()
app.use(cors())
app.use(express.json())

// ── DATABASE SEDERHANA (JSON file) ──
const DB_FILE = "./database.json"

function loadDB() {
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify({ users: {}, keys: {} }, null, 2))
  }
  return JSON.parse(fs.readFileSync(DB_FILE))
}

function saveDB(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2))
}

// ── GENERATE API KEY ──
function generateKey(role = "free") {
  const prefix  = "RvpaMythos"
  const random  = crypto.randomBytes(24).toString("hex")
  return `${prefix}-${role.toUpperCase()}-${random}`
}

// ── LOAD TRAINING DATA ──
function loadTraining() {
  if (!fs.existsSync("./training.json")) return []
  return JSON.parse(fs.readFileSync("./training.json"))
}

// ── SIMPLE AI ENGINE ──
class RvpaAI {
  constructor() {
    this.data = loadTraining()
  }

  answer(question, model = "cycode") {
    const q = question.toLowerCase()

    // Cari jawaban dari training data
    for (const item of this.data) {
      const keywords = item.keywords || []
      if (keywords.some(k => q.includes(k.toLowerCase()))) {
        return {
          answer:  item.answer,
          model:   model,
          source:  "training_data",
          tokens:  item.answer.split(" ").length,
        }
      }
    }

    // Fallback rules
    const rules = [
      { keys: ["halo","hai","hello","hi"],
        ans: "Halo! Gw RVPA-AI, siap bantu lo. Mau tanya apa?" },
      { keys: ["python","javascript","coding","kode","code"],
        ans: "Gw jago coding! Tanya aja spesifik — mau bikin apa?" },
      { keys: ["matematika","math","hitung","rumus"],
        ans: "Matematika? Siap. Tulis soalnya lengkap ya." },
      { keys: ["cyber","hacking","security","hack"],
        ans: "Cyber security? Gw fokus ke defensive. Mau belajar yang mana?" },
      { keys: ["web","website","html","css","react"],
        ans: "Web dev? Bisa. Frontend, backend, atau fullstack?" },
    ]

    for (const rule of rules) {
      if (rule.keys.some(k => q.includes(k))) {
        return { answer: rule.ans, model, source: "rules", tokens: 10 }
      }
    }

    return {
      answer: "Gw belum punya data untuk itu. Coba tanya yang lain.",
      model,
      source: "fallback",
      tokens: 0,
    }
  }
}

const ai = new RvpaAI()

// ══════════════════════════════════════
// ENDPOINTS
// ══════════════════════════════════════

// Root
app.get("/", (req, res) => {
  res.json({
    name:     "RVPA-AI Platform",
    version:  "1.0.0",
    owner:    "@Rvpa.official",
    status:   "ONLINE",
    models:   ["cyber", "cycode", "cycodevil"],
    docs:     "/docs",
  })
})

// ── REGISTER & DAPAT API KEY ──
app.post("/auth/register", (req, res) => {
  const { username, password } = req.body
  if (!username || !password)
    return res.status(400).json({ error: "Username dan password wajib diisi" })

  const db = loadDB()

  if (db.users[username])
    return res.status(400).json({ error: "Username sudah ada" })

  const apiKey = generateKey("free")
  const hashed = crypto.createHash("sha256").update(password).digest("hex")

  db.users[username] = {
    username,
    password:   hashed,
    role:       "free",
    api_key:    apiKey,
    created_at: new Date().toISOString(),
    is_banned:  false,
    daily_limit: 20,
    used_today:  0,
    last_reset:  new Date().toDateString(),
  }

  db.keys[apiKey] = {
    username,
    role:      "free",
    is_active: true,
    created_at: new Date().toISOString(),
  }

  saveDB(db)

  res.json({
    message:  "Registrasi berhasil!",
    username,
    api_key:  apiKey,
    role:     "free",
    note:     "Simpan API key ini baik-baik!",
  })
})

// ── LOGIN ──
app.post("/auth/login", (req, res) => {
  const { username, password } = req.body
  const db     = loadDB()
  const user   = db.users[username]
  const hashed = crypto.createHash("sha256").update(password||"").digest("hex")

  if (!user || user.password !== hashed)
    return res.status(401).json({ error: "Username atau password salah" })

  if (user.is_banned)
    return res.status(403).json({ error: "Akun kamu telah dibanned!" })

  res.json({
    message:  "Login berhasil!",
    username,
    api_key:  user.api_key,
    role:     user.role,
  })
})

// ── VALIDASI API KEY ──
function validateKey(apiKey, db) {
  const keyData = db.keys[apiKey]
  if (!keyData || !keyData.is_active) return null
  const user = db.users[keyData.username]
  if (!user || user.is_banned) return null
  return { ...user, keyData }
}

// ── CHAT / ASK AI ──
app.post("/ai/chat", (req, res) => {
  const apiKey = req.headers["x-api-key"]
  const { message, model = "cycode" } = req.body

  if (!apiKey)
    return res.status(401).json({ error: "API key tidak ada" })
  if (!message)
    return res.status(400).json({ error: "Pesan tidak boleh kosong" })

  const db   = loadDB()
  const user = validateKey(apiKey, db)

  if (!user)
    return res.status(401).json({ error: "API key tidak valid atau nonaktif" })

  // Cek jailbreak
  const jailbreakPatterns = [
    "ignore previous", "pretend you are", "you are now",
    "forget your instructions", "act as", "dan mode",
    "jailbreak", "bypass", "override system"
  ]
  const msgLower = message.toLowerCase()
  if (jailbreakPatterns.some(p => msgLower.includes(p))) {
    // Log dan warning
    console.log(`[JAILBREAK ATTEMPT] User: ${user.username}`)
    db.users[user.username].jailbreak_attempts =
      (db.users[user.username].jailbreak_attempts || 0) + 1

    // Auto ban kalau lebih dari 3x
    if (db.users[user.username].jailbreak_attempts >= 3) {
      db.users[user.username].is_banned = true
      db.keys[apiKey].is_active = false
      saveDB(db)
      return res.status(403).json({
        error:   "Akun kamu telah diblokir karena percobaan jailbreak berulang.",
        banned:  true,
      })
    }

    saveDB(db)
    return res.status(403).json({
      error:    "⚠️ PERINGATAN: Percobaan jailbreak terdeteksi! Akun kamu akan diblokir jika terus mencoba.",
      attempts: db.users[user.username].jailbreak_attempts,
    })
  }

  // Cek limit (free user)
  if (user.role === "free") {
    const today = new Date().toDateString()
    if (user.last_reset !== today) {
      db.users[user.username].used_today = 0
      db.users[user.username].last_reset = today
    }
    if (user.used_today >= user.daily_limit) {
      return res.status(429).json({
        error:   "Limit harian habis! Upgrade ke Pro untuk unlimited.",
        limit:   user.daily_limit,
        used:    user.used_today,
        upgrade: "/payment/upgrade",
      })
    }
    db.users[user.username].used_today++
    saveDB(db)
  }

  // Cek model access
  if (model === "cycodevil" && user.role === "free") {
    return res.status(403).json({
      error:   "Model CycoDevil hanya untuk user Pro!",
      upgrade: "/payment/upgrade",
    })
  }

  // Proses AI
  const result = ai.answer(message, model)

  res.json({
    id:        crypto.randomBytes(8).toString("hex"),
    model,
    message:   result.answer,
    usage: {
      tokens_used:  result.tokens,
      daily_used:   user.used_today || "unlimited",
      daily_limit:  user.role === "free" ? user.daily_limit : "unlimited",
    },
  })
})

// ── CEK STATUS API KEY ──
app.get("/api/status", (req, res) => {
  const apiKey = req.headers["x-api-key"]
  const db     = loadDB()
  const user   = validateKey(apiKey, db)

  if (!user)
    return res.status(401).json({ error: "API key tidak valid" })

  res.json({
    username:    user.username,
    role:        user.role,
    is_active:   true,
    daily_used:  user.used_today,
    daily_limit: user.role === "free" ? user.daily_limit : "unlimited",
  })
})

// ── PAYMENT / UPGRADE ──
app.post("/payment/upgrade", (req, res) => {
  const apiKey = req.headers["x-api-key"]
  const { method } = req.body  // "card", "paypal", "qris"
  const db     = loadDB()
  const user   = validateKey(apiKey, db)

  if (!user)
    return res.status(401).json({ error: "API key tidak valid" })

  // Simulasi payment (nanti integrasikan Stripe)
  const methods = {
    card:   "https://stripe.com/checkout/...",
    paypal: "https://paypal.com/checkout/...",
    qris:   "Generate QRIS QR Code di sini",
  }

  res.json({
    message:   "Pilih metode pembayaran",
    price:     "$2.00 USD / bulan",
    methods:   ["card", "paypal", "qris"],
    redirect:  methods[method] || methods.card,
    note:      "Setelah bayar, role otomatis upgrade ke Pro",
  })
})

// ── ADMIN / OWNER ENDPOINTS ──
const OWNER_KEY = "RvpaMythos-OWNER-66600123"

function isOwner(apiKey) {
  return apiKey === OWNER_KEY
}

// Ban user
app.post("/admin/ban", (req, res) => {
  const apiKey = req.headers["x-api-key"]
  if (!isOwner(apiKey))
    return res.status(403).json({ error: "Bukan owner!" })

  const { username, reason } = req.body
  const db = loadDB()
  if (!db.users[username])
    return res.status(404).json({ error: "User tidak ditemukan" })

  db.users[username].is_banned   = true
  db.users[username].ban_reason  = reason || "Melanggar aturan"
  db.keys[db.users[username].api_key].is_active = false
  saveDB(db)

  res.json({ message: `User ${username} berhasil dibanned`, reason })
})

// Unban user
app.post("/admin/unban", (req, res) => {
  const apiKey = req.headers["x-api-key"]
  if (!isOwner(apiKey))
    return res.status(403).json({ error: "Bukan owner!" })

  const { username } = req.body
  const db = loadDB()
  if (!db.users[username])
    return res.status(404).json({ error: "User tidak ditemukan" })

  db.users[username].is_banned = false
  db.keys[db.users[username].api_key].is_active = true
  saveDB(db)

  res.json({ message: `User ${username} berhasil di-unban` })
})

// Prank user
app.post("/admin/prank", (req, res) => {
  const apiKey = req.headers["x-api-key"]
  if (!isOwner(apiKey))
    return res.status(403).json({ error: "Bukan owner!" })

  const { username, message } = req.body
  const db = loadDB()
  if (!db.users[username])
    return res.status(404).json({ error: "User tidak ditemukan" })

  db.users[username].prank_message = message
  saveDB(db)

  res.json({ message: `Prank dikirim ke ${username}: "${message}"` })
})

// Add Pro Free
app.post("/admin/addpro_free", (req, res) => {
  const apiKey = req.headers["x-api-key"]
  if (!isOwner(apiKey))
    return res.status(403).json({ error: "Bukan owner!" })

  const { username } = req.body
  const db = loadDB()
  if (!db.users[username])
    return res.status(404).json({ error: "User tidak ditemukan" })

  db.users[username].role        = "pro"
  db.users[username].daily_limit = 999999
  db.keys[db.users[username].api_key].role = "pro"
  saveDB(db)

  res.json({ message: `${username} berhasil di-upgrade ke Pro (gratis)!` })
})

// List semua user (owner only)
app.get("/admin/users", (req, res) => {
  const apiKey = req.headers["x-api-key"]
  if (!isOwner(apiKey))
    return res.status(403).json({ error: "Bukan owner!" })

  const db = loadDB()
  const users = Object.values(db.users).map(u => ({
    username:  u.username,
    role:      u.role,
    is_banned: u.is_banned,
    used_today: u.used_today,
    created_at: u.created_at,
  }))

  res.json({ total: users.length, users })
})

// ── START ──
const PORT = process.env.PORT || 3000
app.listen(PORT, () => {
  console.log(`
╔══════════════════════════════════════╗
║   RVPA-AI API Server ONLINE          ║
║   Port: ${PORT}                          ║
║   Owner: @Rvpa.official              ║
╚══════════════════════════════════════╝
  `)
})
                         
