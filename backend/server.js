const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Middleware
app.use(cors());
app.use(express.json());

// Load club configuration
let clubConfig = {};
try {
  clubConfig = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
} catch (error) {
  console.log('Config file not found, using defaults');
  clubConfig = {
    clubName: "Demo Snooker Club",
    ownerCredentials: {
      username: "admin",
      password: "admin123"
    },
    jwtSecret: "your-secret-key-here",
    totalTables: 8,
    frameRate: 100 // per hour
  };
  fs.writeFileSync(path.join(__dirname, 'config.json'), JSON.stringify(clubConfig, null, 2));
}

// Database setup
const dbPath = path.join(__dirname, 'club_database.db');
const db = new sqlite3.Database(dbPath);

// Initialize database tables
db.serialize(() => {
  // Sessions table
  db.run(`CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    active INTEGER DEFAULT 1,
    started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    ended_at DATETIME,
    admin_online INTEGER DEFAULT 1
  )`);

  // Tables table
  db.run(`CREATE TABLE IF NOT EXISTS tables (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER,
    table_number INTEGER NOT NULL,
    status TEXT DEFAULT 'free',
    current_frame_id INTEGER,
    FOREIGN KEY (session_id) REFERENCES sessions (id)
  )`);

  // Frames table
  db.run(`CREATE TABLE IF NOT EXISTS frames (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    table_id INTEGER,
    start_time DATETIME DEFAULT CURRENT_TIMESTAMP,
    end_time DATETIME,
    duration_minutes INTEGER,
    amount DECIMAL(10,2),
    payment_received INTEGER DEFAULT 0,
    session_id INTEGER,
    FOREIGN KEY (table_id) REFERENCES tables (id),
    FOREIGN KEY (session_id) REFERENCES sessions (id)
  )`);

  // Customer requests table
  db.run(`CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    table_id INTEGER,
    customer_name TEXT NOT NULL,
    phone TEXT,
    status TEXT DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    session_id INTEGER,
    FOREIGN KEY (table_id) REFERENCES tables (id),
    FOREIGN KEY (session_id) REFERENCES sessions (id)
  )`);

  // Sync queue for offline operations
  db.run(`CREATE TABLE IF NOT EXISTS sync_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    operation TEXT NOT NULL,
    data TEXT,
    synced INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
});

// Global session state
let currentSession = null;
let adminOnlineStatus = false;

// Helper function to update admin status in database
function updateAdminStatus(online) {
  if (currentSession) {
    db.run(
      'UPDATE sessions SET admin_online = ? WHERE id = ?',
      [online ? 1 : 0, currentSession.id],
      (err) => {
        if (err) console.error('Error updating admin status:', err);
      }
    );
  }
}

// Authentication middleware
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  jwt.verify(token, clubConfig.jwtSecret, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Invalid or expired token' });
    }
    req.user = user;
    next();
  });
};

// Session control endpoints
app.post('/api/session/start', (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  
  db.get(
    'SELECT * FROM sessions WHERE date = ? AND active = 1',
    [today],
    (err, existingSession) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      if (existingSession) {
        currentSession = existingSession;
        adminOnlineStatus = true;
        updateAdminStatus(true);
        
        // Initialize tables for existing session
        initializeTables(existingSession.id);
        
        io.emit('session-started', currentSession);
        return res.json({ 
          message: 'Session resumed', 
          session: currentSession 
        });
      }

      // Create new session
      db.run(
        'INSERT INTO sessions (date, active, admin_online) VALUES (?, 1, 1)',
        [today],
        function(err) {
          if (err) {
            return res.status(500).json({ error: 'Failed to create session' });
          }

          db.get(
            'SELECT * FROM sessions WHERE id = ?',
            [this.lastID],
            (err, newSession) => {
              if (err) {
                return res.status(500).json({ error: 'Failed to retrieve session' });
              }

              currentSession = newSession;
              adminOnlineStatus = true;
              
              // Initialize tables for new session
              initializeTables(newSession.id);
              
              io.emit('session-started', currentSession);
              res.json({ 
                message: 'Session started successfully', 
                session: currentSession 
              });
            }
          );
        }
      );
    }
  );
});

app.post('/api/session/end', (req, res) => {
  if (!currentSession) {
    return res.status(400).json({ error: 'No active session' });
  }

  const endTime = new Date().toISOString();
  
  db.run(
    'UPDATE sessions SET active = 0, ended_at = ?, admin_online = 0 WHERE id = ?',
    [endTime, currentSession.id],
    (err) => {
      if (err) {
        return res.status(500).json({ error: 'Failed to end session' });
      }

      // End all active frames
      db.run(
        'UPDATE frames SET end_time = ?, duration_minutes = CAST((julianday(?) - julianday(start_time)) * 24 * 60 AS INTEGER) WHERE session_id = ? AND end_time IS NULL',
        [endTime, endTime, currentSession.id],
        (err) => {
          if (err) console.error('Error ending active frames:', err);
        }
      );

      io.emit('session-ended', { sessionId: currentSession.id });
      currentSession = null;
      adminOnlineStatus = false;

      res.json({ message: 'Session ended successfully' });
    }
  );
});

app.get('/api/session/status', (req, res) => {
  res.json({
    active: currentSession ? currentSession.active : false,
    adminOnline: adminOnlineStatus,
    session: currentSession
  });
});

// Initialize tables for a session
function initializeTables(sessionId) {
  for (let i = 1; i <= clubConfig.totalTables; i++) {
    db.run(
      'INSERT OR IGNORE INTO tables (session_id, table_number, status) VALUES (?, ?, ?)',
      [sessionId, i, 'free'],
      (err) => {
        if (err) console.error(`Error creating table ${i}:`, err);
      }
    );
  }
}

// Table management endpoints
app.get('/api/tables', (req, res) => {
  if (!currentSession) {
    return res.status(400).json({ error: 'No active session' });
  }

  db.all(
    `SELECT t.*, f.start_time, f.duration_minutes, f.amount 
     FROM tables t 
     LEFT JOIN frames f ON t.current_frame_id = f.id 
     WHERE t.session_id = ? 
     ORDER BY t.table_number`,
    [currentSession.id],
    (err, tables) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }
      res.json(tables);
    }
  );
});

app.post('/api/tables/:tableNumber/start-frame', (req, res) => {
  if (!currentSession) {
    return res.status(400).json({ error: 'No active session' });
  }

  const { tableNumber } = req.params;
  
  db.get(
    'SELECT * FROM tables WHERE session_id = ? AND table_number = ?',
    [currentSession.id, tableNumber],
    (err, table) => {
      if (err || !table) {
        return res.status(404).json({ error: 'Table not found' });
      }

      if (table.status === 'occupied') {
        return res.status(400).json({ error: 'Table is already occupied' });
      }

      // Create new frame
      db.run(
        'INSERT INTO frames (table_id, session_id) VALUES (?, ?)',
        [table.id, currentSession.id],
        function(err) {
          if (err) {
            return res.status(500).json({ error: 'Failed to start frame' });
          }

          const frameId = this.lastID;

          // Update table status
          db.run(
            'UPDATE tables SET status = ?, current_frame_id = ? WHERE id = ?',
            ['occupied', frameId, table.id],
            (err) => {
              if (err) {
                return res.status(500).json({ error: 'Failed to update table' });
              }

              io.emit('table-updated', {
                tableNumber: parseInt(tableNumber),
                status: 'occupied',
                frameId: frameId,
                startTime: new Date().toISOString()
              });

              res.json({ 
                message: 'Frame started', 
                frameId: frameId,
                tableNumber: parseInt(tableNumber)
              });
            }
          );
        }
      );
    }
  );
});

app.post('/api/tables/:tableNumber/end-frame', (req, res) => {
  if (!currentSession) {
    return res.status(400).json({ error: 'No active session' });
  }

  const { tableNumber } = req.params;
  const endTime = new Date().toISOString();
  
  db.get(
    'SELECT * FROM tables WHERE session_id = ? AND table_number = ?',
    [currentSession.id, tableNumber],
    (err, table) => {
      if (err || !table || !table.current_frame_id) {
        return res.status(404).json({ error: 'No active frame found' });
      }

      db.get(
        'SELECT * FROM frames WHERE id = ?',
        [table.current_frame_id],
        (err, frame) => {
          if (err || !frame) {
            return res.status(404).json({ error: 'Frame not found' });
          }

          // Calculate duration and amount
          const startTime = new Date(frame.start_time);
          const endTimeDate = new Date(endTime);
          const durationMinutes = Math.ceil((endTimeDate - startTime) / (1000 * 60));
          const amount = (durationMinutes / 60) * clubConfig.frameRate;

          // Update frame
          db.run(
            'UPDATE frames SET end_time = ?, duration_minutes = ?, amount = ? WHERE id = ?',
            [endTime, durationMinutes, amount.toFixed(2), frame.id],
            (err) => {
              if (err) {
                return res.status(500).json({ error: 'Failed to end frame' });
              }

              // Update table status
              db.run(
                'UPDATE tables SET status = ?, current_frame_id = NULL WHERE id = ?',
                ['free', table.id],
                (err) => {
                  if (err) {
                    return res.status(500).json({ error: 'Failed to update table' });
                  }

                  io.emit('table-updated', {
                    tableNumber: parseInt(tableNumber),
                    status: 'free',
                    frameId: null,
                    endTime: endTime,
                    duration: durationMinutes,
                    amount: amount.toFixed(2)
                  });

                  res.json({ 
                    message: 'Frame ended', 
                    duration: durationMinutes,
                    amount: amount.toFixed(2)
                  });
                }
              );
            }
          );
        }
      );
    }
  );
});

// Customer request endpoints
app.post('/api/requests', (req, res) => {
  if (!currentSession || !adminOnlineStatus) {
    return res.status(503).json({ error: 'Club is offline or session not active' });
  }

  const { tableNumber, customerName, phone } = req.body;

  if (!tableNumber || !customerName || !phone) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  db.get(
    'SELECT * FROM tables WHERE session_id = ? AND table_number = ?',
    [currentSession.id, tableNumber],
    (err, table) => {
      if (err || !table) {
        return res.status(404).json({ error: 'Table not found' });
      }

      // Create customer request
      db.run(
        'INSERT INTO requests (table_id, customer_name, phone, session_id) VALUES (?, ?, ?, ?)',
        [table.id, customerName, phone, currentSession.id],
        function(err) {
          if (err) {
            return res.status(500).json({ error: 'Failed to create request' });
          }

          const request = {
            id: this.lastID,
            table_id: table.id,
            table_number: tableNumber,
            customer_name: customerName,
            phone: phone,
            status: 'pending',
            created_at: new Date().toISOString(),
            session_id: currentSession.id
          };

          // Notify admin about new request
          io.emit('new-request', request);

          res.json({ 
            message: 'Request submitted successfully', 
            request: request 
          });
        }
      );
    }
  );
});

app.get('/api/requests', (req, res) => {
  if (!currentSession) {
    return res.status(400).json({ error: 'No active session' });
  }

  db.all(
    `SELECT r.*, t.table_number 
     FROM requests r 
     JOIN tables t ON r.table_id = t.id 
     WHERE r.session_id = ? 
     ORDER BY r.created_at DESC`,
    [currentSession.id],
    (err, requests) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }
      res.json(requests);
    }
  );
});

app.patch('/api/requests/:requestId', (req, res) => {
  if (!currentSession) {
    return res.status(400).json({ error: 'No active session' });
  }

  const { requestId } = req.params;
  const { status } = req.body;

  if (!['accepted', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }

  db.run(
    'UPDATE requests SET status = ? WHERE id = ? AND session_id = ?',
    [status, requestId, currentSession.id],
    function(err) {
      if (err) {
        return res.status(500).json({ error: 'Failed to update request' });
      }

      if (this.changes === 0) {
        return res.status(404).json({ error: 'Request not found' });
      }

      // Notify all clients about request status update
      io.emit('request-updated', { requestId: parseInt(requestId), status });

      res.json({ message: 'Request updated successfully' });
    }
  );
});

// Frame payment endpoint
app.post('/api/frames/:frameId/payment', (req, res) => {
  if (!currentSession) {
    return res.status(400).json({ error: 'No active session' });
  }

  const { frameId } = req.params;

  db.run(
    'UPDATE frames SET payment_received = 1 WHERE id = ? AND session_id = ?',
    [frameId, currentSession.id],
    function(err) {
      if (err) {
        return res.status(500).json({ error: 'Failed to update payment status' });
      }

      if (this.changes === 0) {
        return res.status(404).json({ error: 'Frame not found' });
      }

      // Broadcast payment update
      io.emit('payment-received', { frameId: parseInt(frameId) });

      res.json({ message: 'Payment recorded successfully' });
    }
  );
});

// Owner authentication
app.post('/api/owner/login', (req, res) => {
  const { username, password } = req.body;

  if (!currentSession || !adminOnlineStatus) {
    return res.status(503).json({ error: 'Club is offline or session not active' });
  }

  if (username === clubConfig.ownerCredentials.username && 
      password === clubConfig.ownerCredentials.password) {
    
    const token = jwt.sign(
      { username: username, role: 'owner' },
      clubConfig.jwtSecret,
      { expiresIn: '8h' }
    );

    res.json({
      message: 'Login successful',
      token: token,
      clubName: clubConfig.clubName
    });
  } else {
    res.status(401).json({ error: 'Invalid credentials' });
  }
});

// Protected owner routes
app.get('/api/owner/dashboard', authenticateToken, (req, res) => {
  if (!currentSession || !adminOnlineStatus) {
    return res.status(503).json({ error: 'Club is offline or session not active' });
  }

  // Get today's session data
  const today = new Date().toISOString().split('T')[0];
  
  db.all(
    `SELECT 
      COUNT(f.id) as total_frames,
      SUM(f.amount) as total_revenue,
      SUM(CASE WHEN f.payment_received = 1 THEN f.amount ELSE 0 END) as collected_revenue,
      AVG(f.duration_minutes) as avg_duration
     FROM frames f 
     JOIN sessions s ON f.session_id = s.id 
     WHERE s.date = ? AND f.end_time IS NOT NULL`,
    [today],
    (err, stats) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      res.json({
        session: currentSession,
        stats: stats[0] || {
          total_frames: 0,
          total_revenue: 0,
          collected_revenue: 0,
          avg_duration: 0
        }
      });
    }
  );
});

// Analytics endpoints for owner dashboard
app.get('/api/owner/analytics/revenue', authenticateToken, (req, res) => {
  if (!currentSession || !adminOnlineStatus) {
    return res.status(503).json({ error: 'Club is offline or session not active' });
  }

  const { period = 'today' } = req.query;
  let dateCondition = '';
  
  switch (period) {
    case 'today':
      dateCondition = "DATE(s.date) = DATE('now')";
      break;
    case 'week':
      dateCondition = "DATE(s.date) >= DATE('now', '-7 days')";
      break;
    case 'month':
      dateCondition = "DATE(s.date) >= DATE('now', '-30 days')";
      break;
    default:
      dateCondition = "DATE(s.date) = DATE('now')";
  }

  db.all(
    `SELECT 
      s.date,
      COUNT(f.id) as frames_count,
      SUM(f.amount) as total_revenue,
      SUM(CASE WHEN f.payment_received = 1 THEN f.amount ELSE 0 END) as collected_revenue,
      AVG(f.duration_minutes) as avg_duration
     FROM sessions s
     LEFT JOIN frames f ON s.id = f.session_id AND f.end_time IS NOT NULL
     WHERE ${dateCondition}
     GROUP BY s.date
     ORDER BY s.date`,
    (err, analytics) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }
      res.json(analytics);
    }
  );
});

app.get('/api/owner/analytics/tables', authenticateToken, (req, res) => {
  if (!currentSession || !adminOnlineStatus) {
    return res.status(503).json({ error: 'Club is offline or session not active' });
  }

  db.all(
    `SELECT 
      t.table_number,
      COUNT(f.id) as total_frames,
      SUM(f.duration_minutes) as total_minutes,
      SUM(f.amount) as total_revenue
     FROM tables t
     LEFT JOIN frames f ON t.id = f.table_id AND f.end_time IS NOT NULL
     WHERE t.session_id = ?
     GROUP BY t.id, t.table_number
     ORDER BY t.table_number`,
    [currentSession.id],
    (err, tableStats) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }
      res.json(tableStats);
    }
  );
});

// Data export endpoint
app.get('/api/export/:format', (req, res) => {
  if (!currentSession) {
    return res.status(400).json({ error: 'No active session' });
  }

  const { format } = req.params;
  const { date = new Date().toISOString().split('T')[0] } = req.query;

  if (!['csv', 'json'].includes(format)) {
    return res.status(400).json({ error: 'Invalid format. Use csv or json.' });
  }

  db.all(
    `SELECT 
      s.date,
      s.started_at,
      s.ended_at,
      t.table_number,
      f.start_time,
      f.end_time,
      f.duration_minutes,
      f.amount,
      f.payment_received
     FROM sessions s
     JOIN tables t ON s.id = t.session_id
     JOIN frames f ON t.id = f.table_id
     WHERE s.date = ? AND f.end_time IS NOT NULL
     ORDER BY f.start_time`,
    [date],
    (err, exportData) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      if (format === 'json') {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Content-Disposition', `attachment; filename="club-data-${date}.json"`);
        res.json(exportData);
      } else {
        // CSV format
        const csvHeaders = [
          'Date', 'Session Start', 'Session End', 'Table', 
          'Frame Start', 'Frame End', 'Duration (min)', 'Amount', 'Paid'
        ].join(',');

        const csvRows = exportData.map(row => [
          row.date,
          row.started_at,
          row.ended_at || '',
          row.table_number,
          row.start_time,
          row.end_time,
          row.duration_minutes,
          row.amount,
          row.payment_received ? 'Yes' : 'No'
        ].join(','));

        const csvContent = [csvHeaders, ...csvRows].join('\n');

        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', `attachment; filename="club-data-${date}.csv"`);
        res.send(csvContent);
      }
    }
  );
});

// Sync queue management for offline operations
app.post('/api/sync/queue', (req, res) => {
  const { operations } = req.body;

  if (!Array.isArray(operations)) {
    return res.status(400).json({ error: 'Operations must be an array' });
  }

  const processOperation = (operation, callback) => {
    const { type, data } = operation;

    switch (type) {
      case 'start_frame':
        // Process offline frame start
        db.run(
          'INSERT INTO frames (table_id, start_time, session_id) VALUES (?, ?, ?)',
          [data.tableId, data.startTime, currentSession?.id],
          callback
        );
        break;

      case 'end_frame':
        // Process offline frame end
        db.run(
          'UPDATE frames SET end_time = ?, duration_minutes = ?, amount = ? WHERE id = ?',
          [data.endTime, data.duration, data.amount, data.frameId],
          callback
        );
        break;

      case 'payment_received':
        // Process offline payment
        db.run(
          'UPDATE frames SET payment_received = 1 WHERE id = ?',
          [data.frameId],
          callback
        );
        break;

      default:
        callback(new Error('Unknown operation type'));
    }
  };

  let processed = 0;
  let errors = [];

  operations.forEach((operation, index) => {
    processOperation(operation, (err) => {
      processed++;
      if (err) {
        errors.push({ index, error: err.message });
      }

      if (processed === operations.length) {
        res.json({
          message: 'Sync completed',
          processed: processed - errors.length,
          errors: errors
        });

        // Broadcast sync completion
        io.emit('sync-completed', {
          processed: processed - errors.length,
          errors: errors.length
        });
      }
    });
  });
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    session: {
      active: currentSession ? currentSession.active : false,
      adminOnline: adminOnlineStatus
    },
    database: 'connected'
  });
});

// Socket connection handling
io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);

  // Send current session status to newly connected client
  socket.emit('session-status', {
    active: currentSession ? currentSession.active : false,
    adminOnline: adminOnlineStatus,
    session: currentSession
  });

  // Handle admin connection
  socket.on('admin-connect', () => {
    adminOnlineStatus = true;
    updateAdminStatus(true);
    io.emit('admin-status', { online: true });
    console.log('Admin connected');
  });

  // Handle admin disconnect
  socket.on('admin-disconnect', () => {
    adminOnlineStatus = false;
    updateAdminStatus(false);
    io.emit('admin-status', { online: false });
    console.log('Admin disconnected');
  });

  // Handle heartbeat for connection monitoring
  socket.on('heartbeat', () => {
    socket.emit('heartbeat-response', { timestamp: new Date().toISOString() });
  });

  // Handle admin-specific events
  socket.on('admin-heartbeat', () => {
    adminOnlineStatus = true;
    updateAdminStatus(true);
    socket.emit('admin-heartbeat-response');
  });

  // Handle frame timer updates for real-time duration tracking
  socket.on('request-frame-update', (frameId) => {
    if (currentSession) {
      db.get(
        'SELECT * FROM frames WHERE id = ? AND session_id = ?',
        [frameId, currentSession.id],
        (err, frame) => {
          if (!err && frame) {
            const duration = Math.floor((new Date() - new Date(frame.start_time)) / (1000 * 60));
            socket.emit('frame-update', {
              frameId: frameId,
              duration: duration,
              startTime: frame.start_time
            });
          }
        }
      );
    }
  });

  // Handle disconnection
  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
  });
});

// Cleanup function for old data (run daily)
const cleanupOldData = () => {
  const oneYearAgo = new Date();
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
  const cutoffDate = oneYearAgo.toISOString().split('T')[0];

  db.run('DELETE FROM sessions WHERE date < ?', [cutoffDate], (err) => {
    if (err) {
      console.error('Error cleaning up old data:', err);
    } else {
      console.log('Old data cleanup completed');
    }
  });
};

// Run cleanup daily at midnight
setInterval(cleanupOldData, 24 * 60 * 60 * 1000);

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('Shutting down server...');
  
  if (currentSession) {
    db.run(
      'UPDATE sessions SET admin_online = 0 WHERE id = ?',
      [currentSession.id],
      () => {
        db.close((err) => {
          if (err) {
            console.error('Error closing database:', err);
          }
          process.exit(0);
        });
      }
    );
  } else {
    db.close((err) => {
      if (err) {
        console.error('Error closing database:', err);
      }
      process.exit(0);
    });
  }
});

// Start server
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Snooker Club Management Server running on port ${PORT}`);
  console.log(`Club: ${clubConfig.clubName}`);
});

module.exports = { app, io, db };