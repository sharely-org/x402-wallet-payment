import { config } from "dotenv";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { cors } from "hono/cors";
import { paymentMiddleware, Network, Resource } from "x402-hono";
import { v4 as uuidv4 } from "uuid";

config();

// Configuration from environment variables
const facilitatorUrl = process.env.FACILITATOR_URL as Resource || "https://x402.org/facilitator";
const payTo = process.env.ADDRESS as `0x${string}`;
const network = (process.env.NETWORK as Network) || "base-sepolia";
const port = parseInt(process.env.PORT || "3001");

if (!payTo) {
  console.error("❌ Please set your wallet ADDRESS in the .env file");
  process.exit(1);
}

const app = new Hono();

// Enable CORS for frontend
app.use("/*", cors({
  // origin: ["http://localhost:5173", "http://localhost:3000"],
  // credentials: true,
  origin: "*",
  credentials: false, 
}));

// Simple in-memory storage for sessions (use Redis/DB in production)
interface Session {
  id: string;
  createdAt: Date;
  expiresAt: Date;
  type: "24hour" | "onetime";
  used?: boolean;
}

const sessions = new Map<string, Session>();

// Configure x402 payment middleware with payment options
app.use(
  paymentMiddleware(
    payTo,
    {
      // 24-hour session access
      "/api/pay/session": {
        price: "$1.00",
        network,
      },
      // One-time access/payment
      "/api/pay/onetime": {
        price: "$0.10",
        network,
      },
      // Product recommendations - supports both payment options
      "/api/products-recommend/session": {
        price: "$1.00",
        network,
      },
      "/api/products-recommend/onetime": {
        price: "$0.10",
        network,
      },
    },
    {
      url: facilitatorUrl,
    },
  ),
);

// Free endpoint - health check
app.get("/api/health", (c) => {
  return c.json({
    status: "ok",
    message: "Server is running",
    config: {
      network,
      payTo,
      facilitator: facilitatorUrl,
    },
  });
});

// Free endpoint - get payment options
app.get("/api/payment-options", (c) => {
  return c.json({
    options: [
      {
        name: "Product Recommendations (24-Hour)",
        endpoint: "/api/products-recommend/session",
        price: "$1.00",
        description: "Get personalized product recommendations with 24-hour unlimited access",
      },
      {
        name: "Product Recommendations (One-Time)",
        endpoint: "/api/products-recommend/onetime",
        price: "$0.10",
        description: "Get product recommendations with single-use access",
      },
    ],
  });
});

// Paid endpoint - 24-hour session access ($1.00)
app.post("/api/pay/session", (c) => {
  const sessionId = uuidv4();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000); // 24 hours
  
  const session: Session = {
    id: sessionId,
    createdAt: now,
    expiresAt,
    type: "24hour",
  };

  sessions.set(sessionId, session);

  return c.json({
    success: true,
    sessionId,
    message: "24-hour access granted!",
    session: {
      id: sessionId,
      type: "24hour",
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      validFor: "24 hours",
    },
  });
});

// Paid endpoint - one-time access/payment ($0.10)
app.post("/api/pay/onetime", async (c) => {
  const sessionId = uuidv4();
  const now = new Date();
  
  const session: Session = {
    id: sessionId,
    createdAt: now,
    expiresAt: new Date(now.getTime() + 5 * 60 * 1000), // 5 minutes to use
    type: "onetime",
    used: false,
  };

  sessions.set(sessionId, session);

  return c.json({
    success: true,
    sessionId,
    message: "One-time access granted!",
    access: {
      id: sessionId,
      type: "onetime",
      createdAt: now.toISOString(),
      validFor: "5 minutes (single use)",
    },
  });
});

// Free endpoint - validate session
app.get("/api/session/:sessionId", (c) => {
  const sessionId = c.req.param("sessionId");
  const session = sessions.get(sessionId);

  if (!session) {
    return c.json({ valid: false, error: "Session not found" }, 404);
  }

  const now = new Date();
  const isExpired = now > session.expiresAt;
  const isUsed = session.type === "onetime" && session.used;

  if (isExpired || isUsed) {
    return c.json({ 
      valid: false, 
      error: isExpired ? "Session expired" : "One-time access already used",
      session: {
        id: session.id,
        type: session.type,
        createdAt: session.createdAt.toISOString(),
        expiresAt: session.expiresAt.toISOString(),
        used: session.used,
      }
    });
  }

  // Mark one-time sessions as used
  if (session.type === "onetime") {
    session.used = true;
    sessions.set(sessionId, session);
  }

  return c.json({
    valid: true,
    session: {
      id: session.id,
      type: session.type,
      createdAt: session.createdAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      remainingTime: session.expiresAt.getTime() - now.getTime(),
    },
  });
});

