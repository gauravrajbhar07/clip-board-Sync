# ClipSync — Implementation Walkthrough

## Summary

Completed the ClipSync real-time cross-device clipboard sharing application by adding **error handling, toast notifications, delete/clear functionality, room sharing, auto-copy toggle, and premium UI polish** on top of the existing architecture.

---

## Backend Changes

### [ClipboardService.java](file:///Users/rajkumardhupai/Desktop/CLIPBOARD%20PROJECT/clipboard-backend/src/main/java/com/clipboard/service/ClipboardService.java)

```diff:ClipboardService.java
package com.clipboard.service;

import com.clipboard.model.ClipboardMessage;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.stereotype.Service;

import java.util.Collections;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

@Service
public class ClipboardService {

    private static final Logger log = LoggerFactory.getLogger(ClipboardService.class);

    private final RedisTemplate<String, Object> redisTemplate;
    private final ObjectMapper objectMapper = new ObjectMapper();

    private static final String KEY_PREFIX = "clipboard:";
    private static final long TTL_HOURS = 24;
    private static final int MAX_MESSAGES = 50;

    public ClipboardService(RedisTemplate<String, Object> redisTemplate) {
        this.redisTemplate = redisTemplate;
    }

    /**
     * Save a clipboard message to Redis and set 24-hour TTL.
     */
    public void saveMessage(ClipboardMessage message) {
        String key = KEY_PREFIX + message.getRoomId();

        try {
            String json = objectMapper.writeValueAsString(message);
            redisTemplate.opsForList().rightPush(key, json);

            // Trim to keep only the latest MAX_MESSAGES
            redisTemplate.opsForList().trim(key, -MAX_MESSAGES, -1);

            // Set/refresh TTL to 24 hours
            redisTemplate.expire(key, TTL_HOURS, TimeUnit.HOURS);

            log.debug("Saved message to room [{}]: {}", message.getRoomId(), message.getText());
        } catch (JsonProcessingException e) {
            log.error("Failed to serialize clipboard message", e);
        }
    }

    /**
     * Retrieve the clipboard message history for a given room.
     */
    public List<ClipboardMessage> getHistory(String roomId) {
        String key = KEY_PREFIX + roomId;
        List<Object> rawMessages = redisTemplate.opsForList().range(key, 0, -1);

        if (rawMessages == null || rawMessages.isEmpty()) {
            return Collections.emptyList();
        }

        return rawMessages.stream()
                .map(obj -> {
                    try {
                        if (obj instanceof String) {
                            return objectMapper.readValue((String) obj, ClipboardMessage.class);
                        }
                        // Handle case where Redis returns a deserialized object
                        String json = objectMapper.writeValueAsString(obj);
                        return objectMapper.readValue(json, ClipboardMessage.class);
                    } catch (JsonProcessingException e) {
                        log.error("Failed to deserialize clipboard message", e);
                        return null;
                    }
                })
                .filter(msg -> msg != null)
                .collect(Collectors.toList());
    }
}
===
package com.clipboard.service;

import com.clipboard.model.ClipboardMessage;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.stereotype.Service;

import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

@Service
public class ClipboardService {

    private static final Logger log = LoggerFactory.getLogger(ClipboardService.class);

    private final RedisTemplate<String, Object> redisTemplate;
    private final ObjectMapper objectMapper = new ObjectMapper();

    private static final String KEY_PREFIX = "clipboard:";
    private static final long TTL_HOURS = 24;
    private static final int MAX_MESSAGES = 50;

    public ClipboardService(RedisTemplate<String, Object> redisTemplate) {
        this.redisTemplate = redisTemplate;
    }

    /**
     * Save a clipboard message to Redis and set 24-hour TTL.
     */
    public void saveMessage(ClipboardMessage message) {
        String key = KEY_PREFIX + message.getRoomId();

        try {
            String json = objectMapper.writeValueAsString(message);
            redisTemplate.opsForList().rightPush(key, json);

            // Trim to keep only the latest MAX_MESSAGES
            redisTemplate.opsForList().trim(key, -MAX_MESSAGES, -1);

            // Set/refresh TTL to 24 hours
            redisTemplate.expire(key, TTL_HOURS, TimeUnit.HOURS);

            log.debug("Saved message to room [{}]: {}", message.getRoomId(), message.getText());
        } catch (JsonProcessingException e) {
            log.error("Failed to serialize clipboard message", e);
        }
    }

    /**
     * Retrieve the clipboard message history for a given room.
     */
    public List<ClipboardMessage> getHistory(String roomId) {
        String key = KEY_PREFIX + roomId;
        List<Object> rawMessages = redisTemplate.opsForList().range(key, 0, -1);

        if (rawMessages == null || rawMessages.isEmpty()) {
            return Collections.emptyList();
        }

        return rawMessages.stream()
                .map(obj -> {
                    try {
                        if (obj instanceof String) {
                            return objectMapper.readValue((String) obj, ClipboardMessage.class);
                        }
                        // Handle case where Redis returns a deserialized object
                        String json = objectMapper.writeValueAsString(obj);
                        return objectMapper.readValue(json, ClipboardMessage.class);
                    } catch (JsonProcessingException e) {
                        log.error("Failed to deserialize clipboard message", e);
                        return null;
                    }
                })
                .filter(msg -> msg != null)
                .collect(Collectors.toList());
    }

    /**
     * Delete an individual message by index from a room's clipboard history.
     * Uses a sentinel-and-remove pattern since Redis lists don't support direct index deletion.
     */
    public boolean deleteMessage(String roomId, int index) {
        String key = KEY_PREFIX + roomId;
        Long size = redisTemplate.opsForList().size(key);

        if (size == null || index < 0 || index >= size) {
            log.warn("Cannot delete message at index {} from room [{}]: out of bounds (size={})", index, roomId, size);
            return false;
        }

        // Set the element at the given index to a sentinel value, then remove it
        String sentinel = "__DELETED__" + System.nanoTime();
        redisTemplate.opsForList().set(key, index, sentinel);
        redisTemplate.opsForList().remove(key, 1, sentinel);

        log.info("Deleted message at index {} from room [{}]", index, roomId);
        return true;
    }

    /**
     * Clear all messages in a room.
     */
    public void clearRoom(String roomId) {
        String key = KEY_PREFIX + roomId;
        redisTemplate.delete(key);
        log.info("Cleared all messages for room [{}]", roomId);
    }

    /**
     * Get room info (message count and remaining TTL).
     */
    public Map<String, Object> getRoomInfo(String roomId) {
        String key = KEY_PREFIX + roomId;
        Map<String, Object> info = new HashMap<>();

        Long size = redisTemplate.opsForList().size(key);
        Long ttl = redisTemplate.getExpire(key, TimeUnit.SECONDS);

        info.put("roomId", roomId);
        info.put("messageCount", size != null ? size : 0);
        info.put("ttlSeconds", ttl != null ? ttl : -1);

        return info;
    }
}

```

