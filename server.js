const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const bodyParser = require('body-parser');
const bcrypt = require('bcryptjs');
const http = require('http');
const WebSocket = require('ws');

const app = express();
const PORT = 3000;

// ---------- 创建 HTTP 服务器和 WebSocket 服务器 ----------
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// 数据库连接池
const pool = mysql.createPool({
  host: 'localhost',
  user: 'root',
  password: 'tang20061018',  // 👈 修改此处
  database: 'tbtree',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
}).promise();

app.use(cors());
app.use(bodyParser.json());

// ========== 注册接口 ==========
app.post('/api/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || username.trim().length < 3) return res.status(400).json({ success: false, message: '用户名至少3位' });
    if (!password || password.length <= 8) return res.status(400).json({ success: false, message: '密码长度必须大于8位' });

    const [rows] = await pool.query('SELECT id FROM users WHERE username = ?', [username]);
    if (rows.length > 0) return res.status(400).json({ success: false, message: '用户名已存在' });

    const hashedPassword = await bcrypt.hash(password, 10);
    await pool.query('INSERT INTO users (username, password) VALUES (?, ?)', [username, hashedPassword]);
    res.json({ success: true, message: '注册成功' });
  } catch (error) {
    console.error('注册错误:', error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// ========== 登录接口 ==========
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ success: false, message: '用户名和密码不能为空' });

    const [rows] = await pool.query('SELECT * FROM users WHERE username = ?', [username]);
    if (rows.length === 0) return res.status(400).json({ success: false, message: '用户名不存在' });

    const user = rows[0];
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ success: false, message: '密码错误' });

    res.json({ success: true, message: '登录成功', user: { id: user.id, username: user.username } });
  } catch (error) {
    console.error('登录错误:', error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// ========== WebSocket 聊天室 ==========
const clients = new Map();

wss.on('connection', (ws) => {
  let currentUser = null;

  ws.on('message', async (rawData) => {
    try {
      const data = JSON.parse(rawData);
      if (data.type === 'login' && data.username) {
        currentUser = data.username;
        clients.set(currentUser, ws);
        broadcastOnlineList();
        // 发送历史消息
        const [rows] = await pool.query('SELECT username, content, created_at FROM messages ORDER BY created_at ASC LIMIT 50');
        ws.send(JSON.stringify({ type: 'history', messages: rows }));
        broadcast({ type: 'system', content: `${currentUser} 进入聊天室` });
      } else if (data.type === 'chat' && data.content && currentUser) {
        await pool.query('INSERT INTO messages (username, content) VALUES (?, ?)', [currentUser, data.content]);
        broadcast({ type: 'chat', username: currentUser, content: data.content });
      }
    } catch (err) {
      console.error('消息处理错误:', err);
    }
  });

  ws.on('close', () => {
    if (currentUser) {
      clients.delete(currentUser);
      broadcast({ type: 'system', content: `${currentUser} 离开聊天室` });
      broadcastOnlineList();
    }
  });
});

function broadcast(msgObj) {
  const str = JSON.stringify(msgObj);
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) client.send(str);
  });
}

function broadcastOnlineList() {
  const users = Array.from(clients.keys());
  broadcast({ type: 'online', users });
}

// 启动
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`服务器运行在端口 ${PORT}`);
});