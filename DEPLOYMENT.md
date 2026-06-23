# ClipSync Production Deployment Guide

This document describes how to deploy the entire ClipSync stack (Redis, Spring Boot backend, and Angular frontend) to the cloud using **Render** so that anyone in the world can access it.

---

## 1. Prerequisites & Git Setup
Ensure your local code is committed and pushed to GitHub:
```bash
git add .
git commit -m "Update code for production deployment"
git push origin main
```

---

## 2. Deploy Redis Database (Render Key-Value)
1. Sign in to your **[Render.com](https://render.com)** dashboard.
2. Click **New +** (top right) -> **Key Value** (Managed Redis-compatible storage).
3. Set the following details:
   - **Name**: `clipsync-redis`
   - **Instance Type**: **Free**
4. Click **Create Key Value**.
5. Once created, copy the **Internal Connection String** (it looks like: `redis://red-d8t2pdf7f7vs73bnholg:6379`). You will use this hostname inside the private network.
   - Host: `red-d8t2pdf7f7vs73bnholg`
   - Port: `6379`

---

## 3. Deploy Spring Boot Backend (Render Web Service)
Render does not natively support Java, so we run the backend inside a **Docker** container. A `Dockerfile` is already created in `clipboard-backend/Dockerfile`.

1. In the Render dashboard, click **New +** -> **Web Service**.
2. Connect your GitHub repository (`clip-board-Sync`).
3. Configure the following settings:
   - **Name**: `clipsync-backend`
   - **Runtime**: **Docker**
   - **Root Directory**: `clipboard-backend`
   - **Dockerfile Path**: Leave blank (defaults to `./Dockerfile`)
   - **Instance Type**: **Free**
4. Scroll down, click **Advanced**, and click **Add Environment Variable**:
   
   | Key | Value | Description |
   |-----|-------|-------------|
   | `SPRING_REDIS_HOST` | `red-d8t2pdf7f7vs73bnholg` | Your Redis internal hostname |
   | `SPRING_REDIS_PORT` | `6379` | Redis port |

5. Click **Create Web Service**.
6. Once deployed, copy your backend URL (e.g., `https://clipsync-backend-05w3.onrender.com`).

---

## 4. Deploy Angular Frontend (Render Static Site)
The frontend connects dynamically to the live Render backend URL if running in production, or `localhost:8080` if running locally.

1. In the Render dashboard, click **New +** -> **Static Site**.
2. Connect your GitHub repository.
3. Configure the following settings:
   - **Name**: `clipsync` (or any name you like)
   - **Root Directory**: `clipboard-frontend`
   - **Build Command**: `npm run build`
   - **Publish Directory**: `dist/clipboard-frontend/browser`
4. Scroll down, click **Advanced**, and click **Add Environment Variable** (This is required because the default Node version on Render is slightly too old for Angular 22):
   
   | Key | Value | Description |
   |-----|-------|-------------|
   | `NODE_VERSION` | `25.9.0` (or `22.22.3`) | Force Render to use a newer Node runtime |

5. Click **Create Static Site**.

---

## 5. Verification
Once the static site build is completed:
1. Open the frontend URL provided by Render (e.g., `https://clipsync.onrender.com`).
2. Generate a room, open a second tab/incognito window, join the same room, and copy-paste text.
3. It will sync in real-time across both screens!