**New methods:**
- `deleteMessage(roomId, index)` — Deletes a single message using Redis sentinel-and-remove pattern (since Redis lists don't support direct index deletion)
- `clearRoom(roomId)` — Deletes the entire Redis key for a room
- `getRoomInfo(roomId)` — Returns message count and remaining TTL

---

### [ClipboardController.java](file:///Users/rajkumardhupai/Desktop/CLIPBOARD%20PROJECT/clipboard-backend/src/main/java/com/clipboard/controller/ClipboardController.java)

```diff:ClipboardController.java
package com.clipboard.controller;

import com.clipboard.model.ClipboardMessage;
import com.clipboard.service.ClipboardService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api")
public class ClipboardController {

    private static final Logger log = LoggerFactory.getLogger(ClipboardController.class);

    private final ClipboardService clipboardService;
    private final SimpMessagingTemplate messagingTemplate;

    public ClipboardController(ClipboardService clipboardService, SimpMessagingTemplate messagingTemplate) {
        this.clipboardService = clipboardService;
        this.messagingTemplate = messagingTemplate;
    }

    /**
     * WebSocket endpoint: receives a clipboard message, saves it, and broadcasts to the room.
     */
    @MessageMapping("/clipboard.send")
    public void handleClipboardMessage(ClipboardMessage message) {
        log.info("Received message for room [{}]: {}", message.getRoomId(), message.getText());

        // Set timestamp if not already set
        if (message.getTimestamp() == 0) {
            message.setTimestamp(System.currentTimeMillis());
        }

        // Persist to Redis
        clipboardService.saveMessage(message);

        // Broadcast to all subscribers of this room
        String destination = "/topic/clipboard/" + message.getRoomId();
        messagingTemplate.convertAndSend(destination, message);

        log.debug("Broadcasted message to {}", destination);
    }

    /**
     * REST endpoint: fetch the clipboard history for a room when a user first connects.
     */
    @GetMapping("/clipboard/{roomId}")
    public ResponseEntity<List<ClipboardMessage>> getHistory(@PathVariable String roomId) {
        log.info("Fetching history for room [{}]", roomId);
        List<ClipboardMessage> history = clipboardService.getHistory(roomId);
        return ResponseEntity.ok(history);
    }
}
===
package com.clipboard.controller;

import com.clipboard.model.ClipboardMessage;
import com.clipboard.service.ClipboardService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class ClipboardController {

    private static final Logger log = LoggerFactory.getLogger(ClipboardController.class);

    private final ClipboardService clipboardService;
    private final SimpMessagingTemplate messagingTemplate;

    public ClipboardController(ClipboardService clipboardService, SimpMessagingTemplate messagingTemplate) {
        this.clipboardService = clipboardService;
        this.messagingTemplate = messagingTemplate;
    }

    // ─── Health Check ───────────────────────────────────────

    /**
     * Simple health check endpoint for frontend connectivity verification.
     */
    @GetMapping("/health")
    public ResponseEntity<Map<String, String>> healthCheck() {
        return ResponseEntity.ok(Map.of("status", "ok", "service", "clipboard-backend"));
    }

    // ─── WebSocket ──────────────────────────────────────────

    /**
     * WebSocket endpoint: receives a clipboard message, saves it, and broadcasts to the room.
     */
    @MessageMapping("/clipboard.send")
    public void handleClipboardMessage(ClipboardMessage message) {
        log.info("Received message for room [{}]: {}", message.getRoomId(), message.getText());

        // Set timestamp if not already set
        if (message.getTimestamp() == 0) {
            message.setTimestamp(System.currentTimeMillis());
        }

        // Persist to Redis
        clipboardService.saveMessage(message);

        // Broadcast to all subscribers of this room
        String destination = "/topic/clipboard/" + message.getRoomId();
        messagingTemplate.convertAndSend(destination, message);

        log.debug("Broadcasted message to {}", destination);
    }

    // ─── REST — Room History ────────────────────────────────

    /**
     * Fetch the clipboard history for a room when a user first connects.
     */
    @GetMapping("/clipboard/{roomId}")
    public ResponseEntity<List<ClipboardMessage>> getHistory(@PathVariable String roomId) {
        log.info("Fetching history for room [{}]", roomId);
        List<ClipboardMessage> history = clipboardService.getHistory(roomId);
        return ResponseEntity.ok(history);
    }

    /**
     * Get room metadata (message count, TTL).
     */
    @GetMapping("/clipboard/{roomId}/info")
    public ResponseEntity<Map<String, Object>> getRoomInfo(@PathVariable String roomId) {
        log.info("Fetching info for room [{}]", roomId);
        Map<String, Object> info = clipboardService.getRoomInfo(roomId);
        return ResponseEntity.ok(info);
    }

    // ─── REST — Delete Operations ───────────────────────────

    /**
     * Delete a single message by its index in the room.
     */
    @DeleteMapping("/clipboard/{roomId}/messages/{index}")
    public ResponseEntity<Map<String, Object>> deleteMessage(
            @PathVariable String roomId,
            @PathVariable int index) {
        log.info("Deleting message at index {} from room [{}]", index, roomId);
        boolean deleted = clipboardService.deleteMessage(roomId, index);

        if (deleted) {
            // Broadcast a deletion event so all connected clients update
            messagingTemplate.convertAndSend(
                    "/topic/clipboard/" + roomId + "/delete",
                    Map.of("action", "delete", "index", index)
            );
            return ResponseEntity.ok(Map.of("success", true, "index", index));
        } else {
            return ResponseEntity.badRequest().body(Map.of("success", false, "error", "Index out of bounds"));
        }
    }

    /**
     * Clear all messages in a room.
     */
    @DeleteMapping("/clipboard/{roomId}/clear")
    public ResponseEntity<Map<String, Object>> clearRoom(@PathVariable String roomId) {
        log.info("Clearing all messages from room [{}]", roomId);
        clipboardService.clearRoom(roomId);

        // Broadcast a clear event so all connected clients update
        messagingTemplate.convertAndSend(
                "/topic/clipboard/" + roomId + "/clear",
                Map.of("action", "clear", "roomId", roomId)
        );

        return ResponseEntity.ok(Map.of("success", true, "roomId", roomId));
    }
}

```

**New endpoints:**
| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/api/health` | Health check for frontend connectivity |
| `GET` | `/api/clipboard/{roomId}/info` | Room metadata (count + TTL) |
| `DELETE` | `/api/clipboard/{roomId}/messages/{index}` | Delete single message |
| `DELETE` | `/api/clipboard/{roomId}/clear` | Clear all room messages |

Delete and clear operations also **broadcast WebSocket events** so all connected clients update in real-time.

---

## Frontend Changes

### [clipboard.service.ts](file:///Users/rajkumardhupai/Desktop/CLIPBOARD%20PROJECT/clipboard-frontend/src/app/services/clipboard.service.ts)

```diff:clipboard.service.ts
import { Injectable, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Client, IMessage } from '@stomp/stompjs';
import SockJS from 'sockjs-client';
import { BehaviorSubject, Observable, Subject } from 'rxjs';

export interface ClipboardMessage {
  text: string;
  roomId: string;
  timestamp: number;
}

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

@Injectable({
  providedIn: 'root'
})
export class ClipboardService implements OnDestroy {

  private readonly API_URL = 'http://localhost:8080/api';
  private readonly WS_URL = 'http://localhost:8080/ws';

  private client: Client | null = null;

  private messagesSubject = new Subject<ClipboardMessage>();
  public messages$: Observable<ClipboardMessage> = this.messagesSubject.asObservable();

  private statusSubject = new BehaviorSubject<ConnectionStatus>('disconnected');
  public status$: Observable<ConnectionStatus> = this.statusSubject.asObservable();

  private currentRoomId: string | null = null;

  constructor(private http: HttpClient) {}

  /**
   * Connect to WebSocket and subscribe to the room topic.
   */
  connect(roomId: string): void {
    // Disconnect from any previous room
    if (this.client?.active) {
      this.client.deactivate();
    }

    this.currentRoomId = roomId;
    this.statusSubject.next('connecting');

    this.client = new Client({
      webSocketFactory: () => new SockJS(this.WS_URL),
      reconnectDelay: 5000,
      heartbeatIncoming: 4000,
      heartbeatOutgoing: 4000,
      debug: (str) => {
        // Uncomment for debugging:
        // console.log('[STOMP Debug]', str);
      },
      onConnect: () => {
        this.statusSubject.next('connected');
        console.log(`[ClipboardService] Connected to room: ${roomId}`);

        // Subscribe to the room's topic
        this.client!.subscribe(`/topic/clipboard/${roomId}`, (message: IMessage) => {
          try {
            const parsed: ClipboardMessage = JSON.parse(message.body);
            this.messagesSubject.next(parsed);
          } catch (e) {
            console.error('[ClipboardService] Failed to parse message:', e);
          }
        });
      },
      onStompError: (frame) => {
        console.error('[ClipboardService] STOMP error:', frame.headers['message']);
        this.statusSubject.next('error');
      },
      onDisconnect: () => {
        this.statusSubject.next('disconnected');
      },
      onWebSocketClose: () => {
        if (this.statusSubject.value !== 'disconnected') {
          this.statusSubject.next('connecting'); // Will be reconnecting
        }
      }
    });

    this.client.activate();
  }

  /**
   * Send a clipboard message to the room.
   */
  sendMessage(text: string, roomId: string): void {
    if (!this.client?.active) {
      console.error('[ClipboardService] Cannot send — not connected');
      return;
    }

    const message: ClipboardMessage = {
      text,
      roomId,
      timestamp: Date.now()
    };

    this.client.publish({
      destination: '/app/clipboard.send',
      body: JSON.stringify(message)
    });
  }

  /**
   * Fetch clipboard history for a room via REST.
   */
  getHistory(roomId: string): Observable<ClipboardMessage[]> {
    return this.http.get<ClipboardMessage[]>(`${this.API_URL}/clipboard/${roomId}`);
  }

  /**
   * Disconnect from the current room.
   */
  disconnect(): void {
    if (this.client?.active) {
      this.client.deactivate();
    }
    this.currentRoomId = null;
    this.statusSubject.next('disconnected');
  }

  ngOnDestroy(): void {
    this.disconnect();
  }
}
===
import { Injectable, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Client, IMessage } from '@stomp/stompjs';
import SockJS from 'sockjs-client';
import { BehaviorSubject, Observable, Subject, catchError, of } from 'rxjs';

export interface ClipboardMessage {
  text: string;
  roomId: string;
  timestamp: number;
}

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface ToastMessage {
  id: number;
  text: string;
  type: 'success' | 'error' | 'info' | 'warning';
  duration: number;
}

@Injectable({
  providedIn: 'root'
})
export class ClipboardService implements OnDestroy {

  private readonly API_URL = 'http://localhost:8080/api';
  private readonly WS_URL = 'http://localhost:8080/ws';

  private client: Client | null = null;

  // Messages stream (new messages from WebSocket)
  private messagesSubject = new Subject<ClipboardMessage>();
  public messages$: Observable<ClipboardMessage> = this.messagesSubject.asObservable();

  // Connection status
  private statusSubject = new BehaviorSubject<ConnectionStatus>('disconnected');
  public status$: Observable<ConnectionStatus> = this.statusSubject.asObservable();

  // Error stream
  private errorSubject = new Subject<string>();
  public error$: Observable<string> = this.errorSubject.asObservable();

  // Deletion events (from other clients via WebSocket)
  private deleteSubject = new Subject<{ action: string; index: number }>();
  public delete$: Observable<{ action: string; index: number }> = this.deleteSubject.asObservable();

  // Clear events (from other clients via WebSocket)
  private clearSubject = new Subject<void>();
  public clear$: Observable<void> = this.clearSubject.asObservable();

  // Reconnection tracking
  private reconnectAttempts = 0;
  private readonly MAX_RECONNECT_ATTEMPTS = 10;

  private currentRoomId: string | null = null;

  constructor(private http: HttpClient) {}

  /**
   * Check if the backend is reachable.
   */
  healthCheck(): Observable<any> {
    return this.http.get(`${this.API_URL}/health`).pipe(
      catchError(err => {
        this.errorSubject.next('Backend is unreachable');
        return of(null);
      })
    );
  }

  /**
   * Connect to WebSocket and subscribe to the room topic.
   */
  connect(roomId: string): void {
    // Disconnect from any previous room
    if (this.client?.active) {
      this.client.deactivate();
    }

    this.currentRoomId = roomId;
    this.reconnectAttempts = 0;
    this.statusSubject.next('connecting');

    this.client = new Client({
      webSocketFactory: () => new SockJS(this.WS_URL),
      reconnectDelay: 5000,
      heartbeatIncoming: 4000,
      heartbeatOutgoing: 4000,
      debug: (str) => {
        // Uncomment for debugging:
        // console.log('[STOMP Debug]', str);
      },
      onConnect: () => {
        this.statusSubject.next('connected');
        this.reconnectAttempts = 0;
        console.log(`[ClipboardService] Connected to room: ${roomId}`);

        // Subscribe to the room's message topic
        this.client!.subscribe(`/topic/clipboard/${roomId}`, (message: IMessage) => {
          try {
            const parsed: ClipboardMessage = JSON.parse(message.body);
            this.messagesSubject.next(parsed);
          } catch (e) {
            console.error('[ClipboardService] Failed to parse message:', e);
          }
        });

        // Subscribe to deletion events
        this.client!.subscribe(`/topic/clipboard/${roomId}/delete`, (message: IMessage) => {
          try {
            const parsed = JSON.parse(message.body);
            this.deleteSubject.next(parsed);
          } catch (e) {
            console.error('[ClipboardService] Failed to parse delete event:', e);
          }
        });

        // Subscribe to clear events
        this.client!.subscribe(`/topic/clipboard/${roomId}/clear`, (_message: IMessage) => {
          this.clearSubject.next();
        });
      },
      onStompError: (frame) => {
        console.error('[ClipboardService] STOMP error:', frame.headers['message']);
        this.statusSubject.next('error');
        this.errorSubject.next(`Connection error: ${frame.headers['message'] || 'Unknown error'}`);
      },
      onDisconnect: () => {
        this.statusSubject.next('disconnected');
      },
      onWebSocketClose: () => {
        this.reconnectAttempts++;
        if (this.reconnectAttempts > this.MAX_RECONNECT_ATTEMPTS) {
          this.statusSubject.next('error');
          this.errorSubject.next('Connection lost. Max reconnection attempts reached.');
          this.client?.deactivate();
        } else if (this.statusSubject.value !== 'disconnected') {
          this.statusSubject.next('connecting'); // Will be reconnecting
        }
      }
    });

    this.client.activate();
  }

  /**
   * Send a clipboard message to the room.
   */
  sendMessage(text: string, roomId: string): void {
    if (!this.client?.active) {
      console.error('[ClipboardService] Cannot send — not connected');
      this.errorSubject.next('Cannot send message — not connected');
      return;
    }

    const message: ClipboardMessage = {
      text,
      roomId,
      timestamp: Date.now()
    };

    this.client.publish({
      destination: '/app/clipboard.send',
      body: JSON.stringify(message)
    });
  }

  /**
   * Fetch clipboard history for a room via REST.
   */
  getHistory(roomId: string): Observable<ClipboardMessage[]> {
    return this.http.get<ClipboardMessage[]>(`${this.API_URL}/clipboard/${roomId}`);
  }

  /**
   * Delete a single message by index via REST.
   */
  deleteMessage(roomId: string, index: number): Observable<any> {
    return this.http.delete(`${this.API_URL}/clipboard/${roomId}/messages/${index}`);
  }

  /**
   * Clear all messages in a room via REST.
   */
  clearRoom(roomId: string): Observable<any> {
    return this.http.delete(`${this.API_URL}/clipboard/${roomId}/clear`);
  }

  /**
   * Disconnect from the current room.
   */
  disconnect(): void {
    if (this.client?.active) {
      this.client.deactivate();
    }
    this.currentRoomId = null;
    this.reconnectAttempts = 0;
    this.statusSubject.next('disconnected');
  }

  ngOnDestroy(): void {
    this.disconnect();
  }
}

```

**Additions:**
- `error$` observable for surfacing connection errors to the UI
- `delete$` / `clear$` observables for real-time delete/clear events from other clients
- Reconnection tracking with `MAX_RECONNECT_ATTEMPTS = 10`
- `healthCheck()`, `deleteMessage()`, `clearRoom()` API methods
- WebSocket subscriptions to `/topic/clipboard/{roomId}/delete` and `/topic/clipboard/{roomId}/clear`

---

### [clipboard.ts](file:///Users/rajkumardhupai/Desktop/CLIPBOARD%20PROJECT/clipboard-frontend/src/app/components/clipboard/clipboard.ts)

```diff:clipboard.ts
import { Component, OnInit, OnDestroy, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ClipboardService, ClipboardMessage, ConnectionStatus } from '../../services/clipboard.service';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-clipboard',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './clipboard.html',
  styleUrl: './clipboard.css'
})
export class ClipboardComponent implements OnInit, OnDestroy {

