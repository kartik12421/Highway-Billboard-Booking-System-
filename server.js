const express = require('express');
const bcrypt = require('bcrypt');
const mysql = require('mysql2');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware to parse JSON bodies
app.use(express.json());

const session = require('express-session');

app.use(session({
    secret: 'your_secret_key', // Replace with a strong secret key
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false } // Set to true if using HTTPS
}));

// Middleware to protect static files
app.use((req, res, next) => {
    const publicPaths = ['/login.html', '/register.html', '/styles.css', '/app.js'];
    const isPublicPath = publicPaths.some(path => req.path.startsWith(path));

    if (isPublicPath || req.session.user) {
        next();
    } else {
        // Redirect to login page for any other unauthenticated access
        if (req.path === '/' || req.path === '/index.html' || req.path === '/admin.html') {
            return res.redirect('/login.html');
        }
        next(); // Allow other static files to be served, but they won't be linked from protected pages
    }
});

// Serve static files from the 'public' directory
app.use(express.static(path.join(__dirname, 'public')));

// MySQL Connection Pool
let db;

const dbConfig = {
    host: 'localhost',
    user: 'root', // Replace with your MySQL username
    password: 'sql@123', // Replace with your MySQL password
};

// Create a connection for database creation
const initDbConnection = mysql.createConnection(dbConfig);

initDbConnection.connect(err => {
    if (err) {
        console.error('Error connecting to MySQL for database initialization:', err);
        return;
    }
    console.log('Connected to MySQL for database initialization.');

    initDbConnection.query('CREATE DATABASE IF NOT EXISTS ad_boards_db', (err) => {
        if (err) {
            console.error('Error creating database:', err);
            initDbConnection.end();
            return;
        }
        console.log('Database "ad_boards_db" ensured.');
        initDbConnection.end(); // Close the initial connection
        
        // Now, create the main connection pool with the database specified
        db = mysql.createConnection({ ...dbConfig, database: 'ad_boards_db' });

        db.connect(err => {
            if (err) {
                console.error('Error connecting to ad_boards_db:', err);
                return;
            }
            console.log('Connected to ad_boards_db.');

            // Create boards table if it doesn't exist
            const createTableSql = `
            CREATE TABLE IF NOT EXISTS boards (
                id INT AUTO_INCREMENT PRIMARY KEY,
                location VARCHAR(255) NOT NULL,
                size VARCHAR(255) NOT NULL,
                price DECIMAL(10, 2) NOT NULL,
                is_available BOOLEAN DEFAULT TRUE,
                booking_date DATETIME NULL,
                booking_user_id INT NULL,
                seller_id INT NULL,
                FOREIGN KEY (seller_id) REFERENCES users(id)
            );
            `;
            db.query(createTableSql, (err) => {
                if (err) {
                    console.error('Error creating boards table:', err);
                    return;
                }
                console.log('Table "boards" ensured.');
            });

            // Create users table if it doesn't exist
            const createUsersTableSql = `
            CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(255) NOT NULL UNIQUE,
                password VARCHAR(255) NOT NULL,
                email VARCHAR(255) NOT NULL UNIQUE,
                phone_number VARCHAR(20)
            );
            `;
            db.query(createUsersTableSql, (err) => {
                if (err) {
                    console.error('Error creating users table:', err);
                    return;
                }
                console.log('Table "users" ensured.');
            });

            // Create messages table if it doesn't exist
            const createMessagesTableSql = `
            CREATE TABLE IF NOT EXISTS messages (
                id INT AUTO_INCREMENT PRIMARY KEY,
                sender_id INT NOT NULL,
                receiver_id INT NOT NULL,
                board_id INT NOT NULL,
                message_text TEXT NOT NULL,
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                read_status BOOLEAN DEFAULT FALSE,
                FOREIGN KEY (sender_id) REFERENCES users(id),
                FOREIGN KEY (receiver_id) REFERENCES users(id),
                FOREIGN KEY (board_id) REFERENCES boards(id)
            );
            `;
            db.query(createMessagesTableSql, (err) => {
                if (err) {
                    console.error('Error creating messages table:', err);
                    return;
                }
                console.log('Table "messages" ensured.');
            });

            // Schedule a task to reset booked boards after a certain time
            const BOOKING_DURATION_MS = 60 * 1000; // 1 minute for demonstration

            setInterval(() => {
                const resetSql = 'UPDATE boards SET is_available = TRUE, booking_date = NULL, booking_user_id = NULL WHERE is_available = FALSE AND booking_date IS NOT NULL AND DATE_ADD(booking_date, INTERVAL ? SECOND) <= NOW()';
                // Convert milliseconds to seconds for TIMESTAMPDIFF
                const durationInSeconds = BOOKING_DURATION_MS / 1000;
                db.query(resetSql, [durationInSeconds], (err, result) => {
                    if (err) {
                        console.error('Error resetting booked boards:', err);
                        return;
                    }
                    if (result.affectedRows > 0) {
                        console.log(`Reset ${result.affectedRows} booked board(s) to available.`);
                    }
                });
            }, BOOKING_DURATION_MS / 2); // Check every half the booking duration
        });
    });
});