// Free endpoint - list active sessions (for demo purposes)
app.get("/api/sessions", (c) => {
  const activeSessions = Array.from(sessions.values())
    .filter(session => {
      const isExpired = new Date() > session.expiresAt;
      const isUsed = session.type === "onetime" && session.used;
      return !isExpired && !isUsed;
    })
    .map(session => ({
      id: session.id,
      type: session.type,
      createdAt: session.createdAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
    }));

  return c.json({ sessions: activeSessions });
});

// Mock product data for recommendations
const mockProducts = [
  {
    id: "prod-001",
    name: "Premium Wireless Headphones",
    category: "Audio",
    price: "$299.99",
    rating: 4.8,
    description: "High-quality noise-canceling headphones with 30-hour battery life",
    image: "https://picsum.photos/seed/headphones/400/400",
  },
  {
    id: "prod-002",
    name: "Smart Fitness Watch",
    category: "Wearables",
    price: "$199.99",
    rating: 4.6,
    description: "Track your health and fitness with advanced sensors",
    image: "https://picsum.photos/seed/watch/400/400",
  },
  {
    id: "prod-003",
    name: "Portable Bluetooth Speaker",
    category: "Audio",
    price: "$89.99",
    rating: 4.7,
    description: "Waterproof speaker with 360° sound and 12-hour playtime",
    image: "https://picsum.photos/seed/speaker/400/400",
  },
  {
    id: "prod-004",
    name: "4K Action Camera",
    category: "Cameras",
    price: "$349.99",
    rating: 4.9,
    description: "Capture stunning 4K video with image stabilization",
    image: "https://picsum.photos/seed/camera/400/400",
  },
  {
    id: "prod-005",
    name: "Mechanical Gaming Keyboard",
    category: "Gaming",
    price: "$149.99",
    rating: 4.5,
    description: "RGB backlit mechanical keyboard with customizable keys",
    image: "https://picsum.photos/seed/keyboard/400/400",
  },
  {
    id: "prod-006",
    name: "Wireless Charging Pad",
    category: "Accessories",
    price: "$39.99",
    rating: 4.4,
    description: "Fast wireless charging for all Qi-enabled devices",
    image: "https://picsum.photos/seed/charger/400/400",
  },
  {
    id: "prod-007",
    name: "Ultra-Wide Gaming Monitor",
    category: "Electronics",
    price: "$599.99",
    rating: 4.9,
    description: "34-inch curved display with 144Hz refresh rate and HDR",
    image: "https://picsum.photos/seed/monitor/400/400",
  },
  {
    id: "prod-008",
    name: "Ergonomic Office Chair",
    category: "Furniture",
    price: "$449.99",
    rating: 4.7,
    description: "Premium mesh chair with lumbar support and adjustable armrests",
    image: "https://picsum.photos/seed/chair/400/400",
  },
  {
    id: "prod-009",
    name: "Wireless Gaming Mouse",
    category: "Gaming",
    price: "$79.99",
    rating: 4.6,
    description: "High-precision sensor with customizable RGB lighting",
    image: "https://picsum.photos/seed/mouse/400/400",
  },
  {
    id: "prod-010",
    name: "USB-C Hub Adapter",
    category: "Accessories",
    price: "$49.99",
    rating: 4.5,
    description: "7-in-1 hub with HDMI, USB 3.0, SD card reader, and power delivery",
    image: "https://picsum.photos/seed/hub/400/400",
  },
  {
    id: "prod-011",
    name: "Noise-Canceling Earbuds",
    category: "Audio",
    price: "$179.99",
    rating: 4.8,
    description: "True wireless earbuds with active noise cancellation and 24h battery",
    image: "https://picsum.photos/seed/earbuds/400/400",
  },
  {
    id: "prod-012",
    name: "Laptop Stand",
    category: "Accessories",
    price: "$34.99",
    rating: 4.4,
    description: "Aluminum adjustable stand for better ergonomics and cooling",
    image: "https://picsum.photos/seed/stand/400/400",
  },
  {
    id: "prod-013",
    name: "Webcam 1080p HD",
    category: "Electronics",
    price: "$69.99",
    rating: 4.3,
    description: "Full HD webcam with auto-focus and built-in microphone",
    image: "https://picsum.photos/seed/webcam/400/400",
  },
  {
    id: "prod-014",
    name: "Smart LED Desk Lamp",
    category: "Lighting",
    price: "$59.99",
    rating: 4.6,
    description: "Adjustable color temperature with USB charging port",
    image: "https://picsum.photos/seed/lamp/400/400",
  },
  {
    id: "prod-015",
    name: "Mechanical Numpad",
    category: "Gaming",
    price: "$44.99",
    rating: 4.2,
    description: "Separate mechanical numpad with hot-swappable switches",
    image: "https://picsum.photos/seed/numpad/400/400",
  },
  {
    id: "prod-016",
    name: "Portable SSD 1TB",
    category: "Storage",
    price: "$129.99",
    rating: 4.9,
    description: "Ultra-fast external SSD with USB-C and up to 1050MB/s speed",
    image: "https://picsum.photos/seed/ssd/400/400",
  },
  {
    id: "prod-017",
    name: "Smartphone Gimbal",
    category: "Cameras",
    price: "$119.99",
    rating: 4.7,
    description: "3-axis stabilizer for smooth video recording on your phone",
    image: "https://picsum.photos/seed/gimbal/400/400",
  },
  {
    id: "prod-018",
    name: "Smart Home Hub",
    category: "Smart Home",
    price: "$89.99",
    rating: 4.5,
    description: "Control all your smart devices from one central hub",
    image: "https://picsum.photos/seed/smarthub/400/400",
  },
  {
    id: "prod-019",
    name: "Wireless Presenter",
    category: "Accessories",
    price: "$29.99",
    rating: 4.3,
    description: "Remote control with laser pointer for presentations",
    image: "https://picsum.photos/seed/presenter/400/400",
  },
  {
    id: "prod-020",
    name: "Graphics Tablet",
    category: "Creative",
    price: "$249.99",
    rating: 4.8,
    description: "Professional drawing tablet with 8192 pressure levels",
    image: "https://picsum.photos/seed/tablet/400/400",
  },
];