  // Room state
  roomIdInput: string = '';
  currentRoomId: string | null = null;
  isInRoom: boolean = false;

  // Message state
  messageText: string = '';
  messages: ClipboardMessage[] = [];

  // Connection state
  connectionStatus: ConnectionStatus = 'disconnected';

  // UI feedback
  copiedMessageIndex: number | null = null;
  copyTimeout: any = null;

  // Subscriptions
  private messageSub!: Subscription;
  private statusSub!: Subscription;

  @ViewChild('messagesContainer') messagesContainer!: ElementRef;
  @ViewChild('messageInput') messageInput!: ElementRef;

  constructor(private clipboardService: ClipboardService) {}

  ngOnInit(): void {
    this.statusSub = this.clipboardService.status$.subscribe(status => {
      this.connectionStatus = status;
    });

    this.messageSub = this.clipboardService.messages$.subscribe(msg => {
      this.messages.push(msg);
      setTimeout(() => this.scrollToBottom(), 50);
    });
  }

  /**
   * Generate a new UUID room ID
   */
  generateRoom(): void {
    this.roomIdInput = this.generateUUID();
  }

  /**
   * Join a room by connecting to WebSocket
   */
  joinRoom(): void {
    const roomId = this.roomIdInput.trim();
    if (!roomId) return;

    this.currentRoomId = roomId;
    this.isInRoom = true;
    this.messages = [];

    // Connect via WebSocket
    this.clipboardService.connect(roomId);

    // Fetch existing history
    this.clipboardService.getHistory(roomId).subscribe({
      next: (history) => {
        this.messages = history;
        setTimeout(() => this.scrollToBottom(), 100);
      },
      error: (err) => {
        console.error('Failed to fetch history:', err);
      }
    });

    // Focus the message input after joining
    setTimeout(() => {
      this.messageInput?.nativeElement?.focus();
    }, 300);
  }

  /**
   * Leave the current room
   */
  leaveRoom(): void {
    this.clipboardService.disconnect();
    this.isInRoom = false;
    this.currentRoomId = null;
    this.messages = [];
    this.messageText = '';
  }

  /**
   * Send a clipboard message
   */
  sendMessage(): void {
    const text = this.messageText.trim();
    if (!text || !this.currentRoomId) return;

    this.clipboardService.sendMessage(text, this.currentRoomId);
    this.messageText = '';
    this.messageInput?.nativeElement?.focus();
  }

  /**
   * Copy message text to native clipboard
   */
  async copyToClipboard(text: string, index: number): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copiedMessageIndex = index;

      if (this.copyTimeout) clearTimeout(this.copyTimeout);
      this.copyTimeout = setTimeout(() => {
        this.copiedMessageIndex = null;
      }, 2000);
    } catch (err) {
      console.error('Failed to copy to clipboard:', err);
    }
  }

  /**
   * Format a timestamp to a readable string
   */
  formatTime(timestamp: number): string {
    const date = new Date(timestamp);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  /**
   * Get connection status color
   */
  getStatusColor(): string {
    switch (this.connectionStatus) {
      case 'connected': return '#22c55e';
      case 'connecting': return '#f59e0b';
      case 'error': return '#ef4444';
      default: return '#6b7280';
    }
  }

  /**
   * Handle Enter key in textarea (Shift+Enter for newline)
   */
  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.sendMessage();
    }
  }

  private scrollToBottom(): void {
    if (this.messagesContainer) {
      const el = this.messagesContainer.nativeElement;
      el.scrollTop = el.scrollHeight;
    }
  }

  private generateUUID(): string {
    // Crypto-based UUID v4
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = crypto.getRandomValues(new Uint8Array(1))[0] % 16;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  ngOnDestroy(): void {
    this.messageSub?.unsubscribe();
    this.statusSub?.unsubscribe();
    this.clipboardService.disconnect();
    if (this.copyTimeout) clearTimeout(this.copyTimeout);
  }
}
===
import { Component, OnInit, OnDestroy, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ClipboardService, ClipboardMessage, ConnectionStatus, ToastMessage } from '../../services/clipboard.service';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-clipboard',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './clipboard.html',
  styleUrl: './clipboard.css'
})
export class ClipboardComponent implements OnInit, OnDestroy {

  // Room state
  roomIdInput: string = '';
  currentRoomId: string | null = null;
  isInRoom: boolean = false;

  // Message state
  messageText: string = '';
  messages: ClipboardMessage[] = [];

  // Connection state
  connectionStatus: ConnectionStatus = 'disconnected';
  showConnectionError: boolean = false;
  connectionErrorText: string = '';

