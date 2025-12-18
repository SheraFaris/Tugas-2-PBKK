import http from "node:http";
import url from "node:url";
import Database from "better-sqlite3";
import path from "node:path";

// Database setup
const dbPath = path.join(process.cwd(), "users.db");
let db: Database.Database;

// Initialize database
const initDatabase = () => {
  db = new Database(dbPath);

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      age INTEGER NOT NULL,
      isAdmin INTEGER NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    )
  `);

  // Create indexes for better performance
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_users_name ON users(name);
    CREATE INDEX IF NOT EXISTS idx_users_age ON users(age);
    CREATE INDEX IF NOT EXISTS idx_users_isAdmin ON users(isAdmin);
  `)
};

type User = {
  id: number;
  name: string;
  age: number;
  isAdmin: boolean;
  createdAt: string;
  updatedAt: string;
};

// Helper function to parse request body
const parseBody = (req: http.IncomingMessage): Promise<any> => {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk.toString();
    });
    req.on("end", () => {
      try {
        if (!body) {
          resolve(null);
        } else {
          resolve(JSON.parse(body));
        }
      } catch (error) {
        reject(new Error("Invalid JSON"));
      }
    });
  });
};

// Validation helper
const validateUser = (
  data: any
): { valid: boolean; errors: string[]; trimmedData?: any } => {
  const errors: string[] = [];

  if (!data || typeof data !== "object") {
    errors.push("Request body is required");
    return { valid: false, errors };
  }

  // Validate name
  if (data.name === undefined || data.name === null) {
    errors.push("Name is required and must be a non-empty string");
  } else if (typeof data.name !== "string") {
    errors.push("Name is required and must be a non-empty string");
  } else {
    const trimmedName = data.name.trim();
    if (trimmedName.length === 0) {
      errors.push("Name is required and must be a non-empty string");
    } else if (trimmedName.length > 100) {
      errors.push("Name must be 100 characters or less");
    }
  }

  // Validate age
  if (data.age === undefined || data.age === null) {
    errors.push("Age is required");
  } else if (
    typeof data.age !== "number" ||
    !Number.isInteger(data.age) ||
    data.age < 0 ||
    data.age > 150
  ) {
    errors.push("Age must be a valid integer between 0 and 150");
  }

  // Validate isAdmin
  if (data.isAdmin === undefined || data.isAdmin === null) {
    errors.push("isAdmin is required");
  } else if (typeof data.isAdmin !== "boolean") {
    errors.push("isAdmin must be a boolean value");
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    trimmedData: {
      name: data.name.trim(),
      age: data.age,
      isAdmin: data.isAdmin,
    },
  };
};

// Helper to send JSON response
const sendJSON = (res: http.ServerResponse, statusCode: number, data: any) => {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(data));
};

