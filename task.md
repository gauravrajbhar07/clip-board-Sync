# ClipSync — Implementation Tasks

## Backend
- [x] Add `deleteRoom`, `clearRoom`, `deleteMessage` to `ClipboardService.java`
- [x] Add health check, delete, clear endpoints to `ClipboardController.java`

## Frontend — Service Layer
- [x] Add error observable, reconnection logic, health check to `clipboard.service.ts`
- [x] Add delete/clear API calls to service

## Frontend — Component Logic
- [x] Add toast notification system to `clipboard.ts`
- [x] Add copy room ID, clear room, delete message, auto-copy toggle
- [x] Add connection error banner logic

## Frontend — Template & Styles
- [x] Overhaul `clipboard.html` with all new UI features
- [x] Add toast, animation, toggle, responsive styles to `clipboard.css`
- [x] Add success/error/warning tokens to `styles.css`

## Verification
- [x] Confirm `ng build` succeeds (clean, no warnings except ESM for stomp/sockjs)
- [x] Confirm `mvn compile` succeeds
- [ ] Visual test in browser (browser subagent unavailable — manual testing needed)