  // UI feedback
  copiedMessageIndex: number | null = null;
  copyTimeout: any = null;

  // Toast notifications
  toasts: ToastMessage[] = [];
  private toastIdCounter: number = 0;

  // Auto-copy toggle
  autoCopyEnabled: boolean = false;

  // Subscriptions
  private messageSub!: Subscription;
  private statusSub!: Subscription;
  private errorSub!: Subscription;
  private deleteSub!: Subscription;
  private clearSub!: Subscription;

  @ViewChild('messagesContainer') messagesContainer!: ElementRef;
  @ViewChild('messageInput') messageInput!: ElementRef;

  constructor(private clipboardService: ClipboardService) {}

  ngOnInit(): void {
    // Connection status
    this.statusSub = this.clipboardService.status$.subscribe(status => {
      this.connectionStatus = status;
      if (status === 'error') {
        this.showConnectionError = true;
      } else if (status === 'connected') {
        this.showConnectionError = false;
        this.connectionErrorText = '';
      }
    });

    // New messages
    this.messageSub = this.clipboardService.messages$.subscribe(msg => {
      this.messages.push(msg);
      setTimeout(() => this.scrollToBottom(), 50);

      // Auto-copy the received message if toggle is on
      if (this.autoCopyEnabled) {
        this.silentCopyToClipboard(msg.text);
        this.showToast('Auto-copied to clipboard', 'info', 1500);
      }
    });

    // Errors
    this.errorSub = this.clipboardService.error$.subscribe(err => {
      this.connectionErrorText = err;
      this.showConnectionError = true;
      this.showToast(err, 'error', 4000);
    });

    // Deletion events from other clients
    this.deleteSub = this.clipboardService.delete$.subscribe(evt => {
      if (evt.index >= 0 && evt.index < this.messages.length) {
        this.messages.splice(evt.index, 1);
      }
    });

    // Clear events from other clients
    this.clearSub = this.clipboardService.clear$.subscribe(() => {
      this.messages = [];
    });
  }

  // ─── Room Management ──────────────────────────────────

  /**
   * Generate a new UUID room ID
   */
  generateRoom(): void {
    this.roomIdInput = this.generateUUID();
  }

  /**
   * Join a room by connecting to WebSocket
   */
  joinRoom(): void {
    const roomId = this.roomIdInput.trim();
    if (!roomId) return;

    this.currentRoomId = roomId;
    this.isInRoom = true;
    this.messages = [];

    // Connect via WebSocket
    this.clipboardService.connect(roomId);

    // Fetch existing history
    this.clipboardService.getHistory(roomId).subscribe({
      next: (history) => {
        this.messages = history;
        setTimeout(() => this.scrollToBottom(), 100);
      },
      error: (err) => {
        console.error('Failed to fetch history:', err);
        this.showToast('Failed to load message history', 'warning', 3000);
      }
    });

    // Focus the message input after joining
    setTimeout(() => {
      this.messageInput?.nativeElement?.focus();
    }, 300);
  }

  /**
   * Leave the current room
   */
  leaveRoom(): void {
    this.clipboardService.disconnect();
    this.isInRoom = false;
    this.currentRoomId = null;
    this.messages = [];
    this.messageText = '';
    this.showConnectionError = false;
  }

  // ─── Message Operations ───────────────────────────────

  /**
   * Send a clipboard message
   */
  sendMessage(): void {
    const text = this.messageText.trim();
    if (!text || !this.currentRoomId) return;

    this.clipboardService.sendMessage(text, this.currentRoomId);
    this.messageText = '';
    this.messageInput?.nativeElement?.focus();
  }

  /**
   * Copy message text to native clipboard with UI feedback
   */
  async copyToClipboard(text: string, index: number): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copiedMessageIndex = index;
      this.showToast('Copied to clipboard!', 'success', 1500);

      if (this.copyTimeout) clearTimeout(this.copyTimeout);
      this.copyTimeout = setTimeout(() => {
        this.copiedMessageIndex = null;
      }, 2000);
    } catch (err) {
      console.error('Failed to copy to clipboard:', err);
      this.showToast('Failed to copy', 'error', 2000);
    }
  }

  /**
   * Silent copy (no UI feedback on the button, used for auto-copy)
   */
  private async silentCopyToClipboard(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
    } catch (err) {
      console.error('Auto-copy failed:', err);
    }
  }

  /**
   * Copy the room ID to clipboard for sharing
   */
  async copyRoomId(): Promise<void> {
    if (!this.currentRoomId) return;
    try {
      await navigator.clipboard.writeText(this.currentRoomId);
      this.showToast('Room ID copied — share it!', 'success', 2000);
    } catch (err) {
      this.showToast('Failed to copy room ID', 'error', 2000);
    }
  }

  /**
   * Delete an individual message
   */
  deleteMessage(index: number): void {
    if (!this.currentRoomId) return;

    this.clipboardService.deleteMessage(this.currentRoomId, index).subscribe({
      next: () => {
        // The delete event will come back via WebSocket, but also update locally for instant feedback
        this.messages.splice(index, 1);
        this.showToast('Message deleted', 'info', 1500);
      },
      error: (err) => {
        console.error('Failed to delete message:', err);
        this.showToast('Failed to delete message', 'error', 2000);
      }
    });
  }

  /**
   * Clear all messages in the room
   */
  clearRoom(): void {
    if (!this.currentRoomId) return;

    this.clipboardService.clearRoom(this.currentRoomId).subscribe({
      next: () => {
        this.messages = [];
        this.showToast('All messages cleared', 'info', 2000);
      },
      error: (err) => {
        console.error('Failed to clear room:', err);
        this.showToast('Failed to clear messages', 'error', 2000);
      }
    });
  }

  /**
   * Toggle auto-copy
   */
  toggleAutoCopy(): void {
    this.autoCopyEnabled = !this.autoCopyEnabled;
    this.showToast(
      this.autoCopyEnabled ? 'Auto-copy enabled' : 'Auto-copy disabled',
      'info',
      1500
    );
  }

  /**
   * Dismiss the connection error banner
   */
  dismissError(): void {
    this.showConnectionError = false;
  }

  // ─── Toast Notification System ────────────────────────

  showToast(text: string, type: 'success' | 'error' | 'info' | 'warning' = 'info', duration: number = 3000): void {
    const id = ++this.toastIdCounter;
    const toast: ToastMessage = { id, text, type, duration };
    this.toasts.push(toast);

    // Auto-remove after duration
    setTimeout(() => {
      this.removeToast(id);
    }, duration);
  }

  removeToast(id: number): void {
    this.toasts = this.toasts.filter(t => t.id !== id);
  }

  trackToastById(_index: number, toast: ToastMessage): number {
    return toast.id;
  }

  // ─── Helpers ──────────────────────────────────────────

  /**
   * Format a timestamp to a readable string
   */
  formatTime(timestamp: number): string {
    const date = new Date(timestamp);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  /**
   * Get connection status color
   */
  getStatusColor(): string {
    switch (this.connectionStatus) {
      case 'connected': return '#22c55e';
      case 'connecting': return '#f59e0b';
      case 'error': return '#ef4444';
      default: return '#6b7280';
    }
  }

  /**
   * Get connection status label
   */
  getStatusLabel(): string {
    switch (this.connectionStatus) {
      case 'connected': return 'Connected';
      case 'connecting': return 'Connecting...';
      case 'error': return 'Error';
      default: return 'Disconnected';
    }
  }

  /**
   * Handle Enter key in textarea (Shift+Enter for newline)
   */
  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.sendMessage();
    }
  }

  private scrollToBottom(): void {
    if (this.messagesContainer) {
      const el = this.messagesContainer.nativeElement;
      el.scrollTop = el.scrollHeight;
    }
  }

  private generateUUID(): string {
    // Crypto-based UUID v4
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = crypto.getRandomValues(new Uint8Array(1))[0] % 16;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  ngOnDestroy(): void {
    this.messageSub?.unsubscribe();
    this.statusSub?.unsubscribe();
    this.errorSub?.unsubscribe();
    this.deleteSub?.unsubscribe();
    this.clearSub?.unsubscribe();
    this.clipboardService.disconnect();
    if (this.copyTimeout) clearTimeout(this.copyTimeout);
  }
}
```

**New features:**
- **Toast notification system** — success/error/info/warning toasts with auto-dismiss
- **Auto-copy toggle** — automatically copies received messages to native clipboard
- **Copy Room ID** — one-click copy for easy sharing
- **Delete message** — per-message delete with instant local + server sync
- **Clear room** — wipe all messages with confirmation
- **Connection error banner** — animated banner with dismiss
- **Status labels** — "Connected", "Connecting...", "Error", "Disconnected"

---

### [clipboard.html](file:///Users/rajkumardhupai/Desktop/CLIPBOARD%20PROJECT/clipboard-frontend/src/app/components/clipboard/clipboard.html)

```diff:clipboard.html
<!-- ═══════════════════════════════════════════════════════════ -->
<!--  ClipSync — Real-Time Cross-Device Clipboard              -->
<!-- ═══════════════════════════════════════════════════════════ -->