export const createMyServer = (): http.Server => {
  // Initialize database when server is created
  initDatabase();

  const server = http.createServer(async (req, res) => {
    // Set CORS headers
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    // Handle OPTIONS request
    if (req.method === "OPTIONS") {
      res.statusCode = 200;
      res.end();
      return;
    }

    const parsedUrl = url.parse(req.url || "", true);
    const pathname = parsedUrl.pathname;
    const method = req.method;

    try {
      // GET /users - Get all users
      if (pathname === "/users" && method === "GET") {
        const users = db.prepare("SELECT * FROM users").all() as any[];
        const formattedUsers = users.map((user) => ({
          ...user,
          isAdmin: Boolean(user.isAdmin),
        }));
        sendJSON(res, 200, formattedUsers);
        return;
      }

      // GET /users/:id - Get specific user
      if (pathname?.startsWith("/users/") && method === "GET") {
        const id = pathname.split("/")[2];

        if (!id) {
          sendJSON(res, 400, { error: "Invalid user ID" });
          return;
        }

        const userId = parseInt(id);
        if (isNaN(userId)) {
          sendJSON(res, 400, { error: "Invalid user ID" });
          return;
        }

        const user = db
          .prepare("SELECT * FROM users WHERE id = ?")
          .get(userId) as any;

        if (!user) {
          sendJSON(res, 404, { error: "User not found" });
          return;
        }

        sendJSON(res, 200, { ...user, isAdmin: Boolean(user.isAdmin) });
        return;
      }

      // POST /users - Create new user
      if (pathname === "/users" && method === "POST") {
        try {
          const body = await parseBody(req);
          const validation = validateUser(body);

          if (!validation.valid) {
            sendJSON(res, 400, {
              error: "Validation failed",
              details: validation.errors.join(", "),
            });
            return;
          }

          const { name, age, isAdmin } = validation.trimmedData!;
          const now = new Date().toISOString();

          const result = db
            .prepare(
              `INSERT INTO users (name, age, isAdmin, createdAt, updatedAt) 
               VALUES (?, ?, ?, ?, ?)`
            )
            .run(name, age, isAdmin ? 1 : 0, now, now);

          const newUser = db
            .prepare("SELECT * FROM users WHERE id = ?")
            .get(result.lastInsertRowid) as any;

          sendJSON(res, 201, {
            ...newUser,
            isAdmin: Boolean(newUser.isAdmin),
          });
          return;
        } catch (error: any) {
          if (error.message === "Invalid JSON") {
            sendJSON(res, 400, { error: "Invalid JSON" });
          } else {
            throw error;
          }
          return;
        }
      }

      // PUT /users/:id - Update user
      if (pathname?.startsWith("/users/") && method === "PUT") {
        const id = pathname.split("/")[2];

        if (!id) {
          sendJSON(res, 400, { error: "Invalid user ID" });
          return;
        }

        const userId = parseInt(id);
        if (isNaN(userId)) {
          sendJSON(res, 400, { error: "Invalid user ID" });
          return;
        }

        try {
          const body = await parseBody(req);
          const validation = validateUser(body);

          if (!validation.valid) {
            sendJSON(res, 400, {
              error: "Validation failed",
              details: validation.errors.join(", "),
            });
            return;
          }

          // Check if user exists
          const existingUser = db
            .prepare("SELECT * FROM users WHERE id = ?")
            .get(userId) as any;

          if (!existingUser) {
            sendJSON(res, 404, { error: "User not found" });
            return;
          }

          const { name, age, isAdmin } = validation.trimmedData!;
          const now = new Date().toISOString();

          db.prepare(
            `UPDATE users SET name = ?, age = ?, isAdmin = ?, updatedAt = ? 
             WHERE id = ?`
          ).run(name, age, isAdmin ? 1 : 0, now, userId);

          const updatedUser = db
            .prepare("SELECT * FROM users WHERE id = ?")
            .get(userId) as any;

          sendJSON(res, 200, {
            ...updatedUser,
            isAdmin: Boolean(updatedUser.isAdmin),
          });
          return;
        } catch (error: any) {
          if (error.message === "Invalid JSON") {
            sendJSON(res, 400, { error: "Invalid JSON" });
          } else {
            throw error;
          }
          return;
        }
      }

      // DELETE /users/:id - Delete user
      if (pathname?.startsWith("/users/") && method === "DELETE") {
        const id = pathname.split("/")[2];

        if (!id) {
          sendJSON(res, 400, { error: "Invalid user ID" });
          return;
        }

        const userId = parseInt(id);
        if (isNaN(userId)) {
          sendJSON(res, 400, { error: "Invalid user ID" });
          return;
        }

        // Check if user exists
        const user = db
          .prepare("SELECT * FROM users WHERE id = ?")
          .get(userId) as any;

        if (!user) {
          sendJSON(res, 404, { error: "User not found" });
          return;
        }

        db.prepare("DELETE FROM users WHERE id = ?").run(userId);

        sendJSON(res, 200, {
          message: "User deleted",
          user: { ...user, isAdmin: Boolean(user.isAdmin) },
        });
        return;
      }

      // 404 - Not found
      sendJSON(res, 404, { error: "Not found" });
    } catch (error) {
      console.error("Server error:", error);
      sendJSON(res, 500, { error: "Internal server error" });
    }
  });

  return server;
};

export const resetMyServerData = () => {
  try {
    if (db) {
      db.prepare("DELETE FROM users").run();
      db.prepare("DELETE FROM sqlite_sequence WHERE name = 'users'").run();
      console.log("Database reset completed");
    }
  } catch (error) {
    console.error("Error resetting database:", error);
  }
};

// Clean up database connection on process exit
process.on("exit", () => {
  if (db) {
    db.close();
  }
});

process.on("SIGINT", () => {
  if (db) {
    db.close();
  }
  process.exit(0);
});

process.on("SIGTERM", () => {
  if (db) {
    db.close();
  }
  process.exit(0);
});
