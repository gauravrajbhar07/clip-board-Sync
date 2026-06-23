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