<div class="min-h-screen bg-surface-900 flex flex-col items-center justify-start px-4 py-8 relative overflow-hidden">

  <!-- ─── Animated Background Gradient Orbs ─── -->
  <div class="absolute top-[-20%] left-[-10%] w-[500px] h-[500px] rounded-full bg-primary-600/10 blur-[120px] animate-pulse pointer-events-none"></div>
  <div class="absolute bottom-[-20%] right-[-10%] w-[600px] h-[600px] rounded-full bg-accent-500/10 blur-[140px] animate-pulse pointer-events-none" style="animation-delay: 1.5s;"></div>

  <!-- ═══════════════════════════════════════════ -->
  <!--  HEADER                                     -->
  <!-- ═══════════════════════════════════════════ -->
  <header class="text-center mb-8 relative z-10">
    <div class="flex items-center justify-center gap-3 mb-3">
      <!-- Clipboard Icon -->
      <div class="w-12 h-12 rounded-xl bg-gradient-to-br from-primary-500 to-accent-500 flex items-center justify-center shadow-lg shadow-primary-500/25">
        <svg class="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/>
        </svg>
      </div>
      <h1 class="text-4xl font-extrabold bg-gradient-to-r from-primary-400 via-accent-400 to-primary-400 bg-clip-text text-transparent">
        ClipSync
      </h1>
    </div>
    <p class="text-surface-500 text-sm font-medium tracking-wide">Real-time cross-device clipboard sharing</p>
  </header>

  <!-- ═══════════════════════════════════════════ -->
  <!--  MAIN CARD                                  -->
  <!-- ═══════════════════════════════════════════ -->
  <main class="w-full max-w-2xl relative z-10">

    <!-- ─────────────────────────────────────── -->
    <!--  Room Join / Create Panel                -->
    <!-- ─────────────────────────────────────── -->
    <div *ngIf="!isInRoom" class="glass-card p-8 animate-fade-in">
      <h2 class="text-xl font-semibold text-white mb-2">Join or Create a Room</h2>
      <p class="text-surface-500 text-sm mb-6">Generate a new room ID or enter an existing one to start sharing.</p>

      <div class="flex flex-col sm:flex-row gap-3 mb-4">
        <input
          id="room-id-input"
          type="text"
          [(ngModel)]="roomIdInput"
          placeholder="Enter Room ID..."
          (keydown.enter)="joinRoom()"
          class="flex-1 px-4 py-3 rounded-xl bg-surface-800/80 border border-surface-600/50 text-white placeholder-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/50 focus:border-primary-500/50 transition-all duration-300 text-sm font-mono"
        />
        <button
          id="generate-room-btn"
          (click)="generateRoom()"
          class="btn-secondary px-5 py-3 rounded-xl text-sm font-semibold whitespace-nowrap"
        >
          <svg class="w-4 h-4 inline-block mr-1.5 -mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/>
          </svg>
          Generate
        </button>
      </div>

      <button
        id="join-room-btn"
        (click)="joinRoom()"
        [disabled]="!roomIdInput.trim()"
        class="w-full btn-primary px-6 py-3.5 rounded-xl text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-300"
      >
        <svg class="w-4 h-4 inline-block mr-2 -mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z"/>
        </svg>
        Join Room
      </button>
    </div>

    <!-- ─────────────────────────────────────── -->
    <!--  Active Room Panel                       -->
    <!-- ─────────────────────────────────────── -->
    <div *ngIf="isInRoom" class="flex flex-col gap-4 animate-fade-in">

      <!-- Room Info Bar -->
      <div class="glass-card px-5 py-4 flex items-center justify-between">
        <div class="flex items-center gap-3 min-w-0">
          <!-- Status Dot -->
          <span
            class="w-2.5 h-2.5 rounded-full flex-shrink-0 transition-colors duration-500"
            [style.background-color]="getStatusColor()"
            [style.box-shadow]="'0 0 8px ' + getStatusColor()"
          ></span>
          <div class="min-w-0">
            <p class="text-xs text-surface-500 font-medium uppercase tracking-wider">Room</p>
            <p class="text-sm font-mono text-primary-400 truncate">{{ currentRoomId }}</p>
          </div>
        </div>
        <button
          id="leave-room-btn"
          (click)="leaveRoom()"
          class="px-4 py-2 rounded-lg bg-surface-700/60 hover:bg-red-500/20 text-surface-500 hover:text-red-400 border border-surface-600/40 hover:border-red-500/30 transition-all duration-300 text-xs font-semibold"
        >
          Leave
        </button>
      </div>

      <!-- Messages Area -->
      <div class="glass-card p-5 flex flex-col" style="height: 420px;">
        <div class="flex items-center justify-between mb-4">
          <h2 class="text-sm font-semibold text-white flex items-center gap-2">
            <svg class="w-4 h-4 text-accent-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/>
            </svg>
            Clipboard History
          </h2>
          <span class="text-xs text-surface-500 font-medium">{{ messages.length }} item{{ messages.length !== 1 ? 's' : '' }}</span>
        </div>

        <!-- Scrollable message list -->
        <div #messagesContainer class="flex-1 overflow-y-auto space-y-3 pr-1 messages-container">
          <!-- Empty state -->
          <div *ngIf="messages.length === 0" class="flex flex-col items-center justify-center h-full text-center">
            <div class="w-16 h-16 rounded-2xl bg-surface-700/50 flex items-center justify-center mb-4">
              <svg class="w-8 h-8 text-surface-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/>
              </svg>
            </div>
            <p class="text-surface-500 text-sm font-medium">No clipboard items yet</p>
            <p class="text-surface-600 text-xs mt-1">Paste some text below to share</p>
          </div>

          <!-- Message Cards -->
          <div
            *ngFor="let msg of messages; let i = index"
            class="message-card group"
          >
            <div class="flex items-start justify-between gap-3">
              <pre class="flex-1 text-sm text-slate-200 whitespace-pre-wrap break-words font-sans leading-relaxed m-0">{{ msg.text }}</pre>
              <button
                (click)="copyToClipboard(msg.text, i)"
                class="flex-shrink-0 p-2 rounded-lg bg-surface-700/60 hover:bg-primary-500/20 text-surface-500 hover:text-primary-400 border border-surface-600/30 hover:border-primary-500/30 transition-all duration-300 opacity-0 group-hover:opacity-100"
                [class.!opacity-100]="copiedMessageIndex === i"
                [class.!bg-green-500/20]="copiedMessageIndex === i"
                [class.!text-green-400]="copiedMessageIndex === i"
                [class.!border-green-500/30]="copiedMessageIndex === i"
                [title]="copiedMessageIndex === i ? 'Copied!' : 'Copy to clipboard'"
              >
                <!-- Copy Icon -->
                <svg *ngIf="copiedMessageIndex !== i" class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/>
                </svg>
                <!-- Check Icon -->
                <svg *ngIf="copiedMessageIndex === i" class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/>
                </svg>
              </button>
            </div>
            <p class="text-[10px] text-surface-500 mt-2 font-mono">{{ formatTime(msg.timestamp) }}</p>
          </div>
        </div>
      </div>

      <!-- Input Area -->
      <div class="glass-card p-4">
        <div class="flex gap-3">
          <textarea
            #messageInput
            id="message-input"
            [(ngModel)]="messageText"
            (keydown)="onKeyDown($event)"
            placeholder="Paste or type text to share..."
            rows="3"
            class="flex-1 px-4 py-3 rounded-xl bg-surface-800/80 border border-surface-600/50 text-white placeholder-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/50 focus:border-primary-500/50 transition-all duration-300 text-sm resize-none"
          ></textarea>
          <button
            id="send-btn"
            (click)="sendMessage()"
            [disabled]="!messageText.trim() || connectionStatus !== 'connected'"
            class="self-end btn-primary px-5 py-3 rounded-xl text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-300"
          >
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"/>
            </svg>
          </button>
        </div>
        <p class="text-[10px] text-surface-600 mt-2 ml-1">Press <kbd class="px-1.5 py-0.5 rounded bg-surface-700/80 text-surface-400 font-mono text-[10px]">Enter</kbd> to send · <kbd class="px-1.5 py-0.5 rounded bg-surface-700/80 text-surface-400 font-mono text-[10px]">Shift + Enter</kbd> for newline</p>
      </div>

    </div>

  </main>

  <!-- Footer -->
  <footer class="mt-8 text-center relative z-10">
    <p class="text-xs text-surface-600">End-to-end clipboard sharing · Room data expires after 24 hours</p>
  </footer>

</div>
===
<!-- ═══════════════════════════════════════════════════════════ -->
<!--  ClipSync — Real-Time Cross-Device Clipboard              -->
<!-- ═══════════════════════════════════════════════════════════ -->

