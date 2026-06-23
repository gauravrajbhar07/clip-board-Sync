# Running ClipSync Locally

Follow these steps to run the ClipSync real-time clipboard sharing platform on your local machine.

---

## Prerequisites
Ensure you have the following installed:
- **Homebrew** (for Redis installation)
- **Java 17+** (for Spring Boot backend)
- **Maven** (for compiling/running the backend)
- **Node.js** (v18+ recommended) & **npm** (for the Angular frontend)

---

## Step-by-Step Startup Guide

### 1. Start the Redis Server
ClipSync uses Redis to store room configurations and active clipboard messages with expiration times.

If you don't have Redis running, start it using Homebrew:
```bash
# Start Redis as a background service
brew services start redis
```

*To verify Redis is running:*
```bash
redis-cli ping
# Expected response: PONG
```

---

### 2. Start the Backend (Spring Boot)
The backend manages active rooms, REST APIs, and broadcasts live clipboard updates via WebSocket (STOMP).

1. Open a terminal and navigate to the backend folder:
   ```bash
   cd "clipboard-backend"
   ```
2. Start the application:
   ```bash
   mvn spring-boot:run
   ```

*The backend runs at **`http://localhost:8080`**.*

---

### 3. Start the Frontend (Angular 22)
The frontend uses Tailwind CSS v4 for a premium glassmorphic UI and connects to the backend via WebSocket.

1. Open a new terminal tab/window and navigate to the frontend folder:
   ```bash
   cd "clipboard-frontend"
   ```
2. Start the Angular development server:
   ```bash
   npm start
   ```

*The frontend runs at **`http://localhost:4200`**.*

---

## Access the App
Open your web browser and go to:
👉 **[http://localhost:4200](http://localhost:4200)**

### How to Test Real-Time Syncing:
1. Open the URL in **Browser Tab 1**.
2. Click **Generate** to create a room ID, then click **Join Room**.
3. Click the copy icon next to the Room ID to copy it to your clipboard.
4. Open a **second browser tab** (or a different device/incognito window) at the same URL.
5. Paste the Room ID and click **Join Room**.
6. Type a message in either tab and press **Enter** — it will sync instantly across both tabs!

---

## How to Stop Later
* **Stop Frontend / Backend:** Press `Ctrl + C` in the respective terminal windows.
* **Stop Redis Service:**
  ```bash
  brew services stop redis
  ```