// Helper function to get random products
function getRandomProducts(count: number) {
  const shuffled = [...mockProducts].sort(() => 0.5 - Math.random());
  return shuffled.slice(0, count);
}

// Paid endpoint - Product recommendations with 24-hour session ($1.00)
app.post("/api/products-recommend/session", (c) => {
  const sessionId = uuidv4();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000); // 24 hours

  const session: Session = {
    id: sessionId,
    createdAt: now,
    expiresAt,
    type: "24hour",
  };

  sessions.set(sessionId, session);

  // Return personalized product recommendations
  const recommendations = getRandomProducts(6);

  return c.json({
    success: true,
    sessionId,
    message: "Product recommendations unlocked for 24 hours!",
    session: {
      id: sessionId,
      type: "24hour",
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      validFor: "24 hours",
    },
    products: recommendations,
    meta: {
      totalProducts: recommendations.length,
      accessType: "24-hour unlimited access",
      nextRefresh: "You can request new recommendations anytime within 24 hours",
    },
  });
});

// Paid endpoint - Product recommendations with one-time access ($0.10)
app.post("/api/products-recommend/onetime", (c) => {
  const sessionId = uuidv4();
  const now = new Date();

  const session: Session = {
    id: sessionId,
    createdAt: now,
    expiresAt: new Date(now.getTime() + 5 * 60 * 1000), // 5 minutes to use
    type: "onetime",
    used: false,
  };

  sessions.set(sessionId, session);

  // Return a smaller set of product recommendations for one-time access
  const recommendations = getRandomProducts(3);

  return c.json({
    success: true,
    sessionId,
    message: "Product recommendations unlocked (one-time access)!",
    access: {
      id: sessionId,
      type: "onetime",
      createdAt: now.toISOString(),
      validFor: "5 minutes (single use)",
    },
    products: recommendations,
    meta: {
      totalProducts: recommendations.length,
      accessType: "one-time access",
      note: "This is a one-time recommendation. Purchase 24-hour access for unlimited recommendations.",
    },
  });
});

console.log(`
🚀 x402 Payment Template Server
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
💰 Accepting payments to: ${payTo}
🔗 Network: ${network}
🌐 Port: ${port}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📋 Payment Options:
   - 24-Hour Session: $1.00
   - One-Time Access: $0.10
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🛠️  This is a template! Customize it for your app.
📚 Learn more: https://x402.org 
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`);

serve({
  fetch: app.fetch,
  port,
}); 