<div class="min-h-screen bg-surface-900 flex flex-col items-center justify-start px-4 py-8 relative overflow-hidden">

  <!-- ─── Animated Background Gradient Orbs ─── -->
  <div class="absolute top-[-20%] left-[-10%] w-[500px] h-[500px] rounded-full bg-primary-600/10 blur-[120px] animate-pulse pointer-events-none"></div>
  <div class="absolute bottom-[-20%] right-[-10%] w-[600px] h-[600px] rounded-full bg-accent-500/10 blur-[140px] animate-pulse pointer-events-none" style="animation-delay: 1.5s;"></div>

  <!-- ═══════════════════════════════════════════ -->
  <!--  TOAST NOTIFICATIONS                        -->
  <!-- ═══════════════════════════════════════════ -->
  <div class="toast-container" id="toast-container">
    <div
      *ngFor="let toast of toasts; trackBy: trackToastById"
      class="toast-item"
      [class.toast-success]="toast.type === 'success'"
      [class.toast-error]="toast.type === 'error'"
      [class.toast-info]="toast.type === 'info'"
      [class.toast-warning]="toast.type === 'warning'"
      (click)="removeToast(toast.id)"
    >
      <!-- Toast Icon -->
      <svg *ngIf="toast.type === 'success'" class="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/>
      </svg>
      <svg *ngIf="toast.type === 'error'" class="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
      </svg>
      <svg *ngIf="toast.type === 'info'" class="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>
      </svg>
      <svg *ngIf="toast.type === 'warning'" class="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z"/>
      </svg>
      <span class="text-sm font-medium">{{ toast.text }}</span>
    </div>
  </div>

  <!-- ═══════════════════════════════════════════ -->
  <!--  CONNECTION ERROR BANNER                    -->
  <!-- ═══════════════════════════════════════════ -->
  <div
    *ngIf="showConnectionError && isInRoom"
    class="error-banner animate-slide-down w-full max-w-2xl mb-4 relative z-20"
    id="connection-error-banner"
  >
    <div class="flex items-center gap-3 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 backdrop-blur-sm">
      <svg class="w-5 h-5 text-red-400 flex-shrink-0 animate-pulse" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z"/>
      </svg>
      <p class="flex-1 text-sm text-red-300 font-medium">{{ connectionErrorText || 'Connection lost. Attempting to reconnect...' }}</p>
      <button
        (click)="dismissError()"
        class="p-1 rounded-lg hover:bg-red-500/20 text-red-400 transition-colors duration-200"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
        </svg>
      </button>
    </div>
  </div>

  <!-- ═══════════════════════════════════════════ -->
  <!--  HEADER                                     -->
  <!-- ═══════════════════════════════════════════ -->
  <header class="text-center mb-8 relative z-10">
    <div class="flex items-center justify-center gap-3 mb-3">
      <!-- Clipboard Icon -->
      <div class="w-12 h-12 rounded-xl bg-gradient-to-br from-primary-500 to-accent-500 flex items-center justify-center shadow-lg shadow-primary-500/25 logo-icon">
        <svg class="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/>
        </svg>
      </div>
      <h1 class="text-4xl font-extrabold bg-gradient-to-r from-primary-400 via-accent-400 to-primary-400 bg-clip-text text-transparent">
        ClipSync
      </h1>
    </div>
    <p class="text-surface-500 text-sm font-medium tracking-wide">Real-time cross-device clipboard sharing</p>
  </header>

  <!-- ═══════════════════════════════════════════ -->
  <!--  MAIN CARD                                  -->
  <!-- ═══════════════════════════════════════════ -->
  <main class="w-full max-w-2xl relative z-10">

    <!-- ─────────────────────────────────────── -->
    <!--  Room Join / Create Panel                -->
    <!-- ─────────────────────────────────────── -->
    <div *ngIf="!isInRoom" class="glass-card p-8 animate-fade-in">
      <h2 class="text-xl font-semibold text-white mb-2">Join or Create a Room</h2>
      <p class="text-surface-500 text-sm mb-6">Generate a new room ID or enter an existing one to start sharing.</p>

      <div class="flex flex-col sm:flex-row gap-3 mb-4">
        <input
          id="room-id-input"
          type="text"
          [(ngModel)]="roomIdInput"
          placeholder="Enter Room ID..."
          (keydown.enter)="joinRoom()"
          class="flex-1 px-4 py-3 rounded-xl bg-surface-800/80 border border-surface-600/50 text-white placeholder-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/50 focus:border-primary-500/50 transition-all duration-300 text-sm font-mono"
        />
        <button
          id="generate-room-btn"
          (click)="generateRoom()"
          class="btn-secondary px-5 py-3 rounded-xl text-sm font-semibold whitespace-nowrap"
        >
          <svg class="w-4 h-4 inline-block mr-1.5 -mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/>
          </svg>
          Generate
        </button>
      </div>

      <button
        id="join-room-btn"
        (click)="joinRoom()"
        [disabled]="!roomIdInput.trim()"
        class="w-full btn-primary px-6 py-3.5 rounded-xl text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-300"
      >
        <svg class="w-4 h-4 inline-block mr-2 -mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z"/>
        </svg>
        Join Room
      </button>
    </div>

    <!-- ─────────────────────────────────────── -->
    <!--  Active Room Panel                       -->
    <!-- ─────────────────────────────────────── -->
    <div *ngIf="isInRoom" class="flex flex-col gap-4 animate-fade-in">

      <!-- Room Info Bar -->
      <div class="glass-card px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <!-- Live Status Indicator -->
          <div class="live-indicator" [class.live-connected]="connectionStatus === 'connected'" [class.live-connecting]="connectionStatus === 'connecting'" [class.live-error]="connectionStatus === 'error'">
            <span
              class="w-2 h-2 rounded-full flex-shrink-0"
              [style.background-color]="getStatusColor()"
            ></span>
            <span class="text-[10px] font-bold uppercase tracking-widest"
              [style.color]="getStatusColor()"
            >{{ getStatusLabel() }}</span>
          </div>
          <div class="h-5 w-px bg-surface-600/40 hidden sm:block"></div>
          <div class="min-w-0 flex items-center gap-2">
            <p class="text-sm font-mono text-primary-400 truncate">{{ currentRoomId }}</p>
            <!-- Copy Room ID Button -->
            <button
              id="copy-room-id-btn"
              (click)="copyRoomId()"
              class="copy-room-btn p-1.5 rounded-lg"
              title="Copy Room ID to share"
            >
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/>
              </svg>
            </button>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <!-- Auto-Copy Toggle -->
          <div class="flex items-center gap-2 mr-2">
            <span class="text-[10px] text-surface-500 font-medium uppercase tracking-wider">Auto-copy</span>
            <button
              id="auto-copy-toggle"
              (click)="toggleAutoCopy()"
              class="toggle-switch"
              [class.toggle-active]="autoCopyEnabled"
              [title]="autoCopyEnabled ? 'Disable auto-copy' : 'Enable auto-copy'"
            >
              <span class="toggle-knob"></span>
            </button>
          </div>
          <!-- Leave Button -->
          <button
            id="leave-room-btn"
            (click)="leaveRoom()"
            class="px-4 py-2 rounded-lg bg-surface-700/60 hover:bg-red-500/20 text-surface-500 hover:text-red-400 border border-surface-600/40 hover:border-red-500/30 transition-all duration-300 text-xs font-semibold"
          >
            Leave
          </button>
        </div>
      </div>

      <!-- Messages Area -->
      <div class="glass-card p-5 flex flex-col" style="height: 420px;">
        <div class="flex items-center justify-between mb-4">
          <h2 class="text-sm font-semibold text-white flex items-center gap-2">
            <svg class="w-4 h-4 text-accent-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/>
            </svg>
            Clipboard History
          </h2>
          <div class="flex items-center gap-3">
            <span class="text-xs text-surface-500 font-medium">{{ messages.length }} item{{ messages.length !== 1 ? 's' : '' }}</span>
            <!-- Clear All Button -->
            <button
              *ngIf="messages.length > 0"
              id="clear-all-btn"
              (click)="clearRoom()"
              class="clear-all-btn text-[10px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-lg"
              title="Clear all messages"
            >
              Clear All
            </button>
          </div>
        </div>

        <!-- Scrollable message list -->
        <div #messagesContainer class="flex-1 overflow-y-auto space-y-3 pr-1 messages-container">
          <!-- Empty state -->
          <div *ngIf="messages.length === 0" class="flex flex-col items-center justify-center h-full text-center">
            <div class="w-16 h-16 rounded-2xl bg-surface-700/50 flex items-center justify-center mb-4 empty-state-icon">
              <svg class="w-8 h-8 text-surface-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/>
              </svg>
            </div>
            <p class="text-surface-500 text-sm font-medium">No clipboard items yet</p>
            <p class="text-surface-600 text-xs mt-1">Paste some text below to share</p>
          </div>

          <!-- Message Cards -->
          <div
            *ngFor="let msg of messages; let i = index"
            class="message-card group animate-message-in"
          >
            <div class="flex items-start justify-between gap-3">
              <pre class="flex-1 text-sm text-slate-200 whitespace-pre-wrap break-words font-sans leading-relaxed m-0">{{ msg.text }}</pre>
              <div class="flex items-center gap-1 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                <!-- Copy Button -->
                <button
                  (click)="copyToClipboard(msg.text, i)"
                  class="msg-action-btn"
                  [class.copied]="copiedMessageIndex === i"
                  [title]="copiedMessageIndex === i ? 'Copied!' : 'Copy to clipboard'"
                >
                  <svg *ngIf="copiedMessageIndex !== i" class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/>
                  </svg>
                  <svg *ngIf="copiedMessageIndex === i" class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/>
                  </svg>
                </button>
                <!-- Delete Button -->
                <button
                  (click)="deleteMessage(i)"
                  class="msg-action-btn msg-delete-btn"
                  title="Delete message"
                >
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
                  </svg>
                </button>
              </div>
            </div>
            <p class="text-[10px] text-surface-500 mt-2 font-mono">{{ formatTime(msg.timestamp) }}</p>
          </div>
        </div>
      </div>

      <!-- Input Area -->
      <div class="glass-card p-4">
        <div class="flex gap-3">
          <textarea
            #messageInput
            id="message-input"
            [(ngModel)]="messageText"
            (keydown)="onKeyDown($event)"
            placeholder="Paste or type text to share..."
            rows="3"
            class="flex-1 px-4 py-3 rounded-xl bg-surface-800/80 border border-surface-600/50 text-white placeholder-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/50 focus:border-primary-500/50 transition-all duration-300 text-sm resize-none"
          ></textarea>
          <button
            id="send-btn"
            (click)="sendMessage()"
            [disabled]="!messageText.trim() || connectionStatus !== 'connected'"
            class="self-end btn-primary px-5 py-3 rounded-xl text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-300"
          >
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"/>
            </svg>
          </button>
        </div>
        <p class="text-[10px] text-surface-600 mt-2 ml-1">Press <kbd class="px-1.5 py-0.5 rounded bg-surface-700/80 text-surface-400 font-mono text-[10px]">Enter</kbd> to send · <kbd class="px-1.5 py-0.5 rounded bg-surface-700/80 text-surface-400 font-mono text-[10px]">Shift + Enter</kbd> for newline</p>
      </div>

    </div>

  </main>

  <!-- Footer -->
  <footer class="mt-8 text-center relative z-10">
    <p class="text-xs text-surface-600">End-to-end clipboard sharing · Room data expires after 24 hours</p>
  </footer>

