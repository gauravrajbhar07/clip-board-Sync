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

  private readonly API_URL = typeof window !== 'undefined' && window.location.hostname === 'localhost'
    ? 'http://localhost:8080/api'
    : 'https://clipsync-backend-05w3.onrender.com/api';

  private readonly WS_URL = typeof window !== 'undefined' && window.location.hostname === 'localhost'
    ? 'http://localhost:8080/ws'
    : 'https://clipsync-backend-05w3.onrender.com/ws';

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
