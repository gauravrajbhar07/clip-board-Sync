# ClipSync Deployment Guide

To deploy ClipSync so that anyone in the world can access it, we need to host three components:
1. **Redis Database** (to store rooms/messages)
2. **Spring Boot Backend** (to handle REST APIs and live WebSocket connections)
3. **Angular Frontend** (to serve the user interface)

Here is the easiest, most cost-effective way to deploy this entire stack using **Render** (or **Railway**) and **Vercel** (or **Netlify**).

---

## Architecture Overview

```mermaid
graph TD
    User([User's Browser]) -->|HTTPS| Frontend[Vercel / Netlify <br> Angular Static App]
    User -->|WSS / HTTPS| Backend[Render / Railway <br> Spring Boot App]
    Backend -->|TCP| Redis[Render / Railway <br> Redis Instance]
```

---

## Step 1: Deploy Redis & Spring Boot Backend

We recommend using **Render** or **Railway** because they offer simple hosting for web services and databases, with free tiers or low costs.

### 1.1 Put your Code on GitHub
Make sure the backend is pushed to a GitHub repository (e.g., `github.com/your-username/clipsync`).

### 1.2 Deploy Redis on Render/Railway
Create a new Redis instance:
- **Render**: Click **New +** -> **Redis**. Choose a name and deploy.
- **Railway**: Click **New Project** -> **Database** -> **Add Redis**.

Copy the **Redis Connection URL** (e.g., `rediss://red-xxxxxxxxxx:6379`).

### 1.3 Deploy Spring Boot Backend
Create a new Web Service pointing to your GitHub repository:
- **Build Command**: `./mvnw clean package -DskipTests` (or `mvn clean package -DskipTests`)
- **Start Command**: `java -jar target/clipboard-backend-1.0.0.jar`
- **Environment Variables**: Define these in your Render/Railway service dashboard so Spring Boot can connect to Redis securely instead of hardcoding:
  
| Key | Example Value | Description |
|-----|---------------|-------------|
| `SPRING_DATA_REDIS_HOST` | `red-xxxxxxxxxx` | From your Redis connection URL |
| `SPRING_DATA_REDIS_PORT` | `6379` | Port (usually 6379) |
| `SPRING_DATA_REDIS_PASSWORD` | `your_redis_password` | From your Redis connection URL |
| `SPRING_DATA_REDIS_SSL_ENABLED` | `true` | Required if your Redis provider uses secure connections |

---

## Step 2: Deploy Angular Frontend

The Angular frontend consists of static HTML, CSS, and JS files. The best platforms for this are **Vercel** or **Netlify**.

### 2.1 Update the Backend API URL
Before deploying the frontend, update it to point to your new live backend URL instead of `localhost:8080`.

In [clipboard.service.ts](file:///Users/rajkumardhupai/Desktop/CLIPBOARD%20PROJECT/clipboard-frontend/src/app/services/clipboard.service.ts):
```typescript
// Replace localhost with your live Render backend URL:
private apiUrl = 'https://clipsync-backend.onrender.com/api';
private wsUrl = 'https://clipsync-backend.onrender.com/ws';
```

### 2.2 Build the Frontend
Test building the frontend locally first:
```bash
npm run build
```
This generates the optimized build files inside the `dist/clipboard-frontend/browser` folder.

### 2.3 Deploy to Vercel/Netlify
1. Connect your GitHub repository to Vercel/Netlify.
2. Configure the build settings:
   - **Framework Preset**: Angular
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist/clipboard-frontend/browser`
3. Click **Deploy**.

---

## Step 3: Enable CORS on Backend (Important)
Since your frontend (e.g., `clipsync.vercel.app`) will be on a different domain than your backend (e.g., `clipsync-backend.onrender.com`), you must configure the backend to accept requests from your frontend domain.

Update your backend `WebMvcConfigurer` and `WebSocketMessageBrokerConfigurer` to allow origins from your frontend URL:
```java
// In your backend WebMvcConfigurer / WebSocket configuration:
registry.addMapping("/**")
        .allowedOrigins("https://your-frontend-domain.vercel.app")
        .allowedMethods("GET", "POST", "PUT", "DELETE", "OPTIONS");
```