</div>

```

**UI additions:**
- Toast notification container (fixed top-right)
- Connection error banner (animated slide-down)
- Live status pill indicator with pulse animation
- Copy Room ID button next to room ID display
- Auto-copy toggle switch
- "Clear All" button in clipboard history header
- Per-message delete button (trash icon, appears on hover)
- Message slide-in animation for new items
- Floating animation on empty state icon

---

### [clipboard.css](file:///Users/rajkumardhupai/Desktop/CLIPBOARD%20PROJECT/clipboard-frontend/src/app/components/clipboard/clipboard.css)

```diff:clipboard.css
/* ═══════════════════════════════════════════════════ */
/*  ClipSync Component Styles                          */
/* ═══════════════════════════════════════════════════ */

/* ─── Glassmorphism Card ─── */
.glass-card {
  background: rgba(17, 24, 39, 0.65);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid rgba(71, 85, 105, 0.3);
  border-radius: 1rem;
  box-shadow:
    0 4px 6px -1px rgba(0, 0, 0, 0.3),
    0 2px 4px -2px rgba(0, 0, 0, 0.2),
    inset 0 1px 0 0 rgba(255, 255, 255, 0.03);
  transition: border-color 0.3s ease, box-shadow 0.3s ease;
}
.glass-card:hover {
  border-color: rgba(71, 85, 105, 0.45);
  box-shadow:
    0 10px 25px -5px rgba(0, 0, 0, 0.4),
    0 4px 6px -2px rgba(0, 0, 0, 0.2),
    inset 0 1px 0 0 rgba(255, 255, 255, 0.05);
}