// API Endpoints for User Authentication

// POST /api/register: Register a new user
app.post('/api/register', async (req, res) => {
    const { username, password, email, phone_number } = req.body;

    if (!username || !password || !email) {
        return res.status(400).json({ error: 'Username, password, and email are required' });
    }

    try {
        // Check if username or email already exists
        const checkUserSql = 'SELECT id FROM users WHERE username = ? OR email = ?';
        db.query(checkUserSql, [username, email], async (err, results) => {
            if (err) {
                console.error('Error checking for existing user:', err);
                return res.status(500).json({ error: 'Failed to register user' });
            }
            if (results.length > 0) {
                return res.status(409).json({ error: 'Username or email already exists' });
            }

            // Hash password
            const hashedPassword = await bcrypt.hash(password, 10); // 10 salt rounds

            // Insert new user
            const insertUserSql = 'INSERT INTO users (username, password, email, phone_number) VALUES (?, ?, ?, ?)';
            db.query(insertUserSql, [username, hashedPassword, email, phone_number], (err, result) => {
                if (err) {
                    console.error('Error inserting new user:', err);
                    return res.status(500).json({ error: 'Failed to register user' });
                }
                res.status(201).json({ message: 'User registered successfully', userId: result.insertId });
            });
        });
    } catch (error) {
        console.error('Error during password hashing:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/login: Authenticate a user
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    console.log('Login attempt for username:', username);

    if (!username || !password) {
        console.log('Login failed: Username or password missing.');
        return res.status(400).json({ error: 'Username and password are required' });
    }

    try {
        const sql = 'SELECT * FROM users WHERE username = ?';
        db.query(sql, [username], async (err, results) => {
            if (err) {
                console.error('Error fetching user during login:', err);
                return res.status(500).json({ error: 'Failed to log in' });
            }
            if (results.length === 0) {
                console.log('Login failed: User not found.');
                return res.status(401).json({ error: 'Invalid username or password' });
            }

            const user = results[0];
            const isMatch = await bcrypt.compare(password, user.password);

            if (!isMatch) {
                console.log('Login failed: Password mismatch.');
                return res.status(401).json({ error: 'Invalid username or password' });
            }

            req.session.user = {
                id: user.id,
                username: user.username,
                email: user.email
            };
            console.log('Login successful for user:', user.username);
            res.json({ message: 'Logged in successfully', user: { id: user.id, username: user.username, email: user.email } });
        });
    } catch (error) {
        console.error('Error during login process:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/logout: Log out a user
app.post('/api/logout', (req, res) => {
    req.session.destroy(err => {
        if (err) {
            console.error('Error destroying session:', err);
            return res.status(500).json({ error: 'Failed to log out' });
        }
        res.json({ message: 'Logged out successfully' });
    });
});

// Middleware to check if user is authenticated
function isAuthenticated(req, res, next) {
    if (req.session.user) {
        next();
    } else {
        res.status(401).json({ error: 'Unauthorized: Please log in' });
    }
}

// API Endpoints

// GET /api/boards: Fetch all available boards
app.get('/api/boards', isAuthenticated, (req, res) => {
    const sql = 'SELECT * FROM boards';
    db.query(sql, (err, results) => {
        if (err) {
            console.error('Error fetching boards:', err);
            res.status(500).json({ error: 'Failed to fetch boards' });
            return;
        }
        res.json(results);
    });
});

// POST /api/boards: Add a new board
app.post('/api/boards', isAuthenticated, (req, res) => {
    const { location, size, price } = req.body;
    const sellerId = req.session.user.id; // Get seller ID from session
    if (!location || !size || !price || !sellerId) {
        return res.status(400).json({ error: 'Location, size, price, and seller ID are required' });
    }
    const sql = 'INSERT INTO boards (location, size, price, seller_id) VALUES (?, ?, ?, ?)';
    db.query(sql, [location, size, price, sellerId], (err, result) => {
        if (err) {
            console.error('Error adding new board:', err);
            res.status(500).json({ error: 'Failed to add new board' });
            return;
        }
        res.status(201).json({ message: 'Board added successfully', id: result.insertId });
    });
});

// POST /api/boards/:id/book: Update the is_available status of a specific board to FALSE
app.post('/api/boards/:id/book', isAuthenticated, (req, res) => {
    const boardId = req.params.id;
    if (!req.session.user || !req.session.user.id) {
        console.error('Error booking board: User session or user ID not found.');
        return res.status(401).json({ error: 'Unauthorized: User session not found.' });
    }
    const userId = req.session.user.id;
    console.log(`Attempting to book board ${boardId} for user ${userId}`);
    const sql = 'UPDATE boards SET is_available = FALSE, booking_date = NOW(), booking_user_id = ? WHERE id = ?';
    db.query(sql, [userId, boardId], (err, result) => {
        if (err) {
            console.error('Error booking board:', err);
            res.status(500).json({ error: 'Failed to book board' });
            return;
        }
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Board not found or already booked' });
        }
        res.json({ message: `Board ${boardId} booked successfully` });
    });
});

// POST /api/boards/bulk-book: Book multiple boards
app.post('/api/boards/bulk-book', isAuthenticated, async (req, res) => {
    const { boardIds } = req.body;
    const userId = req.session.user.id;

    if (!boardIds || !Array.isArray(boardIds) || boardIds.length === 0) {
        return res.status(400).json({ error: 'An array of board IDs is required.' });
    }

    try {
        const sql = 'UPDATE boards SET is_available = FALSE, booking_date = NOW(), booking_user_id = ? WHERE id IN (?) AND is_available = TRUE';
        db.query(sql, [userId, boardIds], (err, result) => {
            if (err) {
                console.error('Error bulk booking boards:', err);
                return res.status(500).json({ error: 'Failed to bulk book boards' });
            }
            if (result.affectedRows === 0) {
                return res.status(404).json({ message: 'No available boards found for the given IDs, or they were already booked.' });
            }
            res.json({ message: `Successfully booked ${result.affectedRows} board(s).` });
        });
    } catch (error) {
        console.error('Error during bulk booking:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/user/boards: Fetch boards booked by the current user
app.get('/api/user/boards', isAuthenticated, (req, res) => {
    const userId = req.session.user.id;
    const sql = 'SELECT * FROM boards WHERE booking_user_id = ?';
    db.query(sql, [userId], (err, results) => {
        if (err) {
            console.error("Error fetching user's boards:", err);
            res.status(500).json({ error: "Failed to fetch user's boards" });
            return;
        }
        res.json(results);
    });
});

// GET /api/current-user: Get current logged-in user's information
app.get('/api/current-user', (req, res) => {
    if (req.session.user) {
        res.json({ user: req.session.user });
    } else {
        res.json({ user: null });
    }
});

// POST /api/messages: Send a new message
app.post('/api/messages', isAuthenticated, async (req, res) => {
    const { receiverId, boardId, messageText } = req.body;
    const senderId = req.session.user.id;

    if (!receiverId || !boardId || !messageText) {
        return res.status(400).json({ error: 'Receiver ID, Board ID, and Message Text are required.' });
    }

    try {
        const sql = 'INSERT INTO messages (sender_id, receiver_id, board_id, message_text) VALUES (?, ?, ?, ?)';
        db.query(sql, [senderId, receiverId, boardId, messageText], (err, result) => {
            if (err) {
                console.error('Error sending message:', err);
                return res.status(500).json({ error: 'Failed to send message.' });
            }
            res.status(201).json({ message: 'Message sent successfully', messageId: result.insertId });
        });
    } catch (error) {
        console.error('Error during message sending:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/messages/board/:boardId: Retrieve messages for a specific board
app.get('/api/messages/board/:boardId', isAuthenticated, async (req, res) => {
    const boardId = req.params.boardId;
    const userId = req.session.user.id;
    console.log(`Fetching messages for board ${boardId} for user ${userId}`);

    try {
        // Ensure the user is either the buyer or the seller of this board
        const checkAccessSql = 'SELECT booking_user_id, seller_id FROM boards WHERE id = ?';
        db.query(checkAccessSql, [boardId], (err, boardResults) => {
            if (err) {
                console.error('Error checking board access:', err);
                return res.status(500).json({ error: 'Failed to check board access.' });
            }
            console.log(`Board access check for board ${boardId}:`, boardResults);
            if (boardResults.length === 0) {
                return res.status(404).json({ error: 'Board not found.' });
            }

            const board = boardResults[0];
            if (board.booking_user_id !== userId && board.seller_id !== userId) {
                return res.status(403).json({ error: 'Forbidden: You do not have access to this conversation.' });
            }

            const sql = 'SELECT m.*, s.username as sender_username, r.username as receiver_username FROM messages m JOIN users s ON m.sender_id = s.id JOIN users r ON m.receiver_id = r.id WHERE m.board_id = ? AND (m.sender_id = ? OR m.receiver_id = ?) ORDER BY m.timestamp ASC';
            db.query(sql, [boardId, userId, userId], (err, results) => {
                if (err) {
                    console.error('Error fetching messages for board:', err);
                    return res.status(500).json({ error: 'Failed to fetch messages.' });
                }
                console.log(`Messages for board ${boardId}:`, results);
                res.json(results);
            });
        });
    } catch (error) {
        console.error('Error during message fetching:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/messages/inbox: Retrieve all conversations for the logged-in user
app.get('/api/messages/inbox', isAuthenticated, async (req, res) => {
    const userId = req.session.user.id;
    console.log(`Fetching inbox for user: ${userId}`);

    try {
        // Get distinct board IDs involved in conversations with the user
        const distinctBoardsSql = 'SELECT DISTINCT board_id FROM messages WHERE sender_id = ? OR receiver_id = ?';
        db.query(distinctBoardsSql, [userId, userId], async (err, boardResults) => {
            if (err) {
                console.error('Error fetching distinct boards for inbox:', err);
                return res.status(500).json({ error: 'Failed to fetch inbox.' });
            }
            console.log(`Distinct boards for user ${userId}:`, boardResults);

            const conversations = [];
            for (const boardRow of boardResults) {
                const boardId = boardRow.board_id;
                // Get the latest message for each conversation (board)
                const latestMessageSql = 'SELECT m.*, s.username as sender_username, r.username as receiver_username, b.location as board_location FROM messages m JOIN users s ON m.sender_id = s.id JOIN users r ON m.receiver_id = r.id JOIN boards b ON m.board_id = b.id WHERE m.board_id = ? AND (m.sender_id = ? OR m.receiver_id = ?) ORDER BY m.timestamp DESC LIMIT 1';
                const [latestMessageErr, latestMessageResult] = await new Promise(resolve => {
                    db.query(latestMessageSql, [boardId, userId, userId], (err, result) => resolve([err, result]));
                });

                if (latestMessageErr) {
                    console.error('Error fetching latest message for board:', latestMessageErr);
                    continue; // Skip this board and continue with others
                }

                if (latestMessageResult.length > 0) {
                    conversations.push(latestMessageResult[0]);
                }
            }
            // Sort conversations by latest message timestamp
            conversations.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
            res.json(conversations);
        });
    } catch (error) {
        console.error('Error during inbox fetching:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Start the server
app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});


