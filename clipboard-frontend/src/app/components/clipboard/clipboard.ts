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
