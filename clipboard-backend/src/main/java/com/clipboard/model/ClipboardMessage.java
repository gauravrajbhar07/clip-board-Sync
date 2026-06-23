package com.clipboard.model;

public class ClipboardMessage {

    private String text;
    private String roomId;
    private long timestamp;

    public ClipboardMessage() {
    }

    public ClipboardMessage(String text, String roomId, long timestamp) {
        this.text = text;
        this.roomId = roomId;
        this.timestamp = timestamp;
    }

    public String getText() {
        return text;
    }

    public void setText(String text) {
        this.text = text;
    }

    public String getRoomId() {
        return roomId;
    }

    public void setRoomId(String roomId) {
        this.roomId = roomId;
    }

    public long getTimestamp() {
        return timestamp;
    }

    public void setTimestamp(long timestamp) {
        this.timestamp = timestamp;
    }

    @Override
    public String toString() {
        return "ClipboardMessage{" +
                "text='" + text + '\'' +
                ", roomId='" + roomId + '\'' +
                ", timestamp=" + timestamp +
                '}';
    }
}
