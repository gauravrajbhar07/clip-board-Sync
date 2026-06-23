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