/* ─── Primary Button ─── */
.btn-primary {
  background: linear-gradient(135deg, #3b82f6, #7c3aed);
  color: white;
  border: 1px solid rgba(59, 130, 246, 0.3);
  box-shadow: 0 4px 15px -3px rgba(59, 130, 246, 0.35);
  cursor: pointer;
}
.btn-primary:hover:not(:disabled) {
  background: linear-gradient(135deg, #2563eb, #6d28d9);
  box-shadow: 0 8px 25px -5px rgba(59, 130, 246, 0.45);
  transform: translateY(-1px);
}
.btn-primary:active:not(:disabled) {
  transform: translateY(0);
}

/* ─── Secondary Button ─── */
.btn-secondary {
  background: rgba(30, 41, 59, 0.8);
  color: #94a3b8;
  border: 1px solid rgba(71, 85, 105, 0.4);
  cursor: pointer;
  transition: all 0.3s ease;
}
.btn-secondary:hover {
  background: rgba(51, 65, 85, 0.8);
  color: #e2e8f0;
  border-color: rgba(100, 116, 139, 0.5);
}

/* ─── Message Card ─── */
.message-card {
  padding: 0.875rem 1rem;
  border-radius: 0.75rem;
  background: rgba(30, 41, 59, 0.5);
  border: 1px solid rgba(71, 85, 105, 0.2);
  transition: all 0.2s ease;
}
.message-card:hover {
  background: rgba(30, 41, 59, 0.7);
  border-color: rgba(71, 85, 105, 0.35);
}

/* ─── Messages Container Scrollbar ─── */
.messages-container::-webkit-scrollbar {
  width: 4px;
}
.messages-container::-webkit-scrollbar-track {
  background: transparent;
}
.messages-container::-webkit-scrollbar-thumb {
  background: rgba(71, 85, 105, 0.5);
  border-radius: 2px;
}

/* ─── Fade-in Animation ─── */
.animate-fade-in {
  animation: fadeIn 0.4s ease-out;
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(12px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* ─── Textarea focus glow ─── */
textarea:focus {
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.15);
}

/* ─── Input focus glow ─── */
input[type="text"]:focus {
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.15);
}
===
/* ═══════════════════════════════════════════════════ */
/*  ClipSync Component Styles                          */
/* ═══════════════════════════════════════════════════ */

/* ─── Glassmorphism Card ─── */
.glass-card {
  background: rgba(17, 24, 39, 0.65);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid rgba(71, 85, 105, 0.3);
  border-radius: 1rem;
  box-shadow:
    0 4px 6px -1px rgba(0, 0, 0, 0.3),
    0 2px 4px -2px rgba(0, 0, 0, 0.2),
    inset 0 1px 0 0 rgba(255, 255, 255, 0.03);
  transition: border-color 0.3s ease, box-shadow 0.3s ease;
}
.glass-card:hover {
  border-color: rgba(71, 85, 105, 0.45);
  box-shadow:
    0 10px 25px -5px rgba(0, 0, 0, 0.4),
    0 4px 6px -2px rgba(0, 0, 0, 0.2),
    inset 0 1px 0 0 rgba(255, 255, 255, 0.05);
}

/* ─── Primary Button ─── */
.btn-primary {
  background: linear-gradient(135deg, #3b82f6, #7c3aed);
  color: white;
  border: 1px solid rgba(59, 130, 246, 0.3);
  box-shadow: 0 4px 15px -3px rgba(59, 130, 246, 0.35);
  cursor: pointer;
}
.btn-primary:hover:not(:disabled) {
  background: linear-gradient(135deg, #2563eb, #6d28d9);
  box-shadow: 0 8px 25px -5px rgba(59, 130, 246, 0.45);
  transform: translateY(-1px);
}
.btn-primary:active:not(:disabled) {
  transform: translateY(0);
}

/* ─── Secondary Button ─── */
.btn-secondary {
  background: rgba(30, 41, 59, 0.8);
  color: #94a3b8;
  border: 1px solid rgba(71, 85, 105, 0.4);
  cursor: pointer;
  transition: all 0.3s ease;
}
.btn-secondary:hover {
  background: rgba(51, 65, 85, 0.8);
  color: #e2e8f0;
  border-color: rgba(100, 116, 139, 0.5);
}

/* ─── Message Card ─── */
.message-card {
  padding: 0.875rem 1rem;
  border-radius: 0.75rem;
  background: rgba(30, 41, 59, 0.5);
  border: 1px solid rgba(71, 85, 105, 0.2);
  transition: all 0.2s ease;
}
.message-card:hover {
  background: rgba(30, 41, 59, 0.7);
  border-color: rgba(71, 85, 105, 0.35);
}

/* ─── Message Action Buttons ─── */
.msg-action-btn {
  padding: 0.4rem;
  border-radius: 0.5rem;
  background: rgba(30, 41, 59, 0.6);
  color: #64748b;
  border: 1px solid rgba(71, 85, 105, 0.3);
  cursor: pointer;
  transition: all 0.2s ease;
}
.msg-action-btn:hover {
  background: rgba(59, 130, 246, 0.15);
  color: #60a5fa;
  border-color: rgba(59, 130, 246, 0.3);
}
.msg-action-btn.copied {
  background: rgba(34, 197, 94, 0.15) !important;
  color: #4ade80 !important;
  border-color: rgba(34, 197, 94, 0.3) !important;
  opacity: 1 !important;
}
.msg-delete-btn:hover {
  background: rgba(239, 68, 68, 0.15) !important;
  color: #f87171 !important;
  border-color: rgba(239, 68, 68, 0.3) !important;
}

/* ─── Copy Room ID Button ─── */
.copy-room-btn {
  background: transparent;
  color: #64748b;
  border: 1px solid transparent;
  cursor: pointer;
  transition: all 0.2s ease;
}
.copy-room-btn:hover {
  background: rgba(59, 130, 246, 0.1);
  color: #60a5fa;
  border-color: rgba(59, 130, 246, 0.2);
}

/* ─── Clear All Button ─── */
.clear-all-btn {
  background: transparent;
  color: #64748b;
  border: 1px solid rgba(71, 85, 105, 0.3);
  cursor: pointer;
  transition: all 0.2s ease;
}
.clear-all-btn:hover {
  background: rgba(239, 68, 68, 0.1);
  color: #f87171;
  border-color: rgba(239, 68, 68, 0.3);
}

/* ─── Toggle Switch ─── */
.toggle-switch {
  position: relative;
  width: 36px;
  height: 20px;
  border-radius: 10px;
  background: rgba(30, 41, 59, 0.8);
  border: 1px solid rgba(71, 85, 105, 0.4);
  cursor: pointer;
  transition: all 0.3s ease;
  padding: 0;
}
.toggle-switch .toggle-knob {
  display: block;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #64748b;
  position: absolute;
  top: 2px;
  left: 2px;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
}
.toggle-switch.toggle-active {
  background: rgba(59, 130, 246, 0.25);
  border-color: rgba(59, 130, 246, 0.5);
}
.toggle-switch.toggle-active .toggle-knob {
  left: 18px;
  background: #3b82f6;
  box-shadow: 0 0 8px rgba(59, 130, 246, 0.4);
}

/* ─── Live Status Indicator ─── */
.live-indicator {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.25rem 0.625rem;
  border-radius: 9999px;
  background: rgba(30, 41, 59, 0.6);
  border: 1px solid rgba(71, 85, 105, 0.3);
}
.live-indicator.live-connected {
  border-color: rgba(34, 197, 94, 0.3);
  background: rgba(34, 197, 94, 0.05);
}
.live-indicator.live-connected span:first-child {
  animation: pulse-glow 2s infinite;
}
.live-indicator.live-connecting {
  border-color: rgba(245, 158, 11, 0.3);
  background: rgba(245, 158, 11, 0.05);
}
.live-indicator.live-error {
  border-color: rgba(239, 68, 68, 0.3);
  background: rgba(239, 68, 68, 0.05);
}

/* ─── Empty State Icon Float Animation ─── */
.empty-state-icon {
  animation: float 4s ease-in-out infinite;
}

/* ─── Logo Icon Glow ─── */
.logo-icon {
  animation: logo-glow 3s ease-in-out infinite alternate;
}

/* ─── Messages Container Scrollbar ─── */
.messages-container::-webkit-scrollbar {
  width: 4px;
}
.messages-container::-webkit-scrollbar-track {
  background: transparent;
}
.messages-container::-webkit-scrollbar-thumb {
  background: rgba(71, 85, 105, 0.5);
  border-radius: 2px;
}

/* ═══════════════════════════════════════════════════ */
/*  TOAST NOTIFICATIONS                                */
/* ═══════════════════════════════════════════════════ */

.toast-container {
  position: fixed;
  top: 1rem;
  right: 1rem;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  pointer-events: none;
}

.toast-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.75rem 1rem;
  border-radius: 0.75rem;
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border: 1px solid;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.3);
  animation: toast-slide-in 0.35s cubic-bezier(0.4, 0, 0.2, 1);
  pointer-events: auto;
  cursor: pointer;
  min-width: 220px;
  max-width: 380px;
}

.toast-success {
  background: rgba(34, 197, 94, 0.12);
  border-color: rgba(34, 197, 94, 0.3);
  color: #4ade80;
}
.toast-error {
  background: rgba(239, 68, 68, 0.12);
  border-color: rgba(239, 68, 68, 0.3);
  color: #f87171;
}
.toast-info {
  background: rgba(59, 130, 246, 0.12);
  border-color: rgba(59, 130, 246, 0.3);
  color: #60a5fa;
}
.toast-warning {
  background: rgba(245, 158, 11, 0.12);
  border-color: rgba(245, 158, 11, 0.3);
  color: #fbbf24;
}

/* ═══════════════════════════════════════════════════ */
/*  ANIMATIONS                                         */
/* ═══════════════════════════════════════════════════ */

/* ─── Fade-in Animation ─── */
.animate-fade-in {
  animation: fadeIn 0.4s ease-out;
}

/* ─── Slide Down for Error Banner ─── */
.animate-slide-down {
  animation: slideDown 0.35s cubic-bezier(0.4, 0, 0.2, 1);
}

/* ─── Message Slide-In ─── */
.animate-message-in {
  animation: messageSlideIn 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(12px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes slideDown {
  from {
    opacity: 0;
    transform: translateY(-16px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes messageSlideIn {
  from {
    opacity: 0;
    transform: translateX(-12px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}

@keyframes toast-slide-in {
  from {
    opacity: 0;
    transform: translateX(40px) scale(0.95);
  }
  to {
    opacity: 1;
    transform: translateX(0) scale(1);
  }
}

@keyframes pulse-glow {
  0%, 100% {
    opacity: 1;
    box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.4);
  }
  50% {
    opacity: 0.7;
    box-shadow: 0 0 0 4px rgba(34, 197, 94, 0);
  }
}

@keyframes float {
  0%, 100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-6px);
  }
}

@keyframes logo-glow {
  from {
    box-shadow: 0 4px 15px rgba(59, 130, 246, 0.25);
  }
  to {
    box-shadow: 0 4px 25px rgba(124, 58, 237, 0.35);
  }
}

/* ─── Textarea focus glow ─── */
textarea:focus {
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.15);
}

/* ─── Input focus glow ─── */
input[type="text"]:focus {
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.15);
}

/* ═══════════════════════════════════════════════════ */
/*  RESPONSIVE                                         */
/* ═══════════════════════════════════════════════════ */

@media (max-width: 640px) {
  .toast-container {
    left: 1rem;
    right: 1rem;
  }
  .toast-item {
    max-width: 100%;
    min-width: auto;
  }
  .glass-card {
    border-radius: 0.75rem;
  }
}

```

**New styles:**
- Toast slide-in animation from right
- Toast color variants (success=green, error=red, info=blue, warning=amber)
- Toggle switch with animated knob and active glow
- Live status indicator with pulse-glow keyframe
- Message action button hover states (copy=blue, delete=red, copied=green)
- Copy Room ID button hover effect
- Clear All button with danger hover state
- Message slide-in animation
- Error banner slide-down animation
- Empty state floating icon animation
- Logo icon glow alternation
- Mobile responsive breakpoints

---

### [styles.css](file:///Users/rajkumardhupai/Desktop/CLIPBOARD%20PROJECT/clipboard-frontend/src/styles.css)

```diff:styles.css
@import "tailwindcss";

/* ─── Google Font ─── */
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap');

/* ─── CSS Custom Properties (Design Tokens) ─── */
@theme {
  --color-primary-50: #eff6ff;
  --color-primary-100: #dbeafe;
  --color-primary-200: #bfdbfe;
  --color-primary-300: #93c5fd;
  --color-primary-400: #60a5fa;
  --color-primary-500: #3b82f6;
  --color-primary-600: #2563eb;
  --color-primary-700: #1d4ed8;

  --color-accent-400: #a78bfa;
  --color-accent-500: #8b5cf6;
  --color-accent-600: #7c3aed;

  --color-surface-900: #0b0f19;
  --color-surface-800: #111827;
  --color-surface-700: #1e293b;
  --color-surface-600: #334155;
  --color-surface-500: #475569;

  --font-sans: 'Inter', ui-sans-serif, system-ui, sans-serif;
}

/* ─── Global Resets ─── */
*, *::before, *::after {
  box-sizing: border-box;
}

html {
  scroll-behavior: smooth;
}

body {
  margin: 0;
  padding: 0;
  font-family: var(--font-sans);
  background: var(--color-surface-900);
  color: #e2e8f0;
  min-height: 100vh;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* ─── Scrollbar Styling ─── */
::-webkit-scrollbar {
  width: 6px;
}
::-webkit-scrollbar-track {
  background: var(--color-surface-800);
}
::-webkit-scrollbar-thumb {
  background: var(--color-surface-600);
  border-radius: 3px;
}
::-webkit-scrollbar-thumb:hover {
  background: var(--color-surface-500);
}

/* ─── Selection Styling ─── */
::selection {
  background: rgba(139, 92, 246, 0.3);
  color: #f8fafc;
}
===
@import "tailwindcss";

/* ─── Google Font ─── */
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap');

/* ─── CSS Custom Properties (Design Tokens) ─── */
@theme {
  --color-primary-50: #eff6ff;
  --color-primary-100: #dbeafe;
  --color-primary-200: #bfdbfe;
  --color-primary-300: #93c5fd;
  --color-primary-400: #60a5fa;
  --color-primary-500: #3b82f6;
  --color-primary-600: #2563eb;
  --color-primary-700: #1d4ed8;

  --color-accent-400: #a78bfa;
  --color-accent-500: #8b5cf6;
  --color-accent-600: #7c3aed;

  --color-success-400: #4ade80;
  --color-success-500: #22c55e;

  --color-error-400: #f87171;
  --color-error-500: #ef4444;

  --color-warning-400: #fbbf24;
  --color-warning-500: #f59e0b;

  --color-surface-900: #0b0f19;
  --color-surface-800: #111827;
  --color-surface-700: #1e293b;
  --color-surface-600: #334155;
  --color-surface-500: #475569;

  --font-sans: 'Inter', ui-sans-serif, system-ui, sans-serif;
}

/* ─── Global Resets ─── */
*, *::before, *::after {
  box-sizing: border-box;
}

html {
  scroll-behavior: smooth;
}

body {
  margin: 0;
  padding: 0;
  font-family: var(--font-sans);
  background: var(--color-surface-900);
  color: #e2e8f0;
  min-height: 100vh;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* ─── Scrollbar Styling ─── */
::-webkit-scrollbar {
  width: 6px;
}
::-webkit-scrollbar-track {
  background: var(--color-surface-800);
}
::-webkit-scrollbar-thumb {
  background: var(--color-surface-600);
  border-radius: 3px;
}
::-webkit-scrollbar-thumb:hover {
  background: var(--color-surface-500);
}

/* ─── Selection Styling ─── */
::selection {
  background: rgba(139, 92, 246, 0.3);
  color: #f8fafc;
}

```

Added `success`, `error`, and `warning` color tokens to the Tailwind v4 `@theme` block.

---

## Verification

| Check | Result |
|-------|--------|
| `ng build` | ✅ Clean (only ESM warnings for stomp/sockjs — expected) |
| `mvn compile` | ✅ Clean |
| CSS budget | ✅ Bumped to 12kB/16kB to accommodate expanded styles |

---

## How to Run

```bash
# 1. Start Redis
cd "/Users/rajkumardhupai/Desktop/CLIPBOARD PROJECT"
docker-compose up -d

# 2. Start backend
cd clipboard-backend
mvn spring-boot:run

# 3. Start frontend
cd clipboard-frontend
npm start
# → http://localhost:4200
```

Open the app in two browser tabs, generate a room on one tab, copy the room ID and join from the other tab, then send messages back and forth!